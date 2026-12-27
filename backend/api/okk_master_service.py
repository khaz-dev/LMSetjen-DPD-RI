"""
OKK Master Pegawai API helper for Unit Organisasi Induk (st_unor_induk).
"""
import time
import requests
from django.conf import settings


def fetch_master_pegawai_map():
    """
    Fetch full master pegawai records from OKK Peta API and return:
    (dict mapping normalized NIP -> raw item dict, warning_message_or_None).
    """
    token = str(getattr(settings, 'PETA_API_TOKEN', '') or '').strip()
    if not token:
        return {}, "PETA_API_TOKEN is empty; OKK Master Pegawai data was not fetched."

    url = str(getattr(settings, 'PETA_MASTER_PEGAWAI_API_URL', '') or '').strip()
    if not url:
        return {}, "PETA_MASTER_PEGAWAI_API_URL is empty; OKK Master Pegawai data was not fetched."

    header_name = str(getattr(settings, 'PETA_API_TOKEN_HEADER', 'x-api-token') or 'x-api-token').strip()
    timeout = int(getattr(settings, 'PETA_API_TIMEOUT', 30) or 30)
    verify_ssl = bool(getattr(settings, 'PETA_API_VERIFY_SSL', True))
    headers = {header_name: token, 'Accept': 'application/json'}

    payload = None
    last_error = None
    for attempt in range(1, 4):
        try:
            resp = requests.get(url, headers=headers, timeout=timeout, verify=verify_ssl)
            if resp.status_code == 200:
                payload = resp.json()
                break
            last_error = f"HTTP {resp.status_code} from {url}"
            if resp.status_code not in (502, 503, 504):
                break
        except Exception as exc:
            last_error = f"{type(exc).__name__} from {url}: {exc}"
        if attempt < 3:
            time.sleep(1.5 * attempt)

    if payload is None:
        return {}, f"OKK Master Pegawai API unreachable ({last_error or 'unknown error'})."

    if isinstance(payload, list):
        items = payload
    elif isinstance(payload, dict):
        items = None
        for key in ('data', 'results', 'rows', 'items'):
            if isinstance(payload.get(key), list):
                items = payload[key]
                break
        if items is None:
            items = []
    else:
        items = []

    by_nip = {}
    for item in items:
        if not isinstance(item, dict):
            continue
        nip_val = item.get('nip') or item.get('nip_pegawai') or item.get('no_induk_pegawai')
        if not nip_val:
            continue
        nip_key = str(nip_val).strip()
        if nip_key:
            by_nip[nip_key] = item

    if not by_nip:
        return by_nip, "OKK Master Pegawai API returned 0 valid NIP records."

    return by_nip, None


def fetch_master_pegawai_unor_induk_map():
    """
    Fetch master pegawai records from OKK Peta API and return:
    (dict mapping normalized NIP -> st_unor_induk string, warning_message_or_None).
    """
    by_nip, warning = fetch_master_pegawai_map()
    if not by_nip:
        return {}, warning

    unor_induk_by_nip = {}
    for nip_key, item in by_nip.items():
        st_unor_induk = item.get('st_unor_induk')
        if st_unor_induk is not None:
            cleaned = str(st_unor_induk).strip()
            if cleaned:
                unor_induk_by_nip[nip_key] = cleaned[:255]

    if not unor_induk_by_nip:
        return unor_induk_by_nip, "OKK Master Pegawai API returned 0 valid st_unor_induk mappings."

    return unor_induk_by_nip, None


def backfill_internal_unor_induk(dry_run=False):
    """
    Update Profile.unor_induk_nama for all existing Internal DPD RI users
    matching by NIP against OKK Master Pegawai st_unor_induk.
    """
    from userauths.models import User, Profile

    unor_map, warning = fetch_master_pegawai_unor_induk_map()
    if warning and not unor_map:
        return {
            'total_api_records': 0,
            'total_internal_users': 0,
            'matched': 0,
            'updated': 0,
            'unchanged': 0,
            'unmatched': 0,
            'warning': warning,
        }

    internal_users = (
        User.objects.filter(
            is_internal=True,
            nip__isnull=False,
        )
        .exclude(nip='')
        .select_related('profile')
    )

    stats = {
        'total_api_records': len(unor_map),
        'total_internal_users': internal_users.count(),
        'matched': 0,
        'updated': 0,
        'unchanged': 0,
        'unmatched': 0,
        'warning': warning,
    }

    for user in internal_users:
        nip_key = str(user.nip).strip()
        new_unor_induk = unor_map.get(nip_key)
        if not new_unor_induk:
            stats['unmatched'] += 1
            continue

        stats['matched'] += 1
        profile, created = Profile.objects.get_or_create(
            user=user,
            defaults={'user_type': user.user_type or 'INTERNAL'},
        )
        current_val = (profile.unor_induk_nama or '').strip()
        if current_val == new_unor_induk:
            stats['unchanged'] += 1
            continue

        if not dry_run:
            profile.unor_induk_nama = new_unor_induk
            profile.save(update_fields=['unor_induk_nama'])
        stats['updated'] += 1

    return stats
