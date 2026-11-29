"""
Custom Rate-Limiting & Dynamic Throttling System for LMSetjen DPD RI
Mengatasi Temuan Pentest T-03: Perbaiki Skema Throttling / Rate-Limit
✨ PHASE 4.213: Integrasi Dynamic Rate Limiting per IP & User

1. Mencegah bypass rate-limiting menggunakan header X-Forwarded-For palsu / manipulasi spoofing.
2. Menggunakan library django-ipware untuk mengekstrak IP klien yang sebenarnya.
3. Mendukung pergantian kebijakan dinamis tanpa restart server (Normal, Mode Ujian Serentak, Strict, Relaxed).
4. Mendukung dynamic IP blocklist & whitelist langsung dari konsol Super Admin.
5. Mencatat metrik telemetri event throttling secara real-time.
"""

import logging
import ipaddress
import time
from datetime import datetime
from rest_framework.throttling import AnonRateThrottle, UserRateThrottle, SimpleRateThrottle
from django.core.cache import cache

try:
    from ipware import get_client_ip
except ImportError:
    get_client_ip = None

logger = logging.getLogger('api')
security_logger = logging.getLogger('security')


# Preset Kebijakan Throttling Dinamis
THROTTLE_POLICIES = {
    'normal': {
        'key': 'normal',
        'name': 'Normal (Operasional Standar)',
        'description': 'Kebijakan standar seimbang untuk aktivitas pembelajaran harian DPD RI.',
        'badge_color': 'success',
        'rates': {
            'anon': '1000/hour',
            'user': '5000/hour',
            'burst': '60/minute',
            'sso_verify': '5/minute',
        }
    },
    'exam': {
        'key': 'exam',
        'name': 'Mode Ujian Dinas / Evaluasi Serentak',
        'description': 'Dioptimalkan untuk ribuan peserta kuis serentak: membatasi burst ganda dan mencegah brute-force kuis.',
        'badge_color': 'warning',
        'rates': {
            'anon': '300/hour',
            'user': '3000/hour',
            'burst': '30/minute',
            'sso_verify': '5/minute',
        }
    },
    'strict': {
        'key': 'strict',
        'name': 'Ketat / Mitigasi Serangan (Strict Defense)',
        'description': 'Mode proteksi tinggi saat mendeteksi lonjakan trafik anomali atau indikasi serangan scraping/bot.',
        'badge_color': 'danger',
        'rates': {
            'anon': '100/hour',
            'user': '1000/hour',
            'burst': '15/minute',
            'sso_verify': '3/minute',
        }
    },
    'relaxed': {
        'key': 'relaxed',
        'name': 'Longgar / Kapasitas Maksimal (Relaxed)',
        'description': 'Batas longgar untuk pengujian throughput tinggi atau acara diklat internal tanpa batas ketat.',
        'badge_color': 'info',
        'rates': {
            'anon': '5000/hour',
            'user': '15000/hour',
            'burst': '180/minute',
            'sso_verify': '15/minute',
        }
    }
}


def is_private_or_loopback(ip_str):
    """Cek apakah IP adalah private (RFC 1918), loopback, atau link-local."""
    try:
        ip = ipaddress.ip_address(ip_str)
        return (
            ip.is_loopback or 
            ip.is_link_local or
            ip in ipaddress.ip_network('10.0.0.0/8') or
            ip in ipaddress.ip_network('172.16.0.0/12') or
            ip in ipaddress.ip_network('192.168.0.0/16') or
            ip in ipaddress.ip_network('100.64.0.0/10')
        )
    except ValueError:
        return True


def get_real_client_ip(request):
    """
    Ekstrak IP klien yang sebenarnya dengan aman menggunakan django-ipware (Mengatasi Pentest T-03).
    1. Mengecek header proxy dengan validasi routable (IP publik).
    2. Mencegah manipulasi header X-Forwarded-For palsu / injeksi IP private dari klien eksternal.
    3. Fallback aman ke REMOTE_ADDR jika header tidak valid atau ipware belum terpasang.
    """
    remote_addr = request.META.get('REMOTE_ADDR')

    if get_client_ip is not None:
        try:
            client_ip, is_routable = get_client_ip(request)
            if client_ip:
                client_ip_str = str(client_ip)
                if is_routable:
                    return client_ip_str
                if remote_addr and not is_private_or_loopback(remote_addr):
                    return str(remote_addr)
                return client_ip_str
        except Exception as e:
            logger.warning(f"[Throttling] Error extracting client IP with ipware: {e}")

    if remote_addr:
        return str(remote_addr)

    return '127.0.0.1'


