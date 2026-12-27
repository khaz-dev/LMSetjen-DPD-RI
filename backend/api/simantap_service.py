"""
SIMANTAP Competency & Gap Analysis Service (Setjen DPD RI).

Fetches employee competency scores (/api/pegawai) and indicator definitions
(/api/indikators) from SIMANTAP, maps PermenpanRB No. 38/2017 minimal
competency standards by Jenjang Jabatan, and computes competency gaps for:
- Penilaian Kompetensi Manajerial dan Sosial Kultural (9 aspects)
- Penilaian Potensi Talenta (8 aspects, minimal standard = 2.5 / max 5)
"""

import logging
import os
import re
import requests
import urllib3
from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)

CACHE_KEY_INDIKATORS = "simantap:indikators:v1"
CACHE_KEY_PEGAWAI_MAP = "simantap:pegawai_by_nip:v1"
CACHE_TTL_SECONDS = 600  # 10 minutes

GROUP_MANAJERIAL_SOSKUL = "Penilaian Kompetensi Manajerial dan Sosial Kultural"
GROUP_POTENSI_TALENTA = "Penilaian Potensi Talenta"

# Mapping normalized sub-indicator names -> PermenpanRB 38/2017 aspect code
ASPECT_NAME_TO_CODE = {
    "integritas": "INT",
    "kerja sama": "KS",
    "kerjasama": "KS",
    "komunikasi": "KOM",
    "orientasi pada hasil": "OPH",
    "pelayanan publik": "PP",
    "pengembangan diri dan orang lain": "PDOL",
    "mengelola perubahan": "MP",
    "pengambilan keputusan": "PK",
    "perekat bangsa": "PB",
}

# PermenpanRB No. 38/2017 Minimal Competency Standards by Jenjang Jabatan tier
JENJANG_STANDARDS = {
    "JPT_UTAMA_MADYA": {
        "label": "JPT Utama / JPT Madya",
        "standards": {"INT": 5, "KS": 5, "KOM": 5, "OPH": 5, "PP": 5, "PDOL": 5, "MP": 5, "PK": 5, "PB": 5},
    },
    "JF_AHLI_UTAMA": {
        "label": "JF Ahli Utama",
        "standards": {"INT": 5, "KS": 4, "KOM": 4, "OPH": 4, "PP": 4, "PDOL": 4, "MP": 4, "PK": 4, "PB": 5},
    },
    "JPT_PRATAMA_JF_MADYA": {
        "label": "JPT Pratama / JF Ahli Madya",
        "standards": {"INT": 4, "KS": 4, "KOM": 4, "OPH": 4, "PP": 4, "PDOL": 4, "MP": 4, "PK": 4, "PB": 4},
    },
    "ADMIN_JF_MUDA_PENYELIA": {
        "label": "Administrator / JF Ahli Muda / JF Penyelia",
        "standards": {"INT": 3, "KS": 3, "KOM": 3, "OPH": 3, "PP": 3, "PDOL": 3, "MP": 3, "PK": 3, "PB": 3},
    },
    "PENGAWAS_JF_PERTAMA_MAHIR": {
        "label": "Pengawas / JF Ahli Pertama / JF Mahir",
        "standards": {"INT": 2, "KS": 2, "KOM": 2, "OPH": 2, "PP": 2, "PDOL": 2, "MP": 2, "PK": 2, "PB": 2},
    },
    "JF_TERAMPIL": {
        "label": "JF Terampil",
        "standards": {"INT": 2, "KS": 2, "KOM": 1, "OPH": 1, "PP": 1, "PDOL": 1, "MP": 1, "PK": 1, "PB": 2},
    },
    "PELAKSANA_JF_PEMULA": {
        "label": "Pelaksana / JF Pemula",
        "standards": {"INT": 1, "KS": 1, "KOM": 1, "OPH": 1, "PP": 1, "PDOL": 1, "MP": 1, "PK": 1, "PB": 1},
    },
}

DEFAULT_TALENTA_MAX = 5.0
DEFAULT_NO_STANDARD_MIN = 2.5

SKP_SUBINDICATOR_ID = "f489cc00-8463-4a84-af00-2c81f799f2ca"

SKP_PREDIKAT_MAP = {
    100: "Sangat Baik",
    80: "Baik",
    60: "Butuh Perbaikan",
    40: "Kurang",
    20: "Sangat Kurang",
    0: "Belum Dinilai",
}

