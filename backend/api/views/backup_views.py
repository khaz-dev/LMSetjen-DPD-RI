import os
import re
import shutil
import subprocess
import tarfile
from datetime import datetime

from django.conf import settings
from django.http import FileResponse
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.permissions import IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework_simplejwt.authentication import JWTAuthentication


DB_BACKUP_PATTERN = re.compile(r'^lmsdb_backup_[A-Za-z0-9_-]+\.sql$')
APP_BACKUP_PATTERN = re.compile(r'^app_backup_[A-Za-z0-9_-]+\.tar\.gz$')
TIMESTAMP_IN_NAME_PATTERN = re.compile(r'_(\d{8}_\d{6})')

EXCLUDED_APP_DIRS = {
    '.git',
    'backups',
    'node_modules',
    'venv',
    '__pycache__',
    'staticfiles',
}


def _verify_admin(user):
    return (
        getattr(user, 'is_admin', False)
        or getattr(user, 'current_role', None) == 'admin'
        or getattr(user, 'role', None) == 'admin'
        or (hasattr(user, 'has_admin_role') and user.has_admin_role())
        or getattr(user, 'is_superuser', False)
        or getattr(user, 'is_staff', False)
    )


def _get_backup_dir():
    env_dir = os.environ.get('BACKUP_DIR')
    if env_dir:
        backup_dir = env_dir
    elif os.path.isdir('/app/host_backups'):
        backup_dir = '/app/host_backups'
    else:
        backup_dir = os.path.join(os.path.dirname(str(settings.BASE_DIR)), 'backups')
    os.makedirs(backup_dir, exist_ok=True)
    return backup_dir


def _get_project_src_dir():
    env_dir = os.environ.get('PROJECT_SRC_DIR')
    if env_dir and os.path.isdir(env_dir):
        return env_dir
    if os.path.isdir('/app/project_src'):
        return '/app/project_src'
    return os.path.dirname(str(settings.BASE_DIR))


def _format_size(num_bytes):
    size = float(num_bytes)
    for unit in ('B', 'KB', 'MB', 'GB', 'TB'):
        if size < 1024.0 or unit == 'TB':
            if unit == 'B':
                return f'{int(size)} B'
            return f'{size:.2f} {unit}'
        size /= 1024.0
    return f'{num_bytes} B'


def _classify_backup_file(filename):
    if not filename or os.path.basename(filename) != filename:
        return None
    if DB_BACKUP_PATTERN.match(filename):
        return 'database'
    if APP_BACKUP_PATTERN.match(filename):
        return 'application'
    return None


def _resolve_safe_backup_path(backup_dir, filename):
    backup_type = _classify_backup_file(filename)
    if not backup_type:
        return None, None
    real_dir = os.path.realpath(backup_dir)
    target_path = os.path.realpath(os.path.join(real_dir, filename))
    if not target_path.startswith(real_dir + os.sep):
        return None, None
    return target_path, backup_type


def _parse_created_at(filename, mtime):
    match = TIMESTAMP_IN_NAME_PATTERN.search(filename)
    if match:
        try:
            naive_dt = datetime.strptime(match.group(1), '%Y%m%d_%H%M%S')
            aware_dt = timezone.make_aware(naive_dt, timezone.get_current_timezone())
            return aware_dt.isoformat()
        except Exception:
            pass
    return datetime.fromtimestamp(mtime, tz=timezone.get_current_timezone()).isoformat()


def _scan_backups(backup_dir):
    items = []
    if not os.path.isdir(backup_dir):
        return items

    for entry in os.scandir(backup_dir):
        if not entry.is_file():
            continue
        backup_type = _classify_backup_file(entry.name)
        if not backup_type:
            continue
        stat_info = entry.stat()
        items.append({
            'filename': entry.name,
            'type': backup_type,
            'size_bytes': stat_info.st_size,
            'size_human': _format_size(stat_info.st_size),
            'created_at': _parse_created_at(entry.name, stat_info.st_mtime),
            'mtime': stat_info.st_mtime,
            'is_latest': False,
            'is_protected': False,
        })

    items.sort(key=lambda x: (x['mtime'], x['filename']), reverse=True)

    latest_seen = {'database': False, 'application': False}
    for item in items:
        b_type = item['type']
        if not latest_seen[b_type]:
            latest_seen[b_type] = True
            item['is_latest'] = True
            item['is_protected'] = True

    return items


