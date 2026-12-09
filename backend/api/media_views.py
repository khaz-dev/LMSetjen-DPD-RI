"""
Enhanced Media Serving Views for Better Video Streaming
"""

import os
import re
import mimetypes
import threading
from django.http import HttpResponse, Http404, HttpResponseNotModified
from django.views.generic import View
from django.conf import settings
from django.utils.http import http_date
from django.views.decorators.cache import cache_control
from django.utils.decorators import method_decorator
from django.views.decorators.http import condition
from django.views.decorators.clickjacking import xframe_options_exempt
import stat
from email.utils import parsedate_to_datetime


_EXTRACTION_LOCKS_GUARD = threading.Lock()
_EXTRACTION_LOCKS = {}


def _get_extraction_lock(module_id):
    """Return a per-module threading.Lock to serialize concurrent auto-extractions."""
    with _EXTRACTION_LOCKS_GUARD:
        lock = _EXTRACTION_LOCKS.get(module_id)
        if lock is None:
            lock = threading.Lock()
            _EXTRACTION_LOCKS[module_id] = lock
        return lock


@method_decorator(xframe_options_exempt, name='dispatch')
class EnhancedMediaView(View):
    """
    Enhanced media serving with range request support for better video streaming
    and iframe embedding for SCORM / H5P interactive learning modules.
    """

    def options(self, request, *args, **kwargs):
        """Handle CORS preflight requests"""
        response = HttpResponse()
        response['Access-Control-Allow-Origin'] = '*'
        response['Access-Control-Allow-Methods'] = 'GET, HEAD, OPTIONS'
        response['Access-Control-Allow-Headers'] = '*'
        return response
    
    def get(self, request, path):
        """
        Serve media files with range request support for video streaming.
        🔒 SECURITY (Mengatasi Temuan Pentest T-01):
        File dokumen kursus / media terproteksi WAJIB memerlukan otentikasi (JWT / Session).
        """
        # Security: ensure path doesn't escape media directory
        if '..' in path or path.startswith('/'):
            raise Http404("Invalid path")

        # 🔒 PROTECTED MEDIA ACCESS CONTROL (Mengatasi Temuan Pentest T-01)
        # Berkas dokumen kursus, materi pelatihan, dan file sensitif wajib terautentikasi
        norm_check_path = path.replace('\\', '/').lower()

        # Ekstensi gambar umum (thumbnail kursus, avatar, ikon, poster)
        PUBLIC_IMAGE_EXTENSIONS = (
            '.png', '.jpg', '.jpeg', '.webp', '.svg', '.gif', '.ico', '.bmp', '.avif'
        )
        # Ekstensi dokumen & arsip sensitif yang wajib diotentikasi (Pentest T-01)
        SENSITIVE_DOC_EXTENSIONS = (
            '.pdf', '.doc', '.docx', '.xls', '.xlsx', '.ppt', '.pptx', 
            '.zip', '.rar', '.7z', '.tar', '.gz', '.csv'
        )

        is_public_image = any(norm_check_path.endswith(ext) for ext in PUBLIC_IMAGE_EXTENSIONS)
        is_sensitive_doc = any(norm_check_path.endswith(ext) for ext in SENSITIVE_DOC_EXTENSIONS)

        # File terproteksi jika:
        # 1. Berada di direktori documents/ atau certificates/ (termasuk jika format gambar)
        # 2. Memiliki ekstensi dokumen/arsip sensitif (.pdf, .docx, .zip, dll)
        # 3. Berada di course-file/ tetapi BUKAN berkas gambar thumbnail (.png, .jpg, dll)
        is_protected = (
            norm_check_path.startswith('documents/') or
            norm_check_path.startswith('certificates/') or
            is_sensitive_doc or
            (norm_check_path.startswith('course-file/') and not is_public_image)
        )

        if is_protected:
            is_authenticated = False
            # 1. Cek sesi terotentikasi Django
            req_user = getattr(request, 'user', None)
            if req_user and req_user.is_authenticated:
                is_authenticated = True
            
            # 2. Cek header Authorization: Bearer <JWT>
            if not is_authenticated:
                auth_header = request.META.get('HTTP_AUTHORIZATION', '')
                if auth_header.startswith('Bearer '):
                    try:
                        from rest_framework_simplejwt.authentication import JWTAuthentication
                        jwt_auth = JWTAuthentication()
                        validated_token = jwt_auth.get_validated_token(auth_header.split(' ')[1])
                        user = jwt_auth.get_user(validated_token)
                        if user and user.is_authenticated:
                            is_authenticated = True
                    except Exception:
                        pass
            
            # 3. Cek query parameter ?token= / ?jwt= (untuk browser download / tag viewer)
            if not is_authenticated:
                query_token = request.GET.get('token') or request.GET.get('jwt')
                if query_token:
                    try:
                        from rest_framework_simplejwt.authentication import JWTAuthentication
                        jwt_auth = JWTAuthentication()
                        validated_token = jwt_auth.get_validated_token(query_token)
                        user = jwt_auth.get_user(validated_token)
                        if user and user.is_authenticated:
                            is_authenticated = True
                    except Exception:
                        pass

            # 4. Cek cookie browser (access_token / access / jwt / token)
            if not is_authenticated:
                cookie_token = (
                    request.COOKIES.get('access_token') or 
                    request.COOKIES.get('access') or 
                    request.COOKIES.get('jwt') or
                    request.COOKIES.get('token')
                )
                if cookie_token:
                    try:
                        from rest_framework_simplejwt.authentication import JWTAuthentication
                        jwt_auth = JWTAuthentication()
                        validated_token = jwt_auth.get_validated_token(cookie_token)
                        user = jwt_auth.get_user(validated_token)
                        if user and user.is_authenticated:
                            is_authenticated = True
                    except Exception:
                        pass

            if not is_authenticated:
                import json
                response = HttpResponse(
                    json.dumps({
                        "detail": "Autentikasi diperlukan untuk mengakses dokumen/materi ini. Harap sertakan Authorization Bearer token."
                    }),
                    status=401,
                    content_type="application/json"
                )
                response['WWW-Authenticate'] = 'Bearer realm="LMSetjen DPD RI Media"'
                return response
            
        # Construct full file path
        full_path = os.path.join(settings.MEDIA_ROOT, path)
        
        # Check if path is a directory and resolve index.html / index.htm
        if os.path.isdir(full_path):
            for candidate in ['index.html', 'index.htm']:
                cand_path = os.path.join(full_path, candidate)
                if os.path.exists(cand_path) and os.path.isfile(cand_path):
                    full_path = cand_path
                    break

        # Fallback & self-healing for extracted SCORM / H5P learning modules
        if not os.path.exists(full_path) or not os.path.isfile(full_path):
            norm_path = path.replace('\\', '/')
            if 'learning_modules' in norm_path and 'extracted_' in norm_path:
                match = re.search(r'extracted_(\d+)', norm_path)
                if match:
                    lm_id = int(match.group(1))
                    extract_dir = os.path.join(settings.MEDIA_ROOT, 'learning_modules', f'extracted_{lm_id}')
                    try:
                        with _get_extraction_lock(lm_id):
                            from api.models import LearningModule
                            lm = LearningModule.objects.filter(pk=lm_id).first()
                            if lm:
                                entry_rel = (lm.entry_file or 'index.html').lstrip('/')
                                entry_abs = os.path.join(extract_dir, entry_rel)
                                # Only auto-extract when the extracted directory or its entry file is actually missing;
                                # otherwise a missing sub-asset (e.g. *.map) would overwrite active files mid-request.
                                needs_extract = (
                                    not os.path.isdir(extract_dir)
                                    or not os.listdir(extract_dir)
                                    or not os.path.isfile(entry_abs)
                                )
                                if needs_extract:
                                    lm.extract_package()

                                # Re-check candidate directory only when the directory itself was requested
                                if os.path.isdir(full_path):
                                    for candidate in ['index.html', 'index.htm']:
                                        cand_path = os.path.join(full_path, candidate)
                                        if os.path.exists(cand_path) and os.path.isfile(cand_path):
                                            full_path = cand_path
                                            break
                    except Exception as e:
                        print(f"[EnhancedMediaView] Error auto-extracting module {lm_id}: {e}")

        # Check if file exists
        if not os.path.exists(full_path) or not os.path.isfile(full_path):
            raise Http404("File not found")
        
        # Get file stats
        stat_obj = os.stat(full_path)
        
        # Determine content type
        content_type, encoding = mimetypes.guess_type(full_path)
        if content_type is None:
            lower_name = full_path.lower()
            if lower_name.endswith('.woff2'):
                content_type = 'font/woff2'
            elif lower_name.endswith('.woff'):
                content_type = 'font/woff'
            elif lower_name.endswith('.json'):
                content_type = 'application/json'
            elif lower_name.endswith('.h5p') or lower_name.endswith('.zip'):
                content_type = 'application/zip'
            else:
                content_type = 'application/octet-stream'
        
        # Get file size
        file_size = stat_obj.st_size
        
        # Check if client supports range requests
        range_header = request.META.get('HTTP_RANGE')
        
        if range_header:
            # Handle range request for video seeking
            return self._handle_range_request(full_path, file_size, range_header, content_type)
        else:
            # Serve complete file
            return self._serve_complete_file(full_path, file_size, content_type)
    
    def _handle_range_request(self, file_path, file_size, range_header, content_type):
        """
        Handle HTTP Range requests for video seeking support
        """
        # Parse range header (e.g., "bytes=0-1023")
        range_match = re.match(r'bytes=(\d+)-(\d*)', range_header)
        
        if not range_match:
            # Invalid range header
            response = HttpResponse(status=416)  # Range Not Satisfiable
            response['Content-Range'] = f'bytes */{file_size}'
            return response
        
        start = int(range_match.group(1))
        end = range_match.group(2)
        
        if end:
            end = int(end)
        else:
            end = file_size - 1
        
        # Validate range
        if start >= file_size or end >= file_size or start > end:
            response = HttpResponse(status=416)  # Range Not Satisfiable
            response['Content-Range'] = f'bytes */{file_size}'
            return response
        
        # Calculate content length
        content_length = end - start + 1
        
        # Open file and seek to start position
        try:
            with open(file_path, 'rb') as f:
                f.seek(start)
                content = f.read(content_length)
        except (OSError, IOError):
            raise Http404("Error reading file")
        
        # Create partial content response
        response = HttpResponse(
            content,
            status=206,  # Partial Content
            content_type=content_type
        )
        
        # Set required headers for range requests
        response['Content-Range'] = f'bytes {start}-{end}/{file_size}'
        response['Content-Length'] = str(content_length)
        response['Accept-Ranges'] = 'bytes'
        
        # Add caching headers
        if file_path.lower().endswith(('.html', '.htm', '.json')):
            response['Cache-Control'] = 'no-cache, no-store, must-revalidate'
            response['Pragma'] = 'no-cache'
            response['Expires'] = '0'
        else:
            response['Cache-Control'] = 'public, max-age=3600'
        response['ETag'] = f'"{file_size}-{os.path.getmtime(file_path)}"'
        response['Access-Control-Allow-Origin'] = '*'
        response['Access-Control-Allow-Methods'] = 'GET, HEAD, OPTIONS'
        response['Access-Control-Allow-Headers'] = '*'
        response['Content-Security-Policy'] = "frame-ancestors *"
        response['Content-Disposition'] = f'inline; filename="{os.path.basename(file_path)}"'
        response.headers.pop('X-Frame-Options', None)
        
        return response
    
    def _serve_complete_file(self, file_path, file_size, content_type):
        """
        Serve complete file for non-range requests
        """
        try:
            with open(file_path, 'rb') as f:
                content = f.read()
        except (OSError, IOError):
            raise Http404("Error reading file")
        
        response = HttpResponse(content, content_type=content_type)
        response['Content-Length'] = str(file_size)
        response['Accept-Ranges'] = 'bytes'
        
        # Add caching headers
        if file_path.lower().endswith(('.html', '.htm', '.json')):
            response['Cache-Control'] = 'no-cache, no-store, must-revalidate'
            response['Pragma'] = 'no-cache'
            response['Expires'] = '0'
        else:
            response['Cache-Control'] = 'public, max-age=3600'
        response['ETag'] = f'"{file_size}-{os.path.getmtime(file_path)}"'
        response['Access-Control-Allow-Origin'] = '*'
        response['Access-Control-Allow-Methods'] = 'GET, HEAD, OPTIONS'
        response['Access-Control-Allow-Headers'] = '*'
        response['Content-Security-Policy'] = "frame-ancestors *"
        response['Content-Disposition'] = f'inline; filename="{os.path.basename(file_path)}"'
        response.headers.pop('X-Frame-Options', None)
        
        return response