TALENT_NINE_BOX_MAP = {
    ("Tinggi", "Tinggi"): (9, "Kotak 9 — Kinerja Tinggi & Potensial Tinggi (Talent Pool / Rencana Suksesi)"),
    ("Tinggi", "Sedang"): (8, "Kotak 8 — Kinerja Sedang & Potensial Tinggi"),
    ("Sedang", "Tinggi"): (7, "Kotak 7 — Kinerja Tinggi & Potensial Sedang (Kinerja Optimal)"),
    ("Tinggi", "Rendah"): (6, "Kotak 6 — Kinerja Rendah & Potensial Tinggi"),
    ("Sedang", "Sedang"): (5, "Kotak 5 — Kinerja Sedang & Potensial Sedang"),
    ("Rendah", "Tinggi"): (4, "Kotak 4 — Kinerja Tinggi & Potensial Rendah"),
    ("Sedang", "Rendah"): (3, "Kotak 3 — Kinerja Rendah & Potensial Sedang"),
    ("Rendah", "Sedang"): (2, "Kotak 2 — Kinerja Sedang & Potensial Rendah"),
    ("Rendah", "Rendah"): (1, "Kotak 1 — Kinerja Rendah & Potensial Rendah"),
}


def resolve_jenjang_tier(jenjang_text):
    """Map free-text Jenjang Jabatan / Jenis Jabatan to a PermenpanRB 38/2017 tier key."""
    if not jenjang_text or not isinstance(jenjang_text, str):
        return None
    normalized = re.sub(r"\s+", " ", jenjang_text.strip().lower())
    if not normalized:
        return None

    # Order matters: check more specific phrases before broader ones
    if any(k in normalized for k in ("jpt utama", "jpt madya", "jabatan pimpinan tinggi utama", "jabatan pimpinan tinggi madya")):
        return "JPT_UTAMA_MADYA"
    if "ahli utama" in normalized or normalized == "utama":
        return "JF_AHLI_UTAMA"
    if any(k in normalized for k in ("jpt pratama", "jabatan pimpinan tinggi pratama", "ahli madya")) or normalized == "madya":
        return "JPT_PRATAMA_JF_MADYA"
    if any(k in normalized for k in ("administrator", "ahli muda", "penyelia")) or normalized == "muda":
        return "ADMIN_JF_MUDA_PENYELIA"
    if any(k in normalized for k in ("pengawas", "ahli pertama", "mahir")) or normalized == "pertama":
        return "PENGAWAS_JF_PERTAMA_MAHIR"
    if "terampil" in normalized:
        return "JF_TERAMPIL"
    if any(k in normalized for k in ("pelaksana", "pemula", "fungsional umum")):
        return "PELAKSANA_JF_PEMULA"
    return None


def _get_simantap_headers():
    token = getattr(settings, "SIMANTAP_API_TOKEN", "") or ""
    origin = getattr(settings, "SIMANTAP_API_ORIGIN", "https://simantap-be.dpd.go.id")
    return {
        "X-API-TOKEN": token,
        "origin": origin,
        "Accept": "application/json",
    }


def _resolve_ssl_verify():
    verify_ssl = getattr(settings, "SIMANTAP_API_VERIFY_SSL", True)
    ca_bundle = str(
        getattr(settings, "SIMANTAP_API_CA_BUNDLE", "")
        or getattr(settings, "EXTERNAL_API_CA_BUNDLE", "")
        or ""
    ).strip()
    if not verify_ssl:
        urllib3.disable_warnings(urllib3.exceptions.InsecureRequestWarning)
        return False
    if ca_bundle and os.path.exists(ca_bundle):
        return ca_bundle
    return True


def _fetch_simantap_json(path, params=None):
    base_url = (getattr(settings, "SIMANTAP_API_BASE_URL", "https://simantap-be.dpd.go.id/api") or "").rstrip("/")
    timeout = getattr(settings, "SIMANTAP_API_TIMEOUT", 60)
    verify_ssl = _resolve_ssl_verify()
    token = getattr(settings, "SIMANTAP_API_TOKEN", "")
    if not token:
        raise RuntimeError("SIMANTAP_API_TOKEN is not configured")

    url = f"{base_url}/{path.lstrip('/')}"
    resp = requests.get(
        url,
        headers=_get_simantap_headers(),
        params=params,
        timeout=timeout,
        verify=verify_ssl,
    )
    resp.raise_for_status()
    payload = resp.json()
    if isinstance(payload, dict) and "data" in payload:
        return payload["data"]
    return payload


def get_simantap_indikators(force_refresh=False):
    """Return cached active sub-indicators grouped for Manajerial/Soskul and Potensi Talenta."""
    if not force_refresh:
        cached = cache.get(CACHE_KEY_INDIKATORS)
        if cached is not None:
            return cached

    raw_groups = _fetch_simantap_json("indikators") or []
    grouped = {
        GROUP_MANAJERIAL_SOSKUL: [],
        GROUP_POTENSI_TALENTA: [],
    }
    for grp in raw_groups:
        grp_name = (grp.get("indikator") or "").strip()
        if grp_name not in grouped:
            continue
        for sub in grp.get("sub_indikators") or []:
            if not sub.get("isactive", True):
                continue
            name = (sub.get("subindikator") or "").strip()
            code = ASPECT_NAME_TO_CODE.get(name.lower())
            grouped[grp_name].append({
                "id": sub.get("id"),
                "nama": name,
                "kode": code,
                "bobot": float(sub.get("bobot") or 0),
            })

    cache.set(CACHE_KEY_INDIKATORS, grouped, CACHE_TTL_SECONDS)
    return grouped