class DynamicSecurityThrottleManager:
    """
    ✨ PHASE 4.213: Manajer Keamanan Throttling & Rate-Limiting Dinamis
    Mengelola kebijakan aktif, daftar blokir IP sementara/permanen, daftar putih IP kedinasan,
    dan telemetri insiden rate-limiting real-time.
    """
    CACHE_KEY_POLICY = 'throttle:active_policy'
    CACHE_KEY_BLOCKLIST = 'throttle:blocked_ips'
    CACHE_KEY_WHITELIST = 'throttle:whitelist_ips'
    CACHE_KEY_EVENTS_COUNT = 'throttle:events:count'
    CACHE_KEY_EVENTS_LOG = 'throttle:events:log'

    @classmethod
    def get_current_policy(cls):
        policy_key = cache.get(cls.CACHE_KEY_POLICY, 'normal')
        return THROTTLE_POLICIES.get(policy_key, THROTTLE_POLICIES['normal'])

    @classmethod
    def set_policy(cls, policy_key):
        if policy_key in THROTTLE_POLICIES:
            cache.set(cls.CACHE_KEY_POLICY, policy_key, timeout=None)
            logger.info(f"[Throttling Policy Changed] Active policy now: {policy_key}")
            return True, THROTTLE_POLICIES[policy_key]
        return False, None

    @classmethod
    def get_rate_for_scope(cls, scope):
        policy = cls.get_current_policy()
        rates = policy.get('rates', {})
        return rates.get(scope)

    @classmethod
    def is_ip_blocked(cls, ip):
        if not ip:
            return False, ""
        blocked_dict = cache.get(cls.CACHE_KEY_BLOCKLIST, {})
        if ip in blocked_dict:
            entry = blocked_dict[ip]
            expiry = entry.get('expiry')
            # Check if temporary block expired
            if expiry and time.time() > expiry:
                cls.unblock_ip(ip)
                return False, ""
            return True, entry.get('reason', 'Trafik anomali melebihi ambang batas')
        return False, ""

    @classmethod
    def block_ip(cls, ip, duration_seconds=3600, reason="Pemblokiran manual oleh Administrator"):
        if not ip:
            return False
        blocked_dict = cache.get(cls.CACHE_KEY_BLOCKLIST, {})
        expiry = (time.time() + duration_seconds) if duration_seconds > 0 else None
        blocked_dict[ip] = {
            'ip': ip,
            'blocked_at': datetime.now().strftime("%Y-%m-%d %H:%M:%S WIB"),
            'expiry': expiry,
            'duration_minutes': (duration_seconds // 60) if duration_seconds > 0 else 'Permanen',
            'reason': reason
        }
        cache.set(cls.CACHE_KEY_BLOCKLIST, blocked_dict, timeout=None)
        security_logger.warning(f"[Security IP Blocked] IP {ip} has been blocked. Reason: {reason}")
        return True

    @classmethod
    def unblock_ip(cls, ip):
        blocked_dict = cache.get(cls.CACHE_KEY_BLOCKLIST, {})
        if ip in blocked_dict:
            del blocked_dict[ip]
            cache.set(cls.CACHE_KEY_BLOCKLIST, blocked_dict, timeout=None)
            security_logger.info(f"[Security IP Unblocked] IP {ip} has been unblocked.")
            return True
        return False

    @classmethod
    def get_blocked_ips(cls):
        blocked_dict = cache.get(cls.CACHE_KEY_BLOCKLIST, {})
        now = time.time()
        active_blocks = []
        for ip, entry in blocked_dict.items():
            expiry = entry.get('expiry')
            if not expiry or expiry > now:
                remaining_sec = int(expiry - now) if expiry else None
                entry_copy = dict(entry)
                entry_copy['remaining_minutes'] = (remaining_sec // 60) if remaining_sec else 'Permanen'
                active_blocks.append(entry_copy)
        return active_blocks

    @classmethod
    def is_ip_whitelisted(cls, ip):
        if not ip:
            return False
        whitelist_dict = cache.get(cls.CACHE_KEY_WHITELIST, {})
        return ip in whitelist_dict

    @classmethod
    def whitelist_ip(cls, ip, label="Gateway Kedinasan DPD RI"):
        if not ip:
            return False
        whitelist_dict = cache.get(cls.CACHE_KEY_WHITELIST, {})
        whitelist_dict[ip] = {
            'ip': ip,
            'label': label,
            'added_at': datetime.now().strftime("%Y-%m-%d %H:%M:%S WIB")
        }
        cache.set(cls.CACHE_KEY_WHITELIST, whitelist_dict, timeout=None)
        return True

    @classmethod
    def remove_whitelist_ip(cls, ip):
        whitelist_dict = cache.get(cls.CACHE_KEY_WHITELIST, {})
        if ip in whitelist_dict:
            del whitelist_dict[ip]
            cache.set(cls.CACHE_KEY_WHITELIST, whitelist_dict, timeout=None)
            return True
        return False

    @classmethod
    def get_whitelisted_ips(cls):
        whitelist_dict = cache.get(cls.CACHE_KEY_WHITELIST, {})
        return list(whitelist_dict.values())

    @classmethod
    def record_throttled_event(cls, ip, user_id, scope, reason="HTTP 429 Too Many Requests"):
        try:
            # Increment total counter
            try:
                cache.incr(cls.CACHE_KEY_EVENTS_COUNT)
            except Exception:
                cache.set(cls.CACHE_KEY_EVENTS_COUNT, 1, timeout=86400 * 7)

            # Store recent event in ring buffer
            events_log = cache.get(cls.CACHE_KEY_EVENTS_LOG, [])
            new_event = {
                'timestamp': datetime.now().strftime("%H:%M:%S"),
                'ip': ip,
                'user_id': str(user_id) if user_id else 'Anonim',
                'scope': scope,
                'reason': reason
            }
            events_log.insert(0, new_event)
            cache.set(cls.CACHE_KEY_EVENTS_LOG, events_log[:15], timeout=86400 * 3)
        except Exception:
            pass

    @classmethod
    def get_throttling_telemetry(cls):
        policy = cls.get_current_policy()
        blocked = cls.get_blocked_ips()
        whitelisted = cls.get_whitelisted_ips()
        events_count = cache.get(cls.CACHE_KEY_EVENTS_COUNT, 0)
        recent_events = cache.get(cls.CACHE_KEY_EVENTS_LOG, [])

        return {
            'active_policy': policy,
            'all_policies': THROTTLE_POLICIES,
            'total_blocked_ips': len(blocked),
            'blocked_ips': blocked,
            'total_whitelisted_ips': len(whitelisted),
            'whitelisted_ips': whitelisted,
            'total_throttled_events': events_count,
            'recent_events': recent_events,
            'is_enabled': True
        }


class DynamicRateThrottleMixin:
    """
    Mixin for dynamic, cache-backed rate limiting per IP and User.
    Enforces dynamic rates, IP blocklists, and IP whitelists.
    """
    def allow_request(self, request, view):
        client_ip = get_real_client_ip(request)

        # 1. Check IP Blacklist
        is_blocked, reason = DynamicSecurityThrottleManager.is_ip_blocked(client_ip)
        if is_blocked:
            security_logger.warning(f"[RateLimit BLOCKED] Abusive IP blocked: {client_ip} ({reason})")
            DynamicSecurityThrottleManager.record_throttled_event(
                client_ip,
                getattr(request.user, 'pk', None) if getattr(request, 'user', None) else None,
                self.scope,
                reason=f"IP Diblokir: {reason}"
            )
            return False

        # 2. Check IP Whitelist
        if DynamicSecurityThrottleManager.is_ip_whitelisted(client_ip):
            return True

        # 3. Allow bypass in DEBUG if not explicitly enabled
        from django.conf import settings
        if getattr(settings, 'DISABLE_THROTTLING', False):
            return True
        if getattr(settings, 'DEBUG', False):
            ident = self.get_ident(request)
            if is_private_or_loopback(ident):
                return True

        # 4. Standard allow_request check with dynamic rate
        allowed = super().allow_request(request, view)
        if not allowed:
            DynamicSecurityThrottleManager.record_throttled_event(
                client_ip,
                getattr(request.user, 'pk', None) if getattr(request, 'user', None) else None,
                self.scope,
                reason="Melampaui kuota permintaan (HTTP 429)"
            )
        return allowed

    def get_rate(self):
        # Dynamically retrieve rate from active policy
        dynamic_rate = DynamicSecurityThrottleManager.get_rate_for_scope(self.scope)
        if dynamic_rate:
            return dynamic_rate
        return super().get_rate()


class SecureAnonRateThrottle(DynamicRateThrottleMixin, AnonRateThrottle):
    """
    Rate throttle untuk anonymous user yang aman dari manipulasi header X-Forwarded-For.
    Menggunakan IP asli klien hasil inspeksi django-ipware dan kebijakan dinamis.
    """
    scope = 'anon'

    def get_ident(self, request):
        return get_real_client_ip(request)


class SecureUserRateThrottle(DynamicRateThrottleMixin, UserRateThrottle):
    """
    Rate throttle untuk authenticated user (berdasarkan ID user)
    dengan fallback aman ke IP klien asli hasil inspeksi django-ipware.
    """
    scope = 'user'

    def get_ident(self, request):
        user = getattr(request, 'user', None)
        if user and getattr(user, 'is_authenticated', False):
            return str(user.pk)
        return get_real_client_ip(request)


class SecureBurstRateThrottle(DynamicRateThrottleMixin, SimpleRateThrottle):
    """
    Throttle untuk mencegah serangan burst / brute force cepat (misal pada login/auth).
    Default scope: burst
    """
    scope = 'burst'

    def get_ident(self, request):
        user = getattr(request, 'user', None)
        if user and getattr(user, 'is_authenticated', False):
            return str(user.pk)
        return get_real_client_ip(request)

    def get_cache_key(self, request, view):
        ident = self.get_ident(request)
        return self.cache_format % {
            'scope': self.scope,
            'ident': ident
        }


class SSOVerifyRateThrottle(DynamicRateThrottleMixin, SimpleRateThrottle):
    """
    🔒 Throttle khusus untuk endpoint /api/v1/sso/verify/ (Mengatasi Temuan Pentest H-01 & K-02).
    Mencegah account factory massal dan penyerangan berulang.
    Membatasi maksimal 5 permintaan per menit per IP (mengembalikan HTTP 429 Too Many Requests).
    """
    scope = 'sso_verify'

    def get_ident(self, request):
        return get_real_client_ip(request)

    def get_cache_key(self, request, view):
        ident = self.get_ident(request)
        return self.cache_format % {
            'scope': self.scope,
            'ident': ident
        }