class VideoStreamView(EnhancedMediaView):
    """
    Specialized view for video streaming with optimized buffering
    """
    
    def get(self, request, path):
        """
        Enhanced video serving with optimized headers and range support
        """
        # Security check
        if '..' in path or path.startswith('/'):
            raise Http404("Invalid path")
            
        full_path = os.path.join(settings.MEDIA_ROOT, path)
        
        if not os.path.exists(full_path) or not os.path.isfile(full_path):
            raise Http404("Video file not found")
        
        # Ensure it's a video file
        content_type, _ = mimetypes.guess_type(full_path)
        if not content_type or not content_type.startswith('video/'):
            # Fallback to enhanced media view for non-video files
            return super().get(request, path)
        
        file_size = os.path.getsize(full_path)
        range_header = request.META.get('HTTP_RANGE')
        
        if range_header:
            return self._handle_video_range_request(full_path, file_size, range_header, content_type)
        else:
            return self._serve_video_file(full_path, file_size, content_type)
    
    def _handle_video_range_request(self, file_path, file_size, range_header, content_type):
        """
        Optimized range request handling for video streaming
        """
        range_match = re.match(r'bytes=(\d+)-(\d*)', range_header)
        
        if not range_match:
            response = HttpResponse(status=416)
            response['Content-Range'] = f'bytes */{file_size}'
            return response
        
        start = int(range_match.group(1))
        end = range_match.group(2)
        
        if end:
            end = int(end)
        else:
            # For video streaming, limit chunk size to improve seeking performance
            chunk_size = min(1024 * 1024, file_size - start)  # 1MB chunks
            end = min(start + chunk_size - 1, file_size - 1)
        
        if start >= file_size or end >= file_size or start > end:
            response = HttpResponse(status=416)
            response['Content-Range'] = f'bytes */{file_size}'
            return response
        
        content_length = end - start + 1
        
        try:
            with open(file_path, 'rb') as f:
                f.seek(start)
                content = f.read(content_length)
        except (OSError, IOError):
            raise Http404("Error reading video file")
        
        response = HttpResponse(content, status=206, content_type=content_type)
        response['Content-Range'] = f'bytes {start}-{end}/{file_size}'
        response['Content-Length'] = str(content_length)
        response['Accept-Ranges'] = 'bytes'
        
        # Video-specific headers for better streaming
        response['Cache-Control'] = 'public, max-age=3600, immutable'
        response['X-Content-Type-Options'] = 'nosniff'
        
        return response
    
    def _serve_video_file(self, file_path, file_size, content_type):
        """
        Serve complete video file with streaming-optimized headers
        """
        def file_iterator(file_path, chunk_size=8192):
            with open(file_path, 'rb') as f:
                while True:
                    chunk = f.read(chunk_size)
                    if not chunk:
                        break
                    yield chunk
        
        response = HttpResponse(file_iterator(file_path), content_type=content_type)
        response['Content-Length'] = str(file_size)
        response['Accept-Ranges'] = 'bytes'
        
        # Optimized headers for video streaming
        response['Cache-Control'] = 'public, max-age=3600, immutable'
        response['X-Content-Type-Options'] = 'nosniff'
        
        return response