def get_simantap_pegawai_by_nip(nip, force_refresh=False):
    """Look up a SIMANTAP pegawai record by normalized NIP using a cached NIP map."""
    if not nip:
        return None
    clean_nip = re.sub(r"\s+", "", str(nip))
    if not clean_nip:
        return None

    pegawai_map = None if force_refresh else cache.get(CACHE_KEY_PEGAWAI_MAP)
    if pegawai_map is None:
        raw_list = _fetch_simantap_json(
            "pegawai",
            params={"with_penilaian": "true", "with_pagination": "false"},
        ) or []
        pegawai_map = {}
        for row in raw_list:
            row_nip = re.sub(r"\s+", "", str(row.get("nip") or ""))
            if row_nip:
                pegawai_map[row_nip] = row
        cache.set(CACHE_KEY_PEGAWAI_MAP, pegawai_map, CACHE_TTL_SECONDS)

    return pegawai_map.get(clean_nip)


def _compute_aspect_item(sub, penilaian_map, standar_minimal, max_nilai=DEFAULT_TALENTA_MAX):
    sub_id = sub["id"]
    raw_entry = penilaian_map.get(sub_id) if isinstance(penilaian_map, dict) else None

    nilai = None
    if isinstance(raw_entry, dict) and raw_entry.get("nilai") is not None:
        try:
            nilai = round(float(raw_entry["nilai"]), 2)
        except (TypeError, ValueError):
            nilai = None

    if nilai is None:
        gap = None
        status = "belum_dinilai"
    else:
        gap = round(nilai - standar_minimal, 2)
        status = "memenuhi" if gap >= 0 else "kurang"

    return {
        "id": sub_id,
        "kode": sub.get("kode"),
        "nama": sub["nama"],
        "nilai": nilai,
        "standar_minimal": standar_minimal,
        "max_nilai": max_nilai,
        "gap": gap,
        "status": status,
    }


def _classify_axis_level(score):
    if score is None:
        return None
    if score >= 80:
        return "Tinggi"
    if score >= 60:
        return "Sedang"
    return "Rendah"


def _resolve_skp_info(penilaian_map):
    raw_entry = penilaian_map.get(SKP_SUBINDICATOR_ID) if isinstance(penilaian_map, dict) else None
    nilai = None
    hasil = None
    if isinstance(raw_entry, dict):
        try:
            if raw_entry.get("nilai") is not None:
                nilai = round(float(raw_entry.get("nilai")), 2)
        except (TypeError, ValueError):
            nilai = None
        try:
            if raw_entry.get("hasil") is not None:
                hasil = round(float(raw_entry.get("hasil")), 2)
        except (TypeError, ValueError):
            hasil = None

    if nilai is None:
        predikat = "Belum Dinilai"
    else:
        predikat = SKP_PREDIKAT_MAP.get(int(round(nilai)))
        if not predikat:
            if nilai >= 90:
                predikat = "Sangat Baik"
            elif nilai >= 70:
                predikat = "Baik"
            elif nilai >= 50:
                predikat = "Butuh Perbaikan"
            elif nilai >= 30:
                predikat = "Kurang"
            elif nilai > 0:
                predikat = "Sangat Kurang"
            else:
                predikat = "Belum Dinilai"

    return {
        "nilai": nilai,
        "hasil": hasil,
        "predikat": predikat,
    }


