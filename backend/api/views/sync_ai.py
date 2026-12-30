from urllib3.exceptions import InsecureRequestWarning
from django.shortcuts import render, redirect
from django.conf import settings
from django.contrib.auth.hashers import check_password
from django.db import models
from django.db.models import Q, F, Value, Count, Sum, Avg, Max
from django.db.models.functions import ExtractMonth
from django.core.files.uploadedfile import InMemoryUploadedFile
from django.http import Http404, HttpResponse, JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.clickjacking import xframe_options_exempt
from django.utils.decorators import method_decorator
from django.utils import timezone
from django.contrib.postgres.search import SearchVector, SearchQuery, SearchRank
from django.views.decorators.cache import cache_page
from django.core.cache import cache

try:
    from api.cache_utils import cache_search_results, cache_suggestions, SearchCacheManager, TrendingCacheManager
except ImportError:
    def cache_search_results(timeout=300):
        return lambda f: f
    def cache_suggestions(timeout=600):
        return lambda f: f

from api import serializer as api_serializer
from api import models as api_models
from userauths.models import User, Profile, OrganizationUnit, Position, UsedSSOToken

from rest_framework_simplejwt.views import TokenObtainPairView
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework import generics, status, viewsets
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework.response import Response
from rest_framework.decorators import api_view, permission_classes, APIView
from rest_framework.pagination import PageNumberPagination

from api.permissions import IsAdminUser
from api.serializer import MyTokenObtainPairSerializer
from api.version import APP_VERSION, APP_NAME

import random
from decimal import Decimal
import requests

import logging
logger = logging.getLogger('api')
security_logger = logging.getLogger('security')
from datetime import datetime, timedelta
from django.utils.dateparse import parse_datetime
import base64
import hashlib
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives import padding

from django.core.files.storage import default_storage
import os
import re
from urllib.parse import urlparse, urlunparse, parse_qsl, urlencode
try:
    from moviepy.editor import VideoFileClip
except ImportError:
    VideoFileClip = None
from django.core.files.base import ContentFile
import math
from rest_framework.parsers import MultiPartParser, FormParser
from drf_yasg.utils import swagger_auto_schema
from drf_yasg import openapi

from api.views.helpers import _SYNC_STATE, reset_sync_state, update_sync_state, get_sync_state, csrf_failure, generate_tokens_with_role


def compare_users_data(external_user, existing_user):
    """
    Compare external user data with existing user to determine if changed.
    
    Args:
        external_user: External API user data (dict)
        existing_user: Django User model instance
    
    Returns:
        bool: True if user data has changed, False if identical
    """
    fields_to_compare = {
        'full_name': 'name',
        'email': 'email',
        'nip': 'nip',
        'golongan': 'golongan',
        'kelas_jabatan': 'kelas_jabatan',
        'jenis_jabatan': 'jenis_jabatan',
        'external_status': 'status'
    }
    
    for db_field, ext_field in fields_to_compare.items():
        external_value = external_user.get(ext_field)
        existing_value = getattr(existing_user, db_field, None)
        
        # Handle status field conversion
        if db_field == 'external_status':
            external_value = str(external_user.get(ext_field, '') or '').strip().upper()
            existing_value = str(existing_user.external_status or '').strip().upper()
        
        # Compare values
        if str(external_value or '').strip() != str(existing_value or '').strip():
            return True

    # Compare synced Profile fields (avatar, jabatan, unit_organisasi, SIASN unorNama/unorIndukNama)
    profile = getattr(existing_user, 'profile', None)
    if not profile:
        return True

    ext_org_name = (external_user.get('unit_organisasi') or {}).get('name') if isinstance(external_user.get('unit_organisasi'), dict) else None
    ext_pos_name = (external_user.get('jabatan') or {}).get('name') if isinstance(external_user.get('jabatan'), dict) else None
    existing_org_name = profile.organization_unit.name if profile.organization_unit_id and profile.organization_unit else None
    existing_pos_name = profile.position.name if profile.position_id and profile.position else None

    profile_comparisons = [
        (external_user.get('avatar'), getattr(profile, 'external_avatar', None)),
        (ext_org_name, existing_org_name),
        (ext_pos_name, existing_pos_name),
        (external_user.get('unor_id'), getattr(profile, 'unor_id', None)),
        (external_user.get('unor_nama'), getattr(profile, 'unor_nama', None)),
        (external_user.get('unor_induk_id'), getattr(profile, 'unor_induk_id', None)),
        (external_user.get('unor_induk_nama'), getattr(profile, 'unor_induk_nama', None)),
        (external_user.get('asn_jenjang_jabatan'), getattr(profile, 'asn_jenjang_jabatan', None)),
    ]
    for ext_val, db_val in profile_comparisons:
        if str(ext_val or '').strip() != str(db_val or '').strip():
            return True

    ext_phone = str(external_user.get('phone') or '').strip()
    db_phone = str(getattr(profile, 'phone', None) or '').strip()
    if ext_phone and ext_phone != db_phone:
        return True

    return False


def _find_existing_user_for_sync(external_id=None, nip=None, email=None):
    """Find an existing User by external_id, then NIP, then email (case-insensitive)."""
    qs = User.objects.select_related(
        'profile', 'profile__organization_unit', 'profile__position'
    )
    ext_id_clean = str(external_id or '').strip()
    if ext_id_clean:
        user = qs.filter(external_id=ext_id_clean).first()
        if user:
            return user

    nip_clean = str(nip or '').strip()
    if nip_clean:
        user = qs.filter(nip=nip_clean).order_by('-last_sync_date', '-id').first()
        if user:
            return user

    email_clean = str(email or '').strip()
    if email_clean:
        user = qs.filter(email__iexact=email_clean).first()
        if user:
            return user

    return None


def categorize_users_for_sync(users_data):
    """
    Categorize external users into NEW, CHANGED, and UNCHANGED.
    
    Args:
        users_data: List of external user data dicts
    
    Returns:
        dict: Contains 'new', 'changed', 'unchanged' categorized user lists and counts
    """
    categorized = {
        'new': [],
        'changed': [],
        'unchanged': []
    }
    
    for user_data in users_data:
        existing_user = _find_existing_user_for_sync(
            external_id=user_data.get('id'),
            nip=user_data.get('nip'),
            email=user_data.get('email'),
        )
        
        if not existing_user:
            categorized['new'].append(user_data)
            continue
        
        # User exists - check if changed
        if compare_users_data(user_data, existing_user):
            categorized['changed'].append(user_data)
        else:
            categorized['unchanged'].append(user_data)
    
    return categorized


