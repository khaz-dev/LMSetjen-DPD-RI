"""
Admin Access Control Middleware
Mengatasi Temuan Pentest T-01 (PT-BPSI-LMS-002):
"Katalog API /api/v1/ dan Django admin dapat diakses tanpa batasan IP
/admin/login/ 200 tanpa allowlist. Rekomendasi: Batasi /admin/ ke VPN / allowlist IP."

Middleware ini memeriksa IP klien yang mencoba mengakses endpoint /admin/.
Jika IP klien tidak termasuk dalam ADMIN_ALLOWED_IPS yang dikonfigurasi,
permintaan akan ditolak dengan HTTP 403 Forbidden.
"""

import ipaddress
import logging
from django.conf import settings
from django.http import HttpResponseForbidden

try:
    from api.throttling import get_real_client_ip
except ImportError:
    def get_real_client_ip(request):
        return request.META.get('REMOTE_ADDR')

logger = logging.getLogger('security')


class AdminAccessControlMiddleware:
    """
    Membatasi akses rute /admin/ hanya untuk IP/CIDR yang terdaftar di ADMIN_ALLOWED_IPS.
    """
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        path = request.path_info

        # Hanya periksa rute yang diawali dengan /admin/
        if path.startswith('/admin/'):
            allowed_ips_config = getattr(settings, 'ADMIN_ALLOWED_IPS', None)

            # Jika ADMIN_ALLOWED_IPS dikonfigurasi dan tidak kosong
            if allowed_ips_config:
                client_ip = get_real_client_ip(request)
                if not self._is_ip_allowed(client_ip, allowed_ips_config):
                    logger.warning(
                        f"[SECURITY ALERT] Akses ke panel admin ditolak untuk IP '{client_ip}' "
                        f"pada path '{path}'. IP tidak terdaftar dalam ADMIN_ALLOWED_IPS."
                    )
                    return HttpResponseForbidden(
                        "<h1>403 Forbidden</h1>"
                        "<p>Akses ke panel administrasi dibatasi hanya untuk jaringan internal / VPN resmi Setjen DPD RI.</p>",
                        content_type="text/html"
                    )

        return self.get_response(request)

    def _is_ip_allowed(self, client_ip, allowed_list):
        """Memeriksa apakah client_ip berada di dalam daftar IP atau subnet CIDR yang diizinkan."""
        if not client_ip:
            return False

        # Selalu izinkan localhost / loopback untuk keperluan server internal
        if client_ip in ('127.0.0.1', 'localhost', '::1'):
            return True

        try:
            client_ip_obj = ipaddress.ip_address(client_ip)
        except ValueError:
            return False

        for entry in allowed_list:
            entry = str(entry).strip()
            if not entry:
                continue
            if entry in ('*', 'all', 'ANY'):
                return True
            try:
                if '/' in entry:
                    network = ipaddress.ip_network(entry, strict=False)
                    if client_ip_obj in network:
                        return True
                else:
                    target_ip = ipaddress.ip_address(entry)
                    if client_ip_obj == target_ip:
                        return True
            except ValueError:
                # Jika format IP/CIDR tidak valid, lewati entri tersebut
                continue

        return False


class UserLastSeenMiddleware:
    """
    Memperbarui field User.last_seen secara ringan untuk setiap request terautentikasi
    (baik Session maupun JWT Bearer token), dengan throttling cache 60 detik per user
    agar tidak membebani database.
    """
    THROTTLE_SECONDS = 60

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if 'logout-status' not in getattr(request, 'path_info', ''):
            self._touch_user_last_seen(request)
        return self.get_response(request)

    def _resolve_user_id(self, request):
        user = getattr(request, 'user', None)
        if user is not None and getattr(user, 'is_authenticated', False):
            return user.id

        auth_header = request.META.get('HTTP_AUTHORIZATION', '')
        if auth_header.startswith('Bearer '):
            raw_token = auth_header[7:].strip()
            if raw_token:
                try:
                    from rest_framework_simplejwt.tokens import AccessToken
                    token = AccessToken(raw_token)
                    return token.get('user_id')
                except Exception:
                    return None
        return None

    def _touch_user_last_seen(self, request):
        try:
            user_id = self._resolve_user_id(request)
            if not user_id:
                return

            from django.core.cache import cache
            cache_key = f"user_last_seen_touch:{user_id}"
            if cache.get(cache_key):
                return

            from django.contrib.auth import get_user_model
            from django.utils import timezone
            UserModel = get_user_model()
            UserModel.objects.filter(id=user_id).update(last_seen=timezone.now())
            cache.set(cache_key, 1, self.THROTTLE_SECONDS)
        except Exception:
            # Jangan pernah menggagalkan request utama karena pelacakan last_seen
            pass