def _build_talent_performance_summary(pegawai, assessed_count, total_count):
    if not pegawai:
        return {
            "is_mapped": False,
            "status_pemetaan": "Belum Terhubung / Belum Dinilai di SIMANTAP",
            "nilai_kinerja": None,
            "nilai_potensial": None,
            "skp": {"nilai": None, "hasil": None, "predikat": "Belum Dinilai"},
            "kotak_talenta": None,
            "kotak_label": "Belum dilakukan pemetaan kotak talenta",
            "potensial_level": None,
            "kinerja_level": None,
        }

    penilaian_map = pegawai.get("penilaian") or {}
    skp = _resolve_skp_info(penilaian_map)

    try:
        nilai_kinerja = round(float(pegawai.get("nilai_kinerja")), 2) if pegawai.get("nilai_kinerja") is not None else None
    except (TypeError, ValueError):
        nilai_kinerja = None

    try:
        nilai_potensial = round(float(pegawai.get("nilai_potensial")), 2) if pegawai.get("nilai_potensial") is not None else None
    except (TypeError, ValueError):
        nilai_potensial = None

    is_mapped = bool(assessed_count > 0 or (nilai_potensial is not None and nilai_potensial > 0))
    status_pemetaan = (
        f"Sudah Pemetaan ({assessed_count}/{total_count} aspek kompetensi dinilai)"
        if is_mapped
        else "Belum Dilakukan Pemetaan Kompetensi"
    )

    pot_level = _classify_axis_level(nilai_potensial) if is_mapped else None
    kin_level = _classify_axis_level(nilai_kinerja) if (nilai_kinerja is not None and nilai_kinerja > 0) else None

    if is_mapped and pot_level and kin_level:
        kotak_num, kotak_label = TALENT_NINE_BOX_MAP[(pot_level, kin_level)]
    else:
        kotak_num = None
        kotak_label = "Belum dilakukan pemetaan kotak talenta"

    return {
        "is_mapped": is_mapped,
        "status_pemetaan": status_pemetaan,
        "nilai_kinerja": nilai_kinerja,
        "nilai_potensial": nilai_potensial,
        "skp": skp,
        "kotak_talenta": kotak_num,
        "kotak_label": kotak_label,
        "potensial_level": pot_level,
        "kinerja_level": kin_level,
    }


def get_jenjang_options():
    """Return ordered list of PermenpanRB 38/2017 Jenjang Jabatan tiers."""
    return [
        {"key": key, "label": info["label"]}
        for key, info in JENJANG_STANDARDS.items()
    ]


def build_competency_gap_report(
    nip,
    asn_jenjang_jabatan=None,
    target_jenjang=None,
    force_refresh=False,
):
    """
    Build competency gap report for an internal Setjen DPD RI employee.

    If `target_jenjang` is provided (either a tier key like `JPT_PRATAMA_JF_MADYA`
    or a label/text like `JF Ahli Madya`), standards and gaps are computed against
    that target tier so employees can simulate career progression gaps.
    """
    indikators = get_simantap_indikators(force_refresh=force_refresh)
    pegawai = get_simantap_pegawai_by_nip(nip, force_refresh=force_refresh)

    simantap_jenis_jabatan = pegawai.get("jenis_jabatan") if pegawai else None
    current_jenjang = asn_jenjang_jabatan or simantap_jenis_jabatan or None

    target_tier_key = None
    if target_jenjang and isinstance(target_jenjang, str):
        cleaned_target = target_jenjang.strip()
        if cleaned_target in JENJANG_STANDARDS:
            target_tier_key = cleaned_target
        else:
            target_tier_key = resolve_jenjang_tier(cleaned_target)

    current_tier_key = resolve_jenjang_tier(asn_jenjang_jabatan) or resolve_jenjang_tier(simantap_jenis_jabatan)
    active_tier_key = target_tier_key or current_tier_key
    tier_info = JENJANG_STANDARDS.get(active_tier_key) if active_tier_key else None

    penilaian_map = (pegawai or {}).get("penilaian") or {}

    manajerial_items = []
    for sub in indikators.get(GROUP_MANAJERIAL_SOSKUL, []):
        kode = sub.get("kode")
        if tier_info and kode in tier_info["standards"]:
            standar = float(tier_info["standards"][kode])
        else:
            standar = DEFAULT_NO_STANDARD_MIN
        manajerial_items.append(_compute_aspect_item(sub, penilaian_map, standar))

    talenta_items = []
    for sub in indikators.get(GROUP_POTENSI_TALENTA, []):
        talenta_items.append(_compute_aspect_item(sub, penilaian_map, DEFAULT_NO_STANDARD_MIN))

    all_items = manajerial_items + talenta_items
    assessed = [i for i in all_items if i["status"] != "belum_dinilai"]
    memenuhi = [i for i in assessed if i["status"] == "memenuhi"]
    kurang = [i for i in assessed if i["status"] == "kurang"]

    return {
        "found_in_simantap": pegawai is not None,
        "nip": nip,
        "jenjang_jabatan": current_jenjang,
        "current_tier_key": current_tier_key,
        "selected_tier_key": active_tier_key,
        "is_target_simulation": bool(target_tier_key and target_tier_key != current_tier_key),
        "simantap_jenis_jabatan": simantap_jenis_jabatan,
        "standar_jenjang_label": tier_info["label"] if tier_info else "Standar Tengah (Tanpa Jenjang Terpetakan)",
        "has_jenjang_standard": tier_info is not None,
        "jenjang_options": get_jenjang_options(),
        "summary": {
            "total_aspek": len(all_items),
            "dinilai": len(assessed),
            "memenuhi": len(memenuhi),
            "kurang": len(kurang),
        },
        "manajerial_soskul": manajerial_items,
        "potensi_talenta": talenta_items,
        "kinerja_talenta": _build_talent_performance_summary(pegawai, len(assessed), len(all_items)),
    }