def _unique_backup_paths(backup_dir, prefix, timestamp, ext):
    filename = f'{prefix}_{timestamp}{ext}'
    target_path = os.path.join(backup_dir, filename)
    counter = 2
    while os.path.exists(target_path):
        filename = f'{prefix}_{timestamp}_{counter}{ext}'
        target_path = os.path.join(backup_dir, filename)
        counter += 1
    tmp_path = os.path.join(backup_dir, f'.{filename}.tmp')
    return filename, target_path, tmp_path


def _run_database_backup(backup_dir, timestamp):
    pg_dump_bin = shutil.which('pg_dump')
    if not pg_dump_bin:
        return None, 'pg_dump tidak tersedia di environment server.'

    db_cfg = settings.DATABASES.get('default', {})
    engine = db_cfg.get('ENGINE', '')
    if 'postgresql' not in engine:
        return None, f'Database engine saat ini ({engine}) bukan PostgreSQL.'

    db_name = db_cfg.get('NAME')
    db_user = db_cfg.get('USER')
    db_password = db_cfg.get('PASSWORD', '')
    db_host = db_cfg.get('HOST') or 'localhost'
    db_port = str(db_cfg.get('PORT') or '5432')

    filename, target_path, tmp_path = _unique_backup_paths(backup_dir, 'lmsdb_backup', timestamp, '.sql')

    env = os.environ.copy()
    if db_password:
        env['PGPASSWORD'] = str(db_password)

    cmd = [
        pg_dump_bin,
        '-h', str(db_host),
        '-p', db_port,
        '-U', str(db_user),
        str(db_name),
    ]

    try:
        with open(tmp_path, 'wb') as out_file:
            proc = subprocess.run(
                cmd,
                stdout=out_file,
                stderr=subprocess.PIPE,
                env=env,
                timeout=240,
                check=False,
            )
        if proc.returncode != 0:
            err_msg = proc.stderr.decode('utf-8', errors='replace').strip() or 'pg_dump gagal dijalankan.'
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
            return None, err_msg

        if os.path.getsize(tmp_path) == 0:
            os.remove(tmp_path)
            return None, 'Hasil backup database kosong (0 bytes).'

        os.replace(tmp_path, target_path)
        return filename, None
    except subprocess.TimeoutExpired:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
        return None, 'Proses backup database melebihi batas waktu (240 detik).'
    except Exception as exc:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
        return None, str(exc)


def _run_application_backup(backup_dir, timestamp):
    src_dir = _get_project_src_dir()
    if not os.path.isdir(src_dir):
        return None, 'Direktori source aplikasi tidak ditemukan.'

    filename, target_path, tmp_path = _unique_backup_paths(backup_dir, 'app_backup', timestamp, '.tar.gz')
    root_arcname = 'LMSetjenDPDRI'

    try:
        with tarfile.open(tmp_path, 'w:gz') as tar:
            for current_root, dirs, files in os.walk(src_dir, topdown=True):
                dirs[:] = [d for d in dirs if d not in EXCLUDED_APP_DIRS]
                rel_root = os.path.relpath(current_root, src_dir)
                arc_dir = root_arcname if rel_root == '.' else os.path.join(root_arcname, rel_root)

                for fname in files:
                    full_path = os.path.join(current_root, fname)
                    if not os.access(full_path, os.R_OK):
                        continue
                    try:
                        tar.add(full_path, arcname=os.path.join(arc_dir, fname), recursive=False)
                    except PermissionError:
                        continue
        os.replace(tmp_path, target_path)
        return filename, None
    except Exception as exc:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
        return None, str(exc)