@method_decorator(csrf_exempt, name='dispatch')
class SyncExternalUsersAPIView(APIView):
    """
    API View to sync user data from external API
    
    CSRF exempt because:
    - Uses only JWT authentication (no session auth)
    - Admin-only endpoint with role verification
    - Protected by IsAuthenticated permission class
    """
    authentication_classes = [JWTAuthentication]  # Only JWT, no SessionAuthentication
    permission_classes = [IsAuthenticated]

    def parse_datetime_safe(self, datetime_str):
        """Safely parse datetime string with multiple format support."""
        if not datetime_str:
            return timezone.now()

        try:
            datetime_str = str(datetime_str)
            if datetime_str.endswith('Z'):
                datetime_str = datetime_str.replace('Z', '+00:00')

            parsed_dt = parse_datetime(datetime_str)
            if parsed_dt:
                return parsed_dt

            return datetime.fromisoformat(datetime_str)

        except (ValueError, TypeError) as e:
            print(f"DateTime parsing error for '{datetime_str}': {e}")
            return timezone.now()

    def _pick_first_value(self, data, keys, default=None):
        """Pick first non-empty value from multiple candidate keys (with case-insensitive fallback)."""
        if not isinstance(data, dict):
            return default
        for key in keys:
            value = data.get(key)
            if value is not None and str(value).strip() != '':
                return value
        lower_data = {str(k).lower(): v for k, v in data.items()}
        for key in keys:
            value = lower_data.get(str(key).lower())
            if value is not None and str(value).strip() != '':
                return value
        return default

    def _build_external_api_url(self):
        """Build external API URL from settings with backward-compatible defaults."""
        endpoint = getattr(settings, 'EXTERNAL_API_USERS_ENDPOINT', '/api/pegawai')
        base_url = getattr(settings, 'EXTERNAL_API_BASE_URL', '').rstrip('/')

        if str(endpoint).startswith('http://') or str(endpoint).startswith('https://'):
            return endpoint

        endpoint = f"/{str(endpoint).lstrip('/')}"

        # Compatibility guard: some deployments still set EXTERNAL_API_USERS_ENDPOINT=/api.
        # For user sync we need the pegawai collection endpoint.
        if endpoint.rstrip('/') in {'/api', '/pegawai', '/users'}:
            print(
                f"Normalizing EXTERNAL_API_USERS_ENDPOINT from '{endpoint}' to '/api/pegawai' "
                "for external user sync compatibility"
            )
            endpoint = '/api/pegawai'

        parsed_base = urlparse(base_url)
        base_path = (parsed_base.path or '').rstrip('/')

        # If base URL already includes /api and endpoint also starts with /api,
        # avoid generating duplicated paths such as /api/api/pegawai.
        if base_path == '/api' and endpoint.startswith('/api'):
            joined_path = endpoint
        elif not base_path:
            joined_path = endpoint
        else:
            joined_path = f"{base_path}{endpoint}"

        return urlunparse((
            parsed_base.scheme,
            parsed_base.netloc,
            joined_path,
            '',
            '',
            ''
        ))

    def _normalize_external_api_token(self, token_value):
        """Normalize token from env: trims quotes and optional header prefix."""
        token = str(token_value or '').strip()
        if not token:
            return ''

        if len(token) >= 2 and token[0] == token[-1] and token[0] in {'"', "'"}:
            token = token[1:-1].strip()

        # Accept pasted formats like: "X-API-TOKEN: <token>" or "Authorization: Bearer <token>"
        header_match = re.match(r'^\s*(x-api-token|authorization)\s*[:=]\s*(.+)$', token, flags=re.IGNORECASE)
        if header_match:
            token = header_match.group(2).strip()

        if token.lower().startswith('bearer '):
            token = token[7:].strip()

        if len(token) >= 2 and token[0] == token[-1] and token[0] in {'"', "'"}:
            token = token[1:-1].strip()

        # Treat placeholders as unset values.
        placeholders = {'set-me-in-env-file', 'your-api-token-here', '<token>', 'changeme'}
        if token.lower() in placeholders:
            return ''

        return token

    def _is_encrypted_external_api_token(self, token_value):
        token = self._normalize_external_api_token(token_value)
        return token.startswith('v1.aes:')

    def _encrypt_external_api_token(self, token_value, salt_value=None):
        """Encrypt token using CMB-compatible scheme: v1.aes:base64(iv+ciphertext)."""
        token = self._normalize_external_api_token(token_value)
        if not token:
            return ''

        # Pass-through if already encrypted.
        if token.startswith('v1.aes:'):
            return token

        salt = str(salt_value if salt_value is not None else '').strip()
        if not salt:
            salt = token

        # Key derivation matches provided frontend logic:
        # SHA-256( token + salt ) => 32-byte AES-256 key
        key = hashlib.sha256((token + salt).encode('utf-8')).digest()

        iv = os.urandom(16)
        padder = padding.PKCS7(128).padder()
        padded_data = padder.update(token.encode('utf-8')) + padder.finalize()

        cipher = Cipher(algorithms.AES(key), modes.CBC(iv))
        encryptor = cipher.encryptor()
        ciphertext = encryptor.update(padded_data) + encryptor.finalize()

        payload = base64.b64encode(iv + ciphertext).decode('utf-8')
        return f"v1.aes:{payload}"

    def _build_external_api_encrypted_candidates(self, raw_token):
        """Build encrypted variants for a raw token using supported salts."""
        token = self._normalize_external_api_token(raw_token)
        if not token or token.startswith('v1.aes:'):
            return []

        if not getattr(settings, 'EXTERNAL_API_TOKEN_ENABLE_ENCRYPTED_CANDIDATES', True):
            return []

        candidates = []
        seen = set()

        salt_candidates = []

        # Primary mode from provided implementation example: salt=token.
        if getattr(settings, 'EXTERNAL_API_TOKEN_ENCRYPT_WITH_SELF_SALT', True):
            salt_candidates.append(token)

        # Optional fixed salt mode for compatibility with older integrations.
        configured_salt = str(getattr(settings, 'EXTERNAL_API_TOKEN_ENCRYPTION_SALT', '') or '').strip()
        if configured_salt:
            salt_candidates.append(configured_salt)

        # Final compatibility fallback from shared snippet.
        if not salt_candidates:
            salt_candidates.append('nusa-dpd-salt')

        for salt in salt_candidates:
            encrypted = self._encrypt_external_api_token(token, salt)
            if encrypted and encrypted not in seen:
                seen.add(encrypted)
                candidates.append(encrypted)

        return candidates

    def _build_external_api_token_candidates(self):
        """Build ordered token candidates to support primary/fallback tokens."""
        primary = self._normalize_external_api_token(getattr(settings, 'EXTERNAL_API_TOKEN', ''))
        fallback = self._normalize_external_api_token(getattr(settings, 'EXTERNAL_API_TOKEN_FALLBACK', ''))
        raw_candidates = str(getattr(settings, 'EXTERNAL_API_TOKEN_CANDIDATES', '') or '').strip()

        candidates = []
        seen = set()

        for token in (primary, fallback):
            if token and token not in seen:
                seen.add(token)
                candidates.append(token)

        if raw_candidates:
            for part in re.split(r'\n|\|\|', raw_candidates):
                token = self._normalize_external_api_token(part)
                if token and token not in seen:
                    seen.add(token)
                    candidates.append(token)

        # Auto-add encrypted token candidates for each raw token.
        encrypted_candidates = []
        for token in list(candidates):
            for encrypted in self._build_external_api_encrypted_candidates(token):
                if encrypted and encrypted not in seen:
                    seen.add(encrypted)
                    encrypted_candidates.append(encrypted)

        candidates.extend(encrypted_candidates)

        return candidates

    def _build_external_api_headers(self, token_value):
        """Build authentication headers for external API request."""
        token_header = getattr(settings, 'EXTERNAL_API_TOKEN_HEADER', 'X-API-TOKEN')
        token_value = self._normalize_external_api_token(token_value)

        headers = {'Accept': 'application/json'}
        origin_override = str(getattr(settings, 'EXTERNAL_API_ORIGIN', '') or '').strip()
        headers['origin'] = origin_override or getattr(settings, 'BACKEND_SITE_URL', 'https://example.com')
        if token_value:
            headers[token_header] = token_value
            # Send legacy casing as compatibility fallback.
            headers['X-API-Token'] = token_value
        return headers

    def _build_external_api_verify(self):
        """Build TLS verification mode for requests (bool or CA bundle path)."""
        verify_ssl = getattr(settings, 'EXTERNAL_API_VERIFY_SSL', True)
        ca_bundle = str(getattr(settings, 'EXTERNAL_API_CA_BUNDLE', '') or '').strip()

        if not verify_ssl:
            return False

        if ca_bundle:
            return ca_bundle

        return True

    def _bool_to_query_value(self, value):
        return 'true' if bool(value) else 'false'

    def _append_external_api_query_params(self, base_url):
        """Append configurable query params for external API calls."""
        parsed = urlparse(base_url)
        query_pairs = parse_qsl(parsed.query, keep_blank_values=True)
        query_map = {k: v for k, v in query_pairs}

        include_json = getattr(settings, 'EXTERNAL_API_INCLUDE_JSON', True)
        with_pagination = getattr(settings, 'EXTERNAL_API_WITH_PAGINATION', False)
        query_all = getattr(settings, 'EXTERNAL_API_QUERY_ALL', False)

        query_map['include_json'] = self._bool_to_query_value(include_json)
        query_map['with_pagination'] = self._bool_to_query_value(with_pagination)
        if query_all:
            query_map['all'] = '1'

        encoded_query = urlencode(query_map)
        return urlunparse((
            parsed.scheme,
            parsed.netloc,
            parsed.path,
            parsed.params,
            encoded_query,
            parsed.fragment,
        ))

    def _get_nested(self, data, key):
        """Safely get nested dictionary value by key."""
        if isinstance(data, dict):
            return data.get(key)
        return None

    def _extract_next_page_url(self, external_data):
        """Extract next page URL from various API pagination shapes."""
        if not isinstance(external_data, dict):
            return None

        data_obj = self._get_nested(external_data, 'data')
        meta_obj = self._get_nested(external_data, 'meta')
        links_obj = self._get_nested(external_data, 'links')

        candidates = [
            self._get_nested(external_data, 'next_page_url'),
            self._get_nested(data_obj, 'next_page_url'),
            self._get_nested(meta_obj, 'next_page_url'),
            self._get_nested(links_obj, 'next'),
            self._get_nested(data_obj, 'next'),
            self._get_nested(meta_obj, 'next'),
        ]

        for candidate in candidates:
            if candidate and str(candidate).strip():
                return str(candidate).strip()

        return None

    def _extract_page_numbers(self, external_data):
        """Extract pagination numbers from multiple response formats."""
        if not isinstance(external_data, dict):
            return None, None

        data_obj = self._get_nested(external_data, 'data')
        meta_obj = self._get_nested(external_data, 'meta')

        def as_int(value):
            try:
                if value is None or str(value).strip() == '':
                    return None
                return int(value)
            except (TypeError, ValueError):
                return None

        current_page = (
            as_int(self._get_nested(external_data, 'current_page'))
            or as_int(self._get_nested(meta_obj, 'current_page'))
            or as_int(self._get_nested(data_obj, 'current_page'))
            or as_int(self._get_nested(external_data, 'page'))
        )

        last_page = (
            as_int(self._get_nested(external_data, 'last_page'))
            or as_int(self._get_nested(meta_obj, 'last_page'))
            or as_int(self._get_nested(data_obj, 'last_page'))
            or as_int(self._get_nested(external_data, 'total_pages'))
            or as_int(self._get_nested(meta_obj, 'total_pages'))
            or as_int(self._get_nested(data_obj, 'total_pages'))
        )

        return current_page, last_page

    def _set_page_query_param(self, url, page_number):
        """Return URL with updated page query parameter."""
        page_param = str(getattr(settings, 'EXTERNAL_API_PAGE_PARAM', 'page') or 'page').strip() or 'page'
        parsed = urlparse(url)
        query_map = {k: v for k, v in parse_qsl(parsed.query, keep_blank_values=True)}
        query_map[page_param] = str(page_number)

        return urlunparse((
            parsed.scheme,
            parsed.netloc,
            parsed.path,
            parsed.params,
            urlencode(query_map),
            parsed.fragment,
        ))

    def _collect_all_external_users(self, initial_url, initial_data, token_value, verify_mode):
        """Collect all users by following pagination when external API returns paged payloads."""
        success, message, first_batch = self._extract_users_payload(initial_data)
        if not success:
            return success, message, first_batch, []

        all_users = list(first_batch)
        pagination_errors = []

        # If pagination is disabled by query and upstream already returned all records, stop here.
        if not getattr(settings, 'EXTERNAL_API_WITH_PAGINATION', False):
            meta_obj = self._get_nested(initial_data, 'meta') or {}
            total_meta = meta_obj.get('total') if isinstance(meta_obj, dict) else None
            if total_meta is None or len(first_batch) >= int(total_meta):
                update_sync_state(current_page=1, total_pages=1)
                return True, message, all_users, pagination_errors

        next_page_url = self._extract_next_page_url(initial_data)
        current_page, last_page = self._extract_page_numbers(initial_data)

        # Initialize page tracking in sync state
        update_sync_state(current_page=1, total_pages=last_page or 1)

        if not next_page_url and not (current_page and last_page and last_page > current_page):
            return True, message, all_users, pagination_errors

        headers = self._build_external_api_headers(token_value)
        timeout = getattr(settings, 'EXTERNAL_API_TIMEOUT', 30)
        max_pages = max(int(getattr(settings, 'EXTERNAL_API_PAGINATION_MAX_PAGES', 200)), 1)

        page_fetch_count = 0
        seen_signatures = set()

        def signature_for_users(raw_users):
            if not isinstance(raw_users, list):
                return None
            ids = []
            for idx, item in enumerate(raw_users[:10]):
                if isinstance(item, dict):
                    ids.append(str(self._pick_first_value(item, ['id', 'external_id', 'pegawai_id', 'id_pegawai', 'nip', 'email'], default=f'idx-{idx}')))
                else:
                    ids.append(f'idx-{idx}:{type(item).__name__}')
            return '|'.join(ids)

        first_sig = signature_for_users(first_batch)
        if first_sig:
            seen_signatures.add(first_sig)

        while page_fetch_count < max_pages:
            if next_page_url:
                target_url = next_page_url
            elif current_page and last_page and last_page > current_page:
                target_url = self._set_page_query_param(initial_url, current_page + 1)
            else:
                break

            try:
                page_response = requests.get(
                    target_url,
                    headers=headers,
                    verify=verify_mode,
                    timeout=timeout,
                )
                page_response.raise_for_status()
                page_data = page_response.json()
            except Exception as page_error:
                pagination_errors.append(f"Failed to fetch page from {target_url}: {page_error}")
                break

            page_success, page_message, page_users = self._extract_users_payload(page_data)
            if not page_success:
                pagination_errors.append(
                    f"Pagination halted due upstream error on {target_url}: {page_message or 'Unknown error'}"
                )
                break

            page_signature = signature_for_users(page_users)
            if page_signature and page_signature in seen_signatures:
                # Prevent accidental infinite loops when upstream repeatedly returns same page.
                break

            if page_signature:
                seen_signatures.add(page_signature)

            if page_users:
                all_users.extend(page_users)

            page_fetch_count += 1
            next_page_url = self._extract_next_page_url(page_data)
            current_page, last_page = self._extract_page_numbers(page_data)

            # Update sync state with current page progress
            if current_page and last_page:
                print(f"Fetching page {current_page}/{last_page}...")
                update_sync_state(current_page=current_page, total_pages=last_page)

            if not next_page_url and not (current_page and last_page and last_page > current_page):
                break

        return True, message, all_users, pagination_errors

    def _normalize_nested_entity(self, value, fallback_key='name'):
        """Normalize nested org/position payload into expected dict shape."""
        if isinstance(value, dict):
            return {
                'id': value.get('id') or value.get('kode') or value.get('code') or value.get(fallback_key),
                'name': value.get('name') or value.get('nama') or value.get(fallback_key),
                'description': value.get('description') or value.get('deskripsi', '')
            }

        if value is None or str(value).strip() == '':
            return None

        text = str(value).strip()
        return {
            'id': text,
            'name': text,
            'description': ''
        }

    def _normalize_external_user(self, raw_user, idx):
        """Normalize external API user payload to serializer-compatible shape."""
        raw_json_val = raw_user.get('json')
        if isinstance(raw_json_val, dict):
            raw_json = raw_json_val
        elif isinstance(raw_json_val, str) and raw_json_val.strip().startswith('{'):
            try:
                import json as _json
                parsed_json = _json.loads(raw_json_val)
                raw_json = parsed_json if isinstance(parsed_json, dict) else {}
            except Exception:
                raw_json = {}
        else:
            raw_json = {}

        # Support both nested ('unit_organisasi': {...}) and flat ('unit_organisasi_id' / 'unit_organisasi_name') shapes
        raw_org = self._pick_first_value(raw_user, ['unit_organisasi', 'unit_kerja', 'organisasi', 'unit'])
        if raw_org is not None:
            normalized_org = self._normalize_nested_entity(raw_org)
        else:
            org_id = self._pick_first_value(raw_user, ['unit_organisasi_id'])
            org_name = self._pick_first_value(raw_user, ['unit_organisasi_name'])
            if org_id is not None or org_name is not None:
                normalized_org = {
                    'id': str(org_id if org_id is not None else org_name).strip(),
                    'name': str(org_name if org_name is not None else org_id).strip(),
                    'description': ''
                }
            else:
                normalized_org = None

        # Support both nested ('jabatan': {...}) and flat ('jabatan_id' / 'jabatan_name') shapes
        raw_pos = self._pick_first_value(raw_user, ['jabatan', 'position', 'posisi'])
        if raw_pos is not None:
            normalized_pos = self._normalize_nested_entity(raw_pos)
        else:
            pos_id = self._pick_first_value(raw_user, ['jabatan_id'])
            pos_name = self._pick_first_value(raw_user, ['jabatan_name'])
            if pos_id is not None or pos_name is not None:
                normalized_pos = {
                    'id': str(pos_id if pos_id is not None else pos_name).strip(),
                    'name': str(pos_name if pos_name is not None else pos_id).strip(),
                    'description': ''
                }
            else:
                normalized_pos = None

        # Extract SIASN organization hierarchy (unorId, unorIndukId, unorIndukNama) and prioritize top-level unit_organisasi_name
        unor_id = self._pick_first_value(raw_json, ['unorId', 'unor_id'])
        unor_nama = (normalized_org.get('name') if normalized_org else None) or self._pick_first_value(raw_json, ['unorNama', 'unor_nama'])
        unor_induk_id = self._pick_first_value(raw_json, ['unorIndukId', 'unor_induk_id'])
        unor_induk_nama = self._pick_first_value(raw_json, ['unorIndukNama', 'unor_induk_nama'])
        asn_jenjang_jabatan = self._pick_first_value(raw_json, ['asnJenjangJabatan', 'asn_jenjang_jabatan'])
        if not asn_jenjang_jabatan:
            asn_jenjang_jabatan = self._pick_first_value(raw_user, ['asnJenjangJabatan', 'asn_jenjang_jabatan'])

        # Extract top-level CMB avatar URL
        raw_avatar = self._pick_first_value(raw_user, ['avatar'])
        avatar_url = str(raw_avatar).strip() if raw_avatar is not None else None

        kelas_jabatan = self._pick_first_value(raw_user, ['kelas_jabatan', 'kelasjabatan'])
        if not kelas_jabatan and raw_json:
            kelas_jabatan = self._pick_first_value(raw_json, ['kelas_jabatan', 'kelasJabatan'])

        phone_keys = ['noHP', 'no_hp', 'noHp', 'phone', 'noTelp', 'no_telp', 'telepon', 'telp', 'hp', 'handphone', 'whatsapp', 'wa']
        raw_phone = self._pick_first_value(raw_user, phone_keys)
        if not raw_phone and raw_json:
            raw_phone = self._pick_first_value(raw_json, phone_keys)

        normalized = {
            'id': self._pick_first_value(raw_user, ['id', 'external_id', 'pegawai_id', 'id_pegawai', 'nip']),
            'name': self._pick_first_value(raw_user, ['name', 'nama', 'full_name', 'nama_pegawai'], default='Unknown User'),
            'email': self._pick_first_value(raw_user, ['email', 'mail']),
            'created_at': self._pick_first_value(raw_user, ['created_at', 'createdAt', 'tgl_buat', 'tanggal_dibuat']),
            'updated_at': self._pick_first_value(raw_user, ['updated_at', 'updatedAt', 'tgl_ubah', 'tanggal_diubah']),
            'status': self._pick_first_value(raw_user, ['status', 'active_status', 'state'], default='ACTIVE'),
            'timezone': self._pick_first_value(raw_user, ['timezone', 'tz'], default='Asia/Jakarta'),
            'nip': self._pick_first_value(raw_user, ['nip', 'no_induk_pegawai', 'nomor_induk']),
            'golongan': self._pick_first_value(raw_user, ['golongan', 'gol']),
            'kelas_jabatan': kelas_jabatan,
            'jenis_jabatan': self._pick_first_value(raw_user, ['jenis_jabatan', 'jenisjabatan']),
            'avatar': avatar_url,
            'unit_organisasi': normalized_org,
            'jabatan': normalized_pos,
            'unor_id': str(unor_id).strip() if unor_id is not None else None,
            'unor_nama': str(unor_nama).strip() if unor_nama is not None else None,
            'unor_induk_id': str(unor_induk_id).strip() if unor_induk_id is not None else None,
            'unor_induk_nama': str(unor_induk_nama).strip() if unor_induk_nama is not None else None,
            'asn_jenjang_jabatan': str(asn_jenjang_jabatan).strip()[:150] if asn_jenjang_jabatan is not None else None,
            'phone': str(raw_phone).strip()[:30] if raw_phone is not None else None,
        }

        if not normalized['id']:
            fallback_id = normalized.get('nip') or normalized.get('email')
            if fallback_id:
                normalized['id'] = str(fallback_id)
            else:
                normalized['id'] = f"row-{idx + 1}"

        return normalized

    def _extract_atasan_from_peta_item(self, item):
        """Extract supervisor (atasan) metadata from a Peta Jabatan penempatan record."""
        if not isinstance(item, dict):
            return None

        nested_atasan = None
        for nested_key in ('atasan', 'atasan_langsung', 'pejabat_penilai', 'supervisor'):
            candidate = item.get(nested_key)
            if isinstance(candidate, dict):
                nested_atasan = candidate
                break

        atasan_nip = self._pick_first_value(
            item,
            ['atasan_nip', 'nip_atasan', 'atasan_langsung_nip', 'nip_atasan_langsung', 'penilai_nip', 'nip_penilai']
        )
        if not atasan_nip and nested_atasan:
            atasan_nip = self._pick_first_value(nested_atasan, ['nip', 'nip_pegawai', 'no_induk_pegawai'])

        atasan_nama = self._pick_first_value(
            item,
            ['atasan_nama', 'nama_atasan', 'atasan_langsung_nama', 'nama_atasan_langsung', 'penilai_nama', 'nama_penilai']
        )
        if not atasan_nama and nested_atasan:
            atasan_nama = self._pick_first_value(nested_atasan, ['nama', 'name', 'nama_pegawai', 'full_name'])

        atasan_jabatan = self._pick_first_value(
            item,
            ['atasan_jabatan', 'jabatan_atasan', 'atasan_langsung_jabatan', 'jabatan_atasan_langsung', 'penilai_jabatan', 'jabatan_penilai']
        )
        if not atasan_jabatan and nested_atasan:
            atasan_jabatan = self._pick_first_value(nested_atasan, ['jabatan', 'nama_jabatan', 'position'])

        atasan_unit = self._pick_first_value(
            item,
            ['atasan_unit', 'unit_atasan', 'atasan_unor', 'unor_atasan', 'unit_kerja_atasan']
        )
        if not atasan_unit and nested_atasan:
            atasan_unit = self._pick_first_value(nested_atasan, ['unit', 'unit_kerja', 'unor_nama', 'nama_unit'])

        if not any([atasan_nip, atasan_nama, atasan_jabatan, atasan_unit]):
            return None

        return {
            'atasan_nip': str(atasan_nip).strip()[:50] if atasan_nip is not None else None,
            'atasan_nama': str(atasan_nama).strip()[:150] if atasan_nama is not None else None,
            'atasan_jabatan': str(atasan_jabatan).strip()[:255] if atasan_jabatan is not None else None,
            'atasan_unit': str(atasan_unit).strip()[:255] if atasan_unit is not None else None,
        }

    def _fetch_peta_penempatan_map(self):
        """Fetch Peta Jabatan penempatan list and return (dict_by_nip, warning_message_or_None)."""
        import requests

        token = str(getattr(settings, 'PETA_API_TOKEN', '') or '').strip()
        if not token:
            return {}, "PETA_API_TOKEN is empty; supervisor/gender data was not synced."

        urls = [
            str(getattr(settings, 'PETA_API_URL', '') or '').strip(),
            str(getattr(settings, 'PETA_API_FALLBACK_URL', '') or '').strip(),
        ]
        urls = [u for u in urls if u]
        if not urls:
            return {}, "PETA_API_URL is empty; supervisor/gender data was not synced."

        header_name = str(getattr(settings, 'PETA_API_TOKEN_HEADER', 'x-api-token') or 'x-api-token').strip()
        timeout = int(getattr(settings, 'PETA_API_TIMEOUT', 30) or 30)
        verify_ssl = bool(getattr(settings, 'PETA_API_VERIFY_SSL', True))
        headers = {header_name: token, 'Accept': 'application/json'}

        payload = None
        last_error = None
        import time as _time
        for url in urls:
            for attempt in range(1, 4):
                try:
                    resp = requests.get(url, headers=headers, timeout=timeout, verify=verify_ssl)
                    if resp.status_code == 200:
                        payload = resp.json()
                        break
                    last_error = f"HTTP {resp.status_code} from {url}"
                    print(f"Peta Jabatan API {url} returned HTTP {resp.status_code} (attempt {attempt}/3)")
                    if resp.status_code not in (502, 503, 504):
                        break
                except Exception as exc:
                    last_error = f"{type(exc).__name__} from {url}: {exc}"
                    print(f"Peta Jabatan API error ({url}, attempt {attempt}/3): {exc}")
                if attempt < 3:
                    _time.sleep(1.5 * attempt)
            if payload is not None:
                break

        if payload is None:
            return {}, f"Peta Jabatan API unreachable ({last_error or 'unknown error'}); supervisor/gender data was not updated."

        if isinstance(payload, list):
            items = payload
        elif isinstance(payload, dict):
            items = None
            for key in ('data', 'results', 'rows', 'items', 'penempatan'):
                if isinstance(payload.get(key), list):
                    items = payload[key]
                    break
            if items is None:
                items = []
        else:
            items = []

        by_nip = {}
        subordinates_by_nip = {}
        for item in items:
            if not isinstance(item, dict):
                continue
            emp_nip = self._pick_first_value(item, ['nip', 'nip_pegawai', 'pegawai_nip', 'no_induk_pegawai'])
            if not emp_nip:
                continue
            nip_key = str(emp_nip).strip()
            by_nip[nip_key] = item

            sup_nip = self._pick_first_value(
                item,
                ['atasan_langsung_nip', 'atasan_nip', 'nip_atasan', 'nip_atasan_langsung']
            )
            if sup_nip:
                sup_key = str(sup_nip).strip()
                sub_name = self._pick_first_value(item, ['name', 'nama', 'nama_pegawai', 'full_name']) or nip_key
                sub_jab = self._pick_first_value(item, ['st_jabatan', 'sk_jabatan', 'jabatanNama', 'jabatan_nama']) or ''
                sub_unit = self._pick_first_value(item, ['st_unor', 'sk_unor', 'unor_nama']) or ''
                subordinates_by_nip.setdefault(sup_key, []).append({
                    'nip': nip_key,
                    'nama': str(sub_name).strip()[:150],
                    'jabatan': str(sub_jab).strip()[:255],
                    'unit': str(sub_unit).strip()[:255],
                })

        peta_map = {}
        for nip_key, item in by_nip.items():
            atasan_info = self._extract_atasan_from_peta_item(item) or {
                'atasan_nip': None,
                'atasan_nama': None,
                'atasan_jabatan': None,
                'atasan_unit': None,
            }
            sup_nip = atasan_info.get('atasan_nip')
            if sup_nip and sup_nip in by_nip:
                sup_item = by_nip[sup_nip]
                if not atasan_info.get('atasan_nama'):
                    sup_name = self._pick_first_value(sup_item, ['name', 'nama', 'nama_pegawai', 'full_name'])
                    if sup_name:
                        atasan_info['atasan_nama'] = str(sup_name).strip()[:150]
                if not atasan_info.get('atasan_jabatan'):
                    sup_jab = self._pick_first_value(sup_item, ['st_jabatan', 'sk_jabatan', 'jabatanNama', 'jabatan_nama'])
                    if sup_jab:
                        atasan_info['atasan_jabatan'] = str(sup_jab).strip()[:255]
                if not atasan_info.get('atasan_unit'):
                    sup_unit = self._pick_first_value(sup_item, ['st_unor', 'sk_unor', 'unor_nama'])
                    if sup_unit:
                        atasan_info['atasan_unit'] = str(sup_unit).strip()[:255]

            pangkat_gol = self._pick_first_value(item, ['pangkat_golongan', 'pangkatGolongan'])
            if not pangkat_gol:
                pangkat = self._pick_first_value(item, ['pangkat'])
                gol = self._pick_first_value(item, ['golongan'])
                if pangkat and gol:
                    pangkat_gol = f"{pangkat} ({gol})"
                else:
                    pangkat_gol = pangkat or gol
            jenis_kelamin = self._pick_first_value(item, ['jenis_kelamin', 'jenisKelamin', 'gender'])
            peta_phone = self._pick_first_value(
                item,
                ['phone', 'no_hp', 'noHp', 'no_telp', 'noTelp', 'telepon', 'telp', 'hp', 'handphone', 'whatsapp']
            )
            bawahan_list = sorted(
                subordinates_by_nip.get(nip_key, []),
                key=lambda sub: (sub.get('nama') or '').lower()
            )

            peta_map[nip_key] = {
                **atasan_info,
                'pangkat_golongan': str(pangkat_gol).strip()[:100] if pangkat_gol is not None else None,
                'jenis_kelamin': str(jenis_kelamin).strip()[:30] if jenis_kelamin is not None else None,
                'phone': str(peta_phone).strip()[:30] if peta_phone is not None else None,
                'bawahan_langsung': bawahan_list,
            }

        print(f"Loaded {len(peta_map)} HR/supervisor mappings from Peta Jabatan API")
        if not peta_map:
            return peta_map, "Peta Jabatan API returned 0 valid NIP mappings."
        return peta_map, None

    def _extract_users_payload(self, external_data):
        """Extract success flag, message, and user list from multiple API response formats."""
        if isinstance(external_data, list):
            return True, None, external_data

        if not isinstance(external_data, dict):
            return False, 'Invalid response format: expected JSON object or array.', []

        message = external_data.get('message') or external_data.get('error') or external_data.get('detail')

        if 'status' in external_data:
            success = str(external_data.get('status')).strip().lower() in {'success', 'ok', 'true'}
        elif 'success' in external_data:
            success = bool(external_data.get('success'))
        else:
            success = True

        users_data = external_data.get('data', [])
        if isinstance(users_data, dict):
            users_data = (
                users_data.get('data')
                or users_data.get('results')
                or users_data.get('items')
                or users_data.get('pegawai')
                or users_data.get('users')
                or []
            )

        if not isinstance(users_data, list):
            users_data = []

        return success, message, users_data

    def _is_active_external_status(self, raw_status):
        value = str(raw_status or '').strip().lower()
        return value in {'active', 'aktif', '1', 'true', 'enabled'}

    def post(self, request):
        # Verify admin access
        if not hasattr(request.user, 'role') or not request.user.is_admin:
            return Response(
                {'error': 'Admin access required. Only admins can sync external users.'},
                status=status.HTTP_403_FORBIDDEN
            )

        # Reset sync state at the beginning
        reset_sync_state()

        # Create SyncHistory record to track this sync operation
        sync_record = api_models.SyncHistory.start_sync('external_users')

        try:
            external_api_url = self._build_external_api_url()
            token_candidates = self._build_external_api_token_candidates()
            verify_mode = self._build_external_api_verify()

            if not token_candidates:
                config_error = (
                    "External API token is missing or invalid placeholder. "
                    "Set EXTERNAL_API_TOKEN in .env/.env.staging."
                )
                sync_record.fail_sync(config_error)
                update_sync_state(
                    is_syncing=False,
                    status='error',
                    completion_timestamp=datetime.now().isoformat()
                )
                return Response({'error': config_error}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

            print(f"Attempting to fetch data from: {external_api_url}")

            full_api_url = self._append_external_api_query_params(external_api_url)

            try:
                response = None
                selected_token = None
                for idx, token in enumerate(token_candidates):
                    headers = self._build_external_api_headers(token)
                    response = requests.get(
                        full_api_url,
                        headers=headers,
                        verify=verify_mode,
                        timeout=getattr(settings, 'EXTERNAL_API_TIMEOUT', 30)
                    )
                    print(f"Response status code: {response.status_code} (token candidate {idx + 1}/{len(token_candidates)})")

                    # Try next token candidate for auth failures only.
                    if response.status_code in {401, 403} and idx < len(token_candidates) - 1:
                        print(f"Auth failed with token candidate {idx + 1}, trying fallback token...")
                        continue

                    selected_token = token
                    break
            except requests.exceptions.SSLError as ssl_error:
                ssl_hint = (
                    "TLS certificate verification failed when calling external API. "
                    "Configure EXTERNAL_API_CA_BUNDLE with trusted CA chain or set "
                    "EXTERNAL_API_VERIFY_SSL=False only for temporary troubleshooting."
                )
                error_msg = f"External API SSL error: {str(ssl_error)}. {ssl_hint}"
                print(f"❌ SSL ERROR: {error_msg}")
                print(f"   Verify Mode: {verify_mode}")
                print(f"   API URL: {external_api_url}")
                sync_record.fail_sync(error_msg)
                update_sync_state(
                    is_syncing=False,
                    status='error',
                    completion_timestamp=datetime.now().isoformat()
                )
                return Response({'error': error_msg}, status=status.HTTP_502_BAD_GATEWAY)
            except requests.exceptions.RequestException as req_error:
                upstream_error_msg = f"External API request failed: {str(req_error)}"
                endpoint_config = str(getattr(settings, 'EXTERNAL_API_USERS_ENDPOINT', '/api/pegawai') or '').strip()
                if endpoint_config in {'/api', 'api'}:
                    upstream_error_msg += " Hint: EXTERNAL_API_USERS_ENDPOINT is '/api'. Use '/api/pegawai' for Pegawai sync."
                print(f"❌ REQUEST ERROR: {upstream_error_msg}")
                sync_record.fail_sync(upstream_error_msg)
                update_sync_state(
                    is_syncing=False,
                    status='error',
                    completion_timestamp=datetime.now().isoformat()
                )
                return Response({'error': upstream_error_msg}, status=status.HTTP_502_BAD_GATEWAY)

            try:
                external_data = response.json()
            except ValueError:
                raw_preview = (response.text or '')[:300]
                error_msg = f"External API returned non-JSON response (HTTP {response.status_code}). Preview: {raw_preview}"
                print(f"❌ JSON PARSE ERROR: {error_msg}")
                sync_record.fail_sync(error_msg)
                update_sync_state(
                    is_syncing=False,
                    status='error',
                    completion_timestamp=datetime.now().isoformat()
                )
                return Response({'error': error_msg}, status=status.HTTP_502_BAD_GATEWAY)

            print(f"Received data keys: {list(external_data.keys()) if isinstance(external_data, dict) else 'Not a dict'}")

            if response.status_code >= 400:
                upstream_msg = None
                if isinstance(external_data, dict):
                    upstream_msg = external_data.get('message') or external_data.get('error') or external_data.get('detail')
                error_msg = f"External API returned HTTP {response.status_code}: {upstream_msg or 'Unknown error'}"
                sync_record.fail_sync(error_msg)
                update_sync_state(
                    is_syncing=False,
                    status='error',
                    completion_timestamp=datetime.now().isoformat()
                )
                if response.status_code in {401, 403}:
                    auth_hint = (
                        " External API authentication failed. Verify EXTERNAL_API_TOKEN value "
                        "and confirm server IP whitelist with upstream provider."
                    )
                    return Response({'error': error_msg + auth_hint}, status=status.HTTP_403_FORBIDDEN)
                return Response({'error': error_msg}, status=status.HTTP_502_BAD_GATEWAY)

            success, upstream_message, raw_users_data, pagination_errors = self._collect_all_external_users(
                full_api_url,
                external_data,
                selected_token,
                verify_mode,
            )
            if not success:
                error_msg = f"External API returned error: {upstream_message or 'Unknown error'}"
                sync_record.fail_sync(error_msg)
                update_sync_state(
                    is_syncing=False,
                    status='error',
                    completion_timestamp=datetime.now().isoformat()
                )
                return Response({'error': error_msg}, status=status.HTTP_400_BAD_REQUEST)

            if pagination_errors:
                print(f"⚠️ Pagination warnings: {pagination_errors}")

            users_data = []
            normalization_errors = [{'external_id': 'pagination', 'error': err} for err in pagination_errors]
            for idx, item in enumerate(raw_users_data):
                if not isinstance(item, dict):
                    normalization_errors.append({
                        'external_id': f'row-{idx + 1}',
                        'error': f'Invalid user payload type: {type(item).__name__}'
                    })
                    continue
                users_data.append(self._normalize_external_user(item, idx))

            if len(users_data) == 0:
                payload_keys = list(external_data.keys()) if isinstance(external_data, dict) else type(external_data).__name__
                empty_msg = (
                    f"External API returned 0 users from {external_api_url} "
                    f"(payload keys: {payload_keys}). Verify EXTERNAL_API_BASE_URL, "
                    f"EXTERNAL_API_USERS_ENDPOINT, EXTERNAL_API_TOKEN, and pagination settings."
                )
                print(f"⚠️ EMPTY EXTERNAL USERS PAYLOAD: {empty_msg}")
                sync_record.fail_sync(empty_msg)
                update_sync_state(
                    is_syncing=False,
                    status='error',
                    completion_timestamp=datetime.now().isoformat()
                )
                return Response({'error': empty_msg}, status=status.HTTP_502_BAD_GATEWAY)

            print(f"Processing {len(users_data)} users from external API")
            if users_data:
                print(f"Sample user structure: {list(users_data[0].keys()) if users_data[0] else 'No first user'}")

            sync_results = {
                'total_users': len(users_data),
                'created': 0,
                'updated': 0,
                'failed': len(normalization_errors),
                'errors': normalization_errors.copy()
            }

            update_sync_state(
                is_syncing=True,
                total=len(users_data),
                created=0,
                updated=0,
                failed=sync_results['failed'],
                errors=sync_results['errors'],
                new=0,
                changed=0,
                unchanged=0,
                comparison_complete=False
            )

            from api.okk_master_service import fetch_master_pegawai_unor_induk_map
            master_unor_induk_map, master_unor_warning = fetch_master_pegawai_unor_induk_map()
            if master_unor_warning:
                print(f"⚠️ OKK Master Pegawai sync warning: {master_unor_warning}")
                sync_results['errors'].append({
                    'external_id': 'okk_master_pegawai',
                    'error': master_unor_warning
                })
                sync_results['failed'] = len(sync_results['errors'])
                update_sync_state(
                    failed=sync_results['failed'],
                    errors=sync_results['errors']
                )

            if master_unor_induk_map:
                for u in users_data:
                    nip_key = str(u.get('nip') or '').strip()
                    if nip_key and nip_key in master_unor_induk_map:
                        u['unor_induk_nama'] = master_unor_induk_map[nip_key]

            print("Starting user data comparison...")
            categorized_users = categorize_users_for_sync(users_data)

            update_sync_state(
                new=len(categorized_users['new']),
                changed=len(categorized_users['changed']),
                unchanged=len(categorized_users['unchanged']),
                comparison_complete=True
            )

            print(
                f"Comparison complete: {len(categorized_users['new'])} new, "
                f"{len(categorized_users['changed'])} changed, "
                f"{len(categorized_users['unchanged'])} unchanged"
            )

            peta_map, peta_warning = self._fetch_peta_penempatan_map()
            if peta_warning:
                print(f"⚠️ Peta Jabatan sync warning: {peta_warning}")
                sync_results['errors'].append({
                    'external_id': 'peta_jabatan',
                    'error': peta_warning
                })
                sync_results['failed'] = len(sync_results['errors'])
                update_sync_state(
                    failed=sync_results['failed'],
                    errors=sync_results['errors']
                )
            atasan_sync_now = timezone.now() if peta_map else None

            users_to_process = categorized_users['new'] + categorized_users['changed']

            for user_data in users_to_process:
                try:
                    if not user_data.get('email') or user_data.get('email') == '':
                        nip = user_data.get('nip', user_data.get('id', ''))
                        user_data['email'] = f"{nip}@external-system.local"
                        print(f"Email missing for user {user_data.get('id')}, generated: {user_data['email']}")

                    serializer = api_serializer.ExternalUserDataSerializer(data=user_data)
                    if not serializer.is_valid():
                        sync_results['errors'].append({
                            'external_id': user_data.get('id'),
                            'errors': serializer.errors
                        })
                        sync_results['failed'] = len(sync_results['errors'])
                        update_sync_state(
                            failed=sync_results['failed'],
                            errors=sync_results['errors']
                        )
                        continue

                    validated_data = serializer.validated_data

                    org_unit = None
                    if validated_data.get('unit_organisasi'):
                        org_unit_data = validated_data['unit_organisasi']
                        org_ext_id = str(org_unit_data.get('id') or '').strip()
                        if org_ext_id:
                            org_unit, _ = OrganizationUnit.objects.update_or_create(
                                external_id=org_ext_id[:50],
                                defaults={
                                    'name': str(org_unit_data.get('name') or 'Unknown')[:200],
                                    'description': org_unit_data.get('description', '')
                                }
                            )

                    position = None
                    if validated_data.get('jabatan'):
                        position_data = validated_data['jabatan']
                        pos_ext_id = str(position_data.get('id') or '').strip()
                        if pos_ext_id:
                            position, _ = Position.objects.update_or_create(
                                external_id=pos_ext_id[:50],
                                defaults={
                                    'name': str(position_data.get('name') or 'Unknown')[:200],
                                    'description': position_data.get('description', '')
                                }
                            )

                    user = _find_existing_user_for_sync(
                        external_id=validated_data.get('id'),
                        nip=validated_data.get('nip'),
                        email=validated_data.get('email'),
                    )
                    user_created = False

                    if user:
                        if user.external_id != validated_data['id']:
                            print(f"Matched existing user ({user.email}) by NIP/email, updating external_id to {validated_data['id']}")
                            user.external_id = validated_data['id']
                        else:
                            print(f"Found user by external_id: {user.email}")
                    else:
                        print(f"Creating new user: {validated_data['email']}")

                        email_username = validated_data['email'].split('@')[0]
                        username = email_username
                        counter = 1
                        while User.objects.filter(username=username).exists():
                            username = f"{email_username}_{counter}"
                            counter += 1

                        user = User.objects.create(
                            username=username,
                            email=validated_data['email'],
                            full_name=validated_data['name'],
                            external_id=validated_data['id'],
                            nip=validated_data.get('nip'),
                            golongan=validated_data.get('golongan'),
                            kelas_jabatan=validated_data.get('kelas_jabatan'),
                            jenis_jabatan=validated_data.get('jenis_jabatan'),
                            timezone=validated_data.get('timezone', 'Asia/Jakarta'),
                            external_status=validated_data.get('status'),
                            external_created_at=self.parse_datetime_safe(validated_data.get('created_at')),
                            external_updated_at=self.parse_datetime_safe(validated_data.get('updated_at')),
                            last_sync_date=timezone.now(),
                            is_active=self._is_active_external_status(validated_data.get('status')),
                            is_internal=True,
                            user_type='INTERNAL',
                            role='student'
                        )
                        user_created = True
                        sync_results['created'] += 1
                        update_sync_state(created=sync_results['created'])

                    if not user_created:
                        user.full_name = validated_data['name']
                        user.email = validated_data['email']
                        user.nip = validated_data.get('nip')
                        user.golongan = validated_data.get('golongan')
                        user.kelas_jabatan = validated_data.get('kelas_jabatan')
                        user.jenis_jabatan = validated_data.get('jenis_jabatan')
                        user.timezone = validated_data.get('timezone', 'Asia/Jakarta')
                        user.external_status = validated_data.get('status')
                        user.external_created_at = self.parse_datetime_safe(validated_data.get('created_at'))
                        user.external_updated_at = self.parse_datetime_safe(validated_data.get('updated_at'))
                        user.last_sync_date = timezone.now()
                        user.is_active = self._is_active_external_status(validated_data.get('status'))
                        user.is_internal = True
                        user.user_type = 'INTERNAL'
                        user.save()

                        sync_results['updated'] += 1
                        update_sync_state(updated=sync_results['updated'])

                    nip_key = str(validated_data.get('nip') or user.nip or '').strip()
                    atasan_info = peta_map.get(nip_key) if nip_key else None
                    resolved_unor_induk = (
                        (master_unor_induk_map.get(nip_key) if nip_key else None)
                        or validated_data.get('unor_induk_nama')
                        or None
                    )

                    synced_phone = (
                        validated_data.get('phone')
                        or validated_data.get('no_hp')
                        or (atasan_info.get('phone') if atasan_info else None)
                        or ''
                    ).strip()[:30]
                    profile_defaults = {
                        'organization_unit': org_unit,
                        'position': position,
                        'external_avatar': validated_data.get('avatar') or None,
                        'unor_id': validated_data.get('unor_id') or None,
                        'unor_nama': validated_data.get('unor_nama') or None,
                        'unor_induk_id': validated_data.get('unor_induk_id') or None,
                        'unor_induk_nama': resolved_unor_induk,
                        'asn_jenjang_jabatan': validated_data.get('asn_jenjang_jabatan') or None,
                        'phone': synced_phone or None,
                        'user_type': 'INTERNAL',
                    }
                    if atasan_info:
                        peta_fields = {k: v for k, v in atasan_info.items() if k != 'phone'}
                        profile_defaults.update(peta_fields)
                        profile_defaults['atasan_synced_at'] = atasan_sync_now

                    profile, created = Profile.objects.get_or_create(
                        user=user,
                        defaults=profile_defaults
                    )

                    if not created:
                        profile.organization_unit = org_unit
                        profile.position = position
                        profile.external_avatar = validated_data.get('avatar') or None
                        profile.unor_id = validated_data.get('unor_id') or None
                        profile.unor_nama = validated_data.get('unor_nama') or None
                        profile.unor_induk_id = validated_data.get('unor_induk_id') or None
                        profile.unor_induk_nama = resolved_unor_induk
                        profile.asn_jenjang_jabatan = validated_data.get('asn_jenjang_jabatan') or None
                        if synced_phone:
                            profile.phone = synced_phone
                        profile.user_type = 'INTERNAL'
                        if atasan_info:
                            profile.pangkat_golongan = atasan_info['pangkat_golongan']
                            profile.jenis_kelamin = atasan_info['jenis_kelamin']
                            profile.atasan_nip = atasan_info['atasan_nip']
                            profile.atasan_nama = atasan_info['atasan_nama']
                            profile.atasan_jabatan = atasan_info['atasan_jabatan']
                            profile.atasan_unit = atasan_info['atasan_unit']
                            profile.bawahan_langsung = atasan_info['bawahan_langsung']
                            profile.atasan_synced_at = atasan_sync_now
                        profile.save()

                except Exception as e:
                    error_msg = str(e)
                    print(
                        f"Error processing user {user_data.get('id', 'unknown')} "
                        f"({user_data.get('email', 'no-email')}): {error_msg}"
                    )
                    sync_results['errors'].append({
                        'external_id': user_data.get('id'),
                        'name': user_data.get('name', 'Unknown'),
                        'email': user_data.get('email', 'Unknown'),
                        'error': error_msg
                    })
                    sync_results['failed'] = len(sync_results['errors'])
                    update_sync_state(
                        failed=sync_results['failed'],
                        errors=sync_results['errors']
                    )
                    continue

            if peta_map or master_unor_induk_map:
                # Ensure unchanged internal users also receive supervisor and st_unor_induk updates
                internal_users = User.objects.filter(
                    is_internal=True,
                    nip__isnull=False
                ).exclude(nip='').select_related('profile')
                for int_user in internal_users:
                    nip_str = str(int_user.nip).strip()
                    atasan_info = peta_map.get(nip_str) if peta_map else None
                    new_unor_induk = master_unor_induk_map.get(nip_str) if master_unor_induk_map else None
                    prof = getattr(int_user, 'profile', None)
                    if not prof:
                        continue
                    update_fields = []
                    if new_unor_induk and (prof.unor_induk_nama or '').strip() != new_unor_induk:
                        prof.unor_induk_nama = new_unor_induk
                        update_fields.append('unor_induk_nama')
                    if atasan_info and (
                        prof.atasan_synced_at is None
                        or prof.pangkat_golongan != atasan_info['pangkat_golongan']
                        or prof.jenis_kelamin != atasan_info['jenis_kelamin']
                        or prof.atasan_nip != atasan_info['atasan_nip']
                        or prof.atasan_nama != atasan_info['atasan_nama']
                        or prof.atasan_jabatan != atasan_info['atasan_jabatan']
                        or prof.atasan_unit != atasan_info['atasan_unit']
                        or (prof.bawahan_langsung or []) != atasan_info['bawahan_langsung']
                    ):
                        prof.pangkat_golongan = atasan_info['pangkat_golongan']
                        prof.jenis_kelamin = atasan_info['jenis_kelamin']
                        prof.atasan_nip = atasan_info['atasan_nip']
                        prof.atasan_nama = atasan_info['atasan_nama']
                        prof.atasan_jabatan = atasan_info['atasan_jabatan']
                        prof.atasan_unit = atasan_info['atasan_unit']
                        prof.bawahan_langsung = atasan_info['bawahan_langsung']
                        prof.atasan_synced_at = atasan_sync_now
                        update_fields.extend([
                            'pangkat_golongan',
                            'jenis_kelamin',
                            'atasan_nip',
                            'atasan_nama',
                            'atasan_jabatan',
                            'atasan_unit',
                            'bawahan_langsung',
                            'atasan_synced_at',
                        ])
                    if update_fields:
                        prof.save(update_fields=update_fields)
                        sync_results['updated'] += 1
                        update_sync_state(updated=sync_results['updated'])

            print(
                f"Sync completed: {sync_results['created']} created, "
                f"{sync_results['updated']} updated, "
                f"{len(sync_results['errors'])} errors"
            )

            # Otomatis sinkronkan hierarki SOTK (OrganizationUnit.parent & Profile.unor_induk_nama)
            try:
                from django.core.management import call_command
                call_command('sync_sotk_hierarchy')
            except Exception as sotk_err:
                print(f"[SyncSOTK] Warning running sync_sotk_hierarchy: {sotk_err}")

            # Invalidate evaluation leaderboard cache if any users were created or updated
            if sync_results['created'] > 0 or sync_results['updated'] > 0:
                try:
                    from django.core.cache import cache
                    if hasattr(cache, 'delete_pattern'):
                        cache.delete_pattern('course_leaderboard:eval:*')
                except Exception as cache_err:
                    print(f"[SyncCache] Warning clearing evaluation cache: {cache_err}")

            sync_record.complete_sync(
                created=sync_results['created'],
                updated=sync_results['updated'],
                failed=sync_results['failed'],
                total=len(users_data),
                notes=(
                    f"Successfully synced {len(users_data)} users from external API. "
                    f"{len(categorized_users['new'])} new, "
                    f"{len(categorized_users['changed'])} changed, "
                    f"{len(categorized_users['unchanged'])} unchanged."
                )
            )

            now_timestamp = datetime.now().isoformat()
            update_sync_state(
                is_syncing=False,
                status='completed',
                completion_timestamp=now_timestamp,
                last_successful_sync_timestamp=now_timestamp
            )

            return Response({
                'message': 'User synchronization completed successfully',
                'results': sync_results,
                'sync_record_id': sync_record.id,
                'last_sync_time': sync_record.completed_at
            }, status=status.HTTP_200_OK)

        except Exception as e:
            print(f"Unexpected error in sync: {str(e)}")
            sync_record.fail_sync(f'Synchronization failed: {str(e)}')
            update_sync_state(
                is_syncing=False,
                status='error',
                completion_timestamp=datetime.now().isoformat()
            )
            return Response({
                'error': f'Synchronization failed: {str(e)}'
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)




class SyncProgressAPIView(APIView):
    """
    Get real-time progress of ongoing sync operation
    
    Provides live updates while sync is in progress from in-memory state.
    Also returns last successful sync info from database.
    Requires admin authentication.
    
    Response:
    {
        "is_syncing": boolean,
        "status": "idle|initializing|syncing|completed|error|cancelled",
        "completion_timestamp": ISO timestamp when sync completed,
        "last_successful_sync_timestamp": ISO timestamp of last successful sync,
        "created": integer,      # Users created so far
        "updated": integer,      # Users updated so far
        "failed": integer,       # Users failed
        "total": integer,        # Total users to sync
        "new": integer,          # New users detected (not in system)
        "changed": integer,      # Changed users detected (will be updated)
        "unchanged": integer,    # Unchanged users (skipped)
        "comparison_complete": boolean,  # Whether data comparison is done
        "errors": array,         # Error details
        "last_sync_info": {...}  # Last successful sync from database
    }
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]
    
    def get(self, request):
        """Get current sync progress"""
        # Verify admin access
        if not hasattr(request.user, 'role') or not (request.user.is_admin):
            return Response(
                {'error': 'Admin access required. Only admins can view sync progress.'},
                status=status.HTTP_403_FORBIDDEN
            )
        
        # Return current sync state (in-memory for real-time progress)
        state = get_sync_state()
        
        # Get last successful sync from database
        last_successful_sync = api_models.SyncHistory.get_last_successful_sync('external_users')
        
        last_sync_info = None
        if last_successful_sync:
            last_sync_info = {
                'id': last_successful_sync.id,
                'started_at': last_successful_sync.started_at.isoformat(),
                'completed_at': last_successful_sync.completed_at.isoformat() if last_successful_sync.completed_at else None,
                'status': last_successful_sync.status,
                'total_records': last_successful_sync.total_records,
                'created_records': last_successful_sync.created_records,
                'updated_records': last_successful_sync.updated_records,
                'failed_records': last_successful_sync.failed_records,
                'total_changed': last_successful_sync.total_changed,
                'duration': last_successful_sync.duration,
                'duration_seconds': last_successful_sync.duration_seconds,
                'notes': last_successful_sync.notes
            }
        
        return Response({
            'is_syncing': state['is_syncing'],
            'status': state.get('status', 'idle'),
            'completion_timestamp': state.get('completion_timestamp'),
            'last_successful_sync_timestamp': state.get('last_successful_sync_timestamp'),
            'created': state['created'],
            'updated': state['updated'],
            'failed': state['failed'],
            'total': state['total'],
            'new': state.get('new', 0),
            'changed': state.get('changed', 0),
            'unchanged': state.get('unchanged', 0),
            'comparison_complete': state.get('comparison_complete', False),
            'errors': state['errors'],
            'last_sync_info': last_sync_info
        }, status=status.HTTP_200_OK)




@method_decorator(csrf_exempt, name='dispatch')
class LastSyncInfoAPIView(APIView):
    """
    Get last sync time from database
    
    ✨ SPRINT 1 SECURITY FIX: Requires authentication to prevent information disclosure
    Returns the last successful sync timestamp and statistics.
    
    Response:
    {
        "last_sync_time": ISO timestamp or null,
        "sync_info": {
            "id": integer,
            "started_at": ISO timestamp,
            "completed_at": ISO timestamp,
            "status": "completed|in_progress|failed|cancelled",
            "total_records": integer,
            "created_records": integer,
            "updated_records": integer,
            "failed_records": integer,
            "duration": "HH:MM:SS",
            "duration_seconds": integer,
            "notes": string
        }
    }
    """
    # ✨ SPRINT 1 SECURITY: Require authentication instead of AllowAny
    # Prevents information disclosure about sync operations
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]
    
    def get(self, request):
        """Get last sync time info"""
        try:
            # Get last successful sync from database
            last_sync = api_models.SyncHistory.get_last_successful_sync('external_users')
            
            if not last_sync:
                return Response({
                    'last_sync_time': None,
                    'sync_info': None,
                    'message': 'No sync history available'
                }, status=status.HTTP_200_OK)
            
            sync_info = {
                'id': last_sync.id,
                'started_at': last_sync.started_at.isoformat(),
                'completed_at': last_sync.completed_at.isoformat() if last_sync.completed_at else None,
                'status': last_sync.status,
                'total_records': last_sync.total_records,
                'created_records': last_sync.created_records,
                'updated_records': last_sync.updated_records,
                'failed_records': last_sync.failed_records,
                'total_changed': last_sync.total_changed,
                'duration': last_sync.duration,
                'duration_seconds': last_sync.duration_seconds,
                'notes': last_sync.notes
            }
            
            return Response({
                'last_sync_time': last_sync.completed_at.isoformat() if last_sync.completed_at else None,
                'sync_info': sync_info
            }, status=status.HTTP_200_OK)
            
        except Exception as e:
            print(f"Error in LastSyncInfoAPIView: {str(e)}")
            return Response({
                'error': f'Error retrieving sync information: {str(e)}'
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)




# ==================== TIER 1: CONTENT GAP ANALYSIS ====================

class ContentGapAnalysisView(generics.ListCreateAPIView):
    """
    Analyze failed searches to identify content creation gaps.
    GET: List all content gaps sorted by priority
    POST: Manually trigger analysis of failed searches
    """
    queryset = api_models.ContentGap.objects.all()
    serializer_class = api_serializer.ContentGapSerializer
    permission_classes = [IsAuthenticated]
    
    def list(self, request, *args, **kwargs):
        """Get top content gaps"""
        gaps = api_models.ContentGap.objects.all()[:20]
        serializer = self.get_serializer(gaps, many=True)
        return Response({
            'success': True,
            'count': len(gaps),
            'gaps': serializer.data
        })
    
    def create(self, request, *args, **kwargs):
        """Trigger content gap analysis from failed searches"""
        try:
            days = request.data.get('days', 30)
            count = api_models.ContentGap.update_from_failed_searches(days=days)
            
            gaps = api_models.ContentGap.objects.all()[:20]
            serializer = self.get_serializer(gaps, many=True)
            
            return Response({
                'success': True,
                'message': f'Analyzed {count} failed searches',
                'gaps': serializer.data
            }, status=status.HTTP_200_OK)
        except Exception as e:
            return Response({
                'success': False,
                'error': str(e)
            }, status=status.HTTP_400_BAD_REQUEST)




class ContentGapDetailView(generics.RetrieveUpdateDestroyAPIView):
    """Get or update specific content gap"""
    queryset = api_models.ContentGap.objects.all()
    serializer_class = api_serializer.ContentGapSerializer
    permission_classes = [IsAuthenticated]




# ==================== TIER 1: AT-RISK STUDENT DETECTION ====================

class StudentRiskAssessmentView(generics.ListAPIView):
    """
    Get list of at-risk students sorted by risk level.
    Filter options: risk_level, course_id
    """
    queryset = api_models.StudentRiskAssessment.objects.all()
    serializer_class = api_serializer.StudentRiskAssessmentSerializer
    permission_classes = [IsAuthenticated]
    
    def get_queryset(self):
        queryset = api_models.StudentRiskAssessment.objects.all()
        
        # Filter by risk level
        risk_level = self.request.query_params.get('risk_level')
        if risk_level:
            queryset = queryset.filter(risk_level=risk_level)
        
        # Filter by course
        course_id = self.request.query_params.get('course_id')
        if course_id:
            queryset = queryset.filter(enrollment__course_id=course_id)
        
        return queryset.order_by('-risk_score')




class StudentRiskAssessmentDetailView(generics.RetrieveAPIView):
    """Get detailed risk assessment for a specific student"""
    queryset = api_models.StudentRiskAssessment.objects.all()
    serializer_class = api_serializer.StudentRiskAssessmentSerializer
    permission_classes = [IsAuthenticated]




class StudentRiskAssessmentTriggerView(APIView):
    """
    Manually trigger risk assessment for all students.
    This would normally be called by Celery background job daily.
    """
    permission_classes = [IsAuthenticated]
    
    def post(self, request):
        """Trigger assessment of all enrolled students"""
        try:
            count = api_models.StudentRiskAssessment.assess_all_students()
            
            # Get HIGH risk students for response
            high_risk = api_models.StudentRiskAssessment.objects.filter(
                risk_level='HIGH'
            )[:10]
            serializer = api_serializer.StudentRiskAssessmentSerializer(
                high_risk, many=True
            )
            
            return Response({
                'success': True,
                'message': f'Assessed {count} students',
                'high_risk_count': api_models.StudentRiskAssessment.objects.filter(
                    risk_level='HIGH'
                ).count(),
                'medium_risk_count': api_models.StudentRiskAssessment.objects.filter(
                    risk_level='MEDIUM'
                ).count(),
                'high_risk_samples': serializer.data
            }, status=status.HTTP_200_OK)
        except Exception as e:
            return Response({
                'success': False,
                'error': str(e)
            }, status=status.HTTP_400_BAD_REQUEST)




class StudentRiskSummaryView(APIView):
    """Get overall risk summary across platform"""
    permission_classes = [IsAuthenticated]
    
    def get(self, request):
        """Get risk statistics"""
        from django.db.models import Count, Avg
        
        risk_counts = api_models.StudentRiskAssessment.objects.values(
            'risk_level'
        ).annotate(count=Count('id'))
        
        risk_dict = {item['risk_level']: item['count'] for item in risk_counts}
        
        avg_score = api_models.StudentRiskAssessment.objects.aggregate(
            avg=Avg('risk_score')
        )['avg'] or 0
        
        return Response({
            'success': True,
            'total_students': api_models.StudentRiskAssessment.objects.count(),
            'high_risk': risk_dict.get('HIGH', 0),
            'medium_risk': risk_dict.get('MEDIUM', 0),
            'low_risk': risk_dict.get('LOW', 0),
            'average_risk_score': round(avg_score, 2)
        })




class StudentRiskInterventionView(APIView):
    """
    Send template intervention message to an at-risk student.
    Creates a real Notification for the student and marks intervention_sent on the assessment.
    """
    permission_classes = [IsAuthenticated]

    def post(self, request, pk):
        from django.utils import timezone
        from django.shortcuts import get_object_or_404

        try:
            risk = get_object_or_404(api_models.StudentRiskAssessment, pk=pk)
            enrollment = risk.enrollment
            student = enrollment.user
            course = enrollment.course

            student_name = getattr(student, 'full_name', '') or student.username
            course_title = course.title if course else 'Kursus Terdaftar'

            custom_title = request.data.get('title')
            custom_message = request.data.get('message')

            title = custom_title or f"Pendampingan Belajar: {course_title}"
            message = custom_message or (
                f"Yth. {student_name},\n\n"
                f"Tim Pengelola Pembelajaran Setjen DPD RI memperhatikan keaktifan belajar Anda pada materi kursus \"{course_title}\". "
                f"Kami ingin memastikan proses peningkatan kompetensi Anda dapat berjalan lancar tanpa kendala.\n\n"
                f"Apabila Anda menemui kendala teknis atau materi pembelajaran, silakan menghubungi admin/pengampu materi atau melanjutkan modul yang tersedia. "
                f"Tetap semangat dalam menyelesaikan pembelajaran!\n\n"
                f"Salam hormat,\n"
                f"Biro Kepegawaian & Pengelola LMS Setjen DPD RI"
            )

            notification = api_models.Notification.objects.create(
                user=student,
                teacher=None,
                course=course,
                type="Pesan Pendampingan Belajar",
                title=title,
                message=message,
                seen=False,
                date=timezone.now()
            )

            risk.intervention_sent = True
            risk.intervention_date = timezone.now()
            risk.save(update_fields=['intervention_sent', 'intervention_date'])

            serializer = api_serializer.StudentRiskAssessmentSerializer(risk)

            return Response({
                'success': True,
                'message': f'Pesan intervensi berhasil dikirim ke notifikasi {student_name}.',
                'risk': serializer.data,
                'notification_id': notification.id
            }, status=status.HTTP_200_OK)

        except Exception as e:
            return Response({
                'success': False,
                'error': str(e)
            }, status=status.HTTP_400_BAD_REQUEST)




# ==================== TIER 1: COURSE RECOMMENDATIONS ====================

class CourseRecommendationView(generics.ListCreateAPIView):
    """
    Get personalized course recommendations for a user.
    Supports content-based, collaborative, and trending algorithms.
    """
    queryset = api_models.CourseRecommendation.objects.all()
    serializer_class = api_serializer.CourseRecommendationSerializer
    permission_classes = [IsAuthenticated]
    
    def get_queryset(self):
        user = self.request.user
        # Admins, super admins, and staff can monitor all platform recommendations
        if getattr(user, 'role', None) in ['admin', 'super_admin'] or user.is_staff or user.is_superuser:
            return api_models.CourseRecommendation.objects.all().select_related('user', 'course').order_by('-score')
        return api_models.CourseRecommendation.objects.filter(
            user=user
        ).select_related('course').order_by('-score')




class CourseRecommendationDetailView(generics.RetrieveUpdateAPIView):
    """Get or update specific recommendation"""
    queryset = api_models.CourseRecommendation.objects.all()
    serializer_class = api_serializer.CourseRecommendationSerializer
    permission_classes = [IsAuthenticated]




class RecommendationClickTrackView(APIView):
    """Track when user clicks on a recommendation"""
    permission_classes = [IsAuthenticated]
    
    def post(self, request, pk):
        """Mark recommendation as clicked"""
        try:
            recommendation = api_models.CourseRecommendation.objects.get(pk=pk)
            recommendation.mark_clicked()
            
            serializer = api_serializer.CourseRecommendationSerializer(
                recommendation
            )
            return Response({
                'success': True,
                'message': 'Click tracked',
                'recommendation': serializer.data
            })
        except api_models.CourseRecommendation.DoesNotExist:
            return Response({
                'success': False,
                'error': 'Recommendation not found'
            }, status=status.HTTP_404_NOT_FOUND)




class RecommendationConversionTrackView(APIView):
    """Track when user enrolls from a recommendation"""
    permission_classes = [IsAuthenticated]
    
    def post(self, request, pk):
        """Mark recommendation as converted (enrolled)"""
        try:
            recommendation = api_models.CourseRecommendation.objects.get(pk=pk)
            recommendation.mark_enrolled()
            
            serializer = api_serializer.CourseRecommendationSerializer(
                recommendation
            )
            return Response({
                'success': True,
                'message': 'Enrollment tracked',
                'recommendation': serializer.data
            })
        except api_models.CourseRecommendation.DoesNotExist:
            return Response({
                'success': False,
                'error': 'Recommendation not found'
            }, status=status.HTTP_404_NOT_FOUND)




class RecommendationStatsView(APIView):
    """Get recommendation performance statistics"""
    permission_classes = [IsAuthenticated]
    
    def get(self, request):
        """Get CTR and conversion metrics"""
        from django.db.models import Count, Q
        
        total_recs = api_models.CourseRecommendation.objects.count()
        clicked = api_models.CourseRecommendation.objects.filter(
            clicked=True
        ).count()
        enrolled = api_models.CourseRecommendation.objects.filter(
            enrolled=True
        ).count()
        
        ctr = (clicked / total_recs * 100) if total_recs > 0 else 0
        conversion = (enrolled / clicked * 100) if clicked > 0 else 0
        
        # By reason dictionary format with CTR and conversion per reason
        by_reason_qs = api_models.CourseRecommendation.objects.values(
            'reason'
        ).annotate(
            count=Count('id'),
            clicks=Count('id', filter=Q(clicked=True)),
            enrolls=Count('id', filter=Q(enrolled=True))
        )

        by_reason_dict = {}
        for item in by_reason_qs:
            r_key = item['reason'] or 'other'
            c = item['count']
            cl = item['clicks']
            en = item['enrolls']
            by_reason_dict[r_key] = {
                'count': c,
                'clicks': cl,
                'enrollments': en,
                'ctr': round((cl / c * 100) if c > 0 else 0, 2),
                'conversion': round((en / cl * 100) if cl > 0 else 0, 2),
            }
        
        return Response({
            'success': True,
            'total_recommendations': total_recs,
            'total_clicks': clicked,
            'total_enrollments': enrolled,
            'ctr_percent': round(ctr, 2),
            'conversion_percent': round(conversion, 2),
            'by_reason': by_reason_dict
        })