class AdminBackupListCreateAPIView(generics.GenericAPIView):
    """
    List existing database & application backups, or trigger a manual backup.
    Restricted to Admin / Superadmin.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def get(self, request):
        if not _verify_admin(request.user):
            return Response({'error': 'Akses ditolak. Hanya Admin/Superadmin.'}, status=status.HTTP_403_FORBIDDEN)

        backup_dir = _get_backup_dir()
        backups = _scan_backups(backup_dir)
        total_size = sum(b['size_bytes'] for b in backups)
        db_count = sum(1 for b in backups if b['type'] == 'database')
        app_count = sum(1 for b in backups if b['type'] == 'application')

        return Response({
            'success': True,
            'backups': backups,
            'summary': {
                'total_count': len(backups),
                'database_count': db_count,
                'application_count': app_count,
                'total_size_bytes': total_size,
                'total_size_human': _format_size(total_size),
                'backup_dir': backup_dir,
            },
        }, status=status.HTTP_200_OK)

    def post(self, request):
        if not _verify_admin(request.user):
            return Response({'error': 'Akses ditolak. Hanya Admin/Superadmin.'}, status=status.HTTP_403_FORBIDDEN)

        backup_type = (request.data.get('backup_type') or 'both').strip().lower()
        if backup_type not in ('database', 'application', 'both'):
            return Response(
                {'error': 'backup_type tidak valid. Gunakan: database, application, atau both.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        backup_dir = _get_backup_dir()
        timestamp = timezone.localtime().strftime('%Y%m%d_%H%M%S')

        created_files = []
        errors = {}

        if backup_type in ('database', 'both'):
            db_file, db_err = _run_database_backup(backup_dir, timestamp)
            if db_file:
                created_files.append({'type': 'database', 'filename': db_file})
            else:
                errors['database'] = db_err

        if backup_type in ('application', 'both'):
            app_file, app_err = _run_application_backup(backup_dir, timestamp)
            if app_file:
                created_files.append({'type': 'application', 'filename': app_file})
            else:
                errors['application'] = app_err

        if not created_files:
            return Response({
                'success': False,
                'error': 'Backup manual gagal dijalankan.',
                'errors': errors,
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        return Response({
            'success': True,
            'created': created_files,
            'errors': errors,
            'message': 'Backup manual selesai dijalankan.' if not errors else 'Sebagian backup berhasil dibuat.',
        }, status=status.HTTP_201_CREATED)


class AdminBackupDownloadAPIView(generics.GenericAPIView):
    """
    Download a specific database (.sql) or application (.tar.gz) backup file.
    Restricted to Admin / Superadmin.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def get(self, request, filename):
        if not _verify_admin(request.user):
            return Response({'error': 'Akses ditolak. Hanya Admin/Superadmin.'}, status=status.HTTP_403_FORBIDDEN)

        backup_dir = _get_backup_dir()
        target_path, backup_type = _resolve_safe_backup_path(backup_dir, filename)
        if not target_path or not os.path.isfile(target_path):
            return Response({'error': 'File backup tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)

        content_type = 'application/sql' if backup_type == 'database' else 'application/gzip'
        response = FileResponse(open(target_path, 'rb'), as_attachment=True, filename=filename)
        response['Content-Type'] = content_type
        return response


class AdminBackupDeleteAPIView(generics.GenericAPIView):
    """
    Delete a specific backup file, blocking deletion of the latest backup of each type.
    Restricted to Admin / Superadmin.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def delete(self, request, filename):
        if not _verify_admin(request.user):
            return Response({'error': 'Akses ditolak. Hanya Admin/Superadmin.'}, status=status.HTTP_403_FORBIDDEN)

        backup_dir = _get_backup_dir()
        target_path, _ = _resolve_safe_backup_path(backup_dir, filename)
        if not target_path or not os.path.isfile(target_path):
            return Response({'error': 'File backup tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)

        backups = _scan_backups(backup_dir)
        matched = next((b for b in backups if b['filename'] == filename), None)
        if matched and matched.get('is_protected'):
            return Response(
                {'error': 'Backup terbaru dilindungi sistem agar tidak terhapus secara tidak sengaja.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            os.remove(target_path)
        except PermissionError:
            return Response(
                {'error': 'Izin sistem file ditolak saat menghapus backup. Periksa permission folder backups di server.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        except OSError as exc:
            return Response(
                {'error': f'Gagal menghapus file backup: {str(exc)}'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        return Response({
            'success': True,
            'message': f'Backup {filename} berhasil dihapus.',
        }, status=status.HTTP_200_OK)
