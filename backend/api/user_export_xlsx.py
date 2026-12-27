"""
XLSX Export builder for Admin User Management.
Combines LMS User/Profile data with OKK Master Pegawai and SIMANTAP using NIP as join key.
"""
from io import BytesIO
from django.utils import timezone
import openpyxl
from openpyxl.styles import Font, PatternFill, Alignment, Border, Side

from api.okk_master_service import fetch_master_pegawai_map


# Ordered column definitions with representative Indonesian headers
EXPORT_COLUMNS = [
    # 1. Identitas & Biodata
    ("nip", "Identitas & Biodata", "NIP", "lms"),
    ("nama_gelar", "Identitas & Biodata", "Nama Lengkap (Dengan Gelar)", "master"),
    ("nama_tanpa_gelar", "Identitas & Biodata", "Nama Lengkap (Tanpa Gelar / Kapital)", "master"),
    ("nik", "Identitas & Biodata", "NIK", "master"),
    ("jenis_kelamin", "Identitas & Biodata", "Jenis Kelamin", "master"),
    ("agama", "Identitas & Biodata", "Agama", "master"),
    ("tgl_lahir", "Identitas & Biodata", "Tanggal Lahir", "master"),
    ("alamat", "Identitas & Biodata", "Alamat", "master"),
    ("pendidikan_terakhir", "Identitas & Biodata", "Pendidikan Terakhir", "master"),

    # 2. Kontak & Akun LMS
    ("username", "Kontak & Akun LMS", "Username LMS", "lms"),
    ("email_pribadi", "Kontak & Akun LMS", "Email Pribadi", "lms"),
    ("email_resmi", "Kontak & Akun LMS", "Email Resmi / Instansi", "master"),
    ("no_hp", "Kontak & Akun LMS", "No. HP / WhatsApp", "lms"),
    ("user_type", "Kontak & Akun LMS", "Tipe Peserta", "lms"),
    ("peran_lms", "Kontak & Akun LMS", "Peran di LMS", "lms"),
    ("status_akun", "Kontak & Akun LMS", "Status Akun LMS", "lms"),
    ("date_joined", "Kontak & Akun LMS", "Tanggal Bergabung LMS", "lms"),
    ("last_login", "Kontak & Akun LMS", "Login Terakhir", "lms"),
    ("enrollment_count", "Kontak & Akun LMS", "Jumlah Kursus Diikuti", "lms"),
    ("course_count", "Kontak & Akun LMS", "Jumlah Kursus Dikelola", "lms"),

    # 3. Kepegawaian & Riwayat
    ("pangkat_golongan", "Kepegawaian & Riwayat", "Pangkat / Golongan Ruang", "lms"),
    ("status_pegawai", "Kepegawaian & Riwayat", "Status Pegawai", "master"),
    ("kedudukan_pns", "Kepegawaian & Riwayat", "Kedudukan PNS", "master"),
    ("tmt_gol_akhir", "Kepegawaian & Riwayat", "TMT Golongan Akhir", "master"),
    ("tmt_cpns", "Kepegawaian & Riwayat", "TMT CPNS", "master"),
    ("tmt_pns", "Kepegawaian & Riwayat", "TMT PNS", "master"),
    ("masa_kerja", "Kepegawaian & Riwayat", "Masa Kerja", "master"),
    ("bup_pensiun", "Kepegawaian & Riwayat", "BUP Pensiun", "master"),
    ("tmt_pensiun", "Kepegawaian & Riwayat", "TMT Pensiun", "master"),

    # 4. Jabatan & Unit Organisasi
    ("jabatan", "Jabatan & Unit Organisasi", "Jabatan Saat Ini", "lms"),
    ("jenis_jabatan", "Jabatan & Unit Organisasi", "Jenis Jabatan", "lms"),
    ("jenjang_jabatan", "Jabatan & Unit Organisasi", "Jenjang Jabatan ASN", "lms"),
    ("kelas_jabatan", "Jabatan & Unit Organisasi", "Kelas Jabatan", "lms"),
    ("eselon", "Jabatan & Unit Organisasi", "Eselon", "master"),
    ("tmt_jabatan", "Jabatan & Unit Organisasi", "TMT Jabatan", "master"),
    ("unor_nama", "Jabatan & Unit Organisasi", "Unit Organisasi (Penempatan Aktual)", "lms"),
    ("st_unor_hierarki", "Jabatan & Unit Organisasi", "Hierarki Unit Organisasi Lengkap", "master"),
    ("unor_induk_nama", "Jabatan & Unit Organisasi", "Unit Organisasi Induk", "lms"),

    # 5. Atasan Langsung
    ("atasan_nip", "Atasan Langsung", "NIP Atasan Langsung", "lms"),
    ("atasan_nama", "Atasan Langsung", "Nama Atasan Langsung", "lms"),
    ("atasan_jabatan", "Atasan Langsung", "Jabatan Atasan Langsung", "lms"),
    ("atasan_unit", "Atasan Langsung", "Unit Kerja Atasan Langsung", "lms"),

    # 6. Data Tambahan (Non-Internal / SIMANTAP)
    ("lokasi_kerja_simantap", "Data Tambahan (Non-Internal / SIMANTAP)", "Lokasi Kerja (SIMANTAP)", "simantap"),
    ("instansi_asal", "Data Tambahan (Non-Internal / SIMANTAP)", "Instansi Asal", "lms"),
    ("provinsi", "Data Tambahan (Non-Internal / SIMANTAP)", "Provinsi", "lms"),
    ("kota_kabupaten", "Data Tambahan (Non-Internal / SIMANTAP)", "Kabupaten / Kota", "lms"),
]

EXPORT_COLUMN_MAP = {key: (group, label, source) for key, group, label, source in EXPORT_COLUMNS}


def _fetch_simantap_lokasi_by_nip():
    """Best-effort lookup for SIMANTAP lokasi_kerja keyed by NIP."""
    try:
        from api.simantap_service import _fetch_simantap_json
        raw = _fetch_simantap_json("pegawai")
        items = raw.get("data", raw) if isinstance(raw, dict) else raw
        if not isinstance(items, list):
            return {}
        result = {}
        for item in items:
            if not isinstance(item, dict):
                continue
            nip_val = str(item.get("nip") or "").strip()
            lok = str(item.get("lokasi_kerja") or "").strip()
            if nip_val and lok:
                result[nip_val] = lok
        return result
    except Exception:
        return {}


def _format_dt(dt_val):
    if not dt_val:
        return "-"
    try:
        local_dt = timezone.localtime(dt_val) if timezone.is_aware(dt_val) else dt_val
        return local_dt.strftime("%Y-%m-%d %H:%M")
    except Exception:
        return str(dt_val)


def _format_user_type(user):
    ut = (getattr(user, "user_type", None) or ("INTERNAL" if getattr(user, "is_internal", False) else "UMUM")).upper()
    if ut == "INTERNAL":
        return "Internal DPD RI"
    if ut == "ASN":
        return "ASN"
    return "Umum"


def _format_roles(user):
    roles = []
    if getattr(user, "is_student", False):
        roles.append("Peserta")
    if getattr(user, "is_instructor", False):
        roles.append("Instruktur")
    if getattr(user, "is_admin", False):
        roles.append("Super Admin" if getattr(getattr(user, "admin", None), "is_super_admin", False) else "Admin")
    return ", ".join(roles) if roles else (getattr(user, "role", None) or "-")


def _extract_cell_value(col_key, user, prof, master_item, simantap_lokasi):
    m = master_item or {}

    if col_key == "nip":
        return (getattr(user, "nip", None) or "").strip() or "-"
    if col_key == "nama_gelar":
        return (getattr(user, "full_name", None) or m.get("nama_gelar") or "").strip() or "-"
    if col_key == "nama_tanpa_gelar":
        return (m.get("nama") or "").strip() or "-"
    if col_key == "nik":
        return (m.get("nik") or "").strip() or "-"
    if col_key == "jenis_kelamin":
        return ((getattr(prof, "jenis_kelamin", None) if prof else None) or m.get("jenis_kelamin") or "").strip() or "-"
    if col_key == "agama":
        return (m.get("agama") or "").strip() or "-"
    if col_key == "tgl_lahir":
        return (m.get("tgl_lahir") or "").strip() or "-"
    if col_key == "alamat":
        return (m.get("alamat") or "").strip() or "-"
    if col_key == "pendidikan_terakhir":
        return (m.get("pendidikan_terakhir") or "").strip() or "-"

    if col_key == "username":
        return (getattr(user, "username", None) or "").strip() or "-"
    if col_key == "email_pribadi":
        return (getattr(user, "email", None) or m.get("email") or "").strip() or "-"
    if col_key == "email_resmi":
        return (m.get("email_gov") or m.get("email_resmi") or "").strip() or "-"
    if col_key == "no_hp":
        return ((getattr(prof, "phone", None) if prof else None) or m.get("no_hp") or "").strip() or "-"
    if col_key == "user_type":
        return _format_user_type(user)
    if col_key == "peran_lms":
        return _format_roles(user)
    if col_key == "status_akun":
        return "Aktif" if getattr(user, "is_active", False) else "Nonaktif"
    if col_key == "date_joined":
        return _format_dt(getattr(user, "date_joined", None))
    if col_key == "last_login":
        return _format_dt(getattr(user, "last_login", None))
    if col_key == "enrollment_count":
        return int(getattr(user, "_enrollment_count", 0) or 0)
    if col_key == "course_count":
        return int(getattr(user, "_course_count", 0) or 0)

    if col_key == "pangkat_golongan":
        return (
            (getattr(prof, "pangkat_golongan", None) if prof else None)
            or m.get("pangkat_golongan")
            or getattr(user, "golongan", None)
            or ""
        ).strip() or "-"
    if col_key == "status_pegawai":
        return (m.get("status_pegawai") or "").strip() or "-"
    if col_key == "kedudukan_pns":
        return (m.get("kedudukan_pns_nama") or "").strip() or "-"
    if col_key == "tmt_gol_akhir":
        return (m.get("tmt_gol_akhir") or "").strip() or "-"
    if col_key == "tmt_cpns":
        return (m.get("tmt_cpns") or "").strip() or "-"
    if col_key == "tmt_pns":
        return (m.get("tmt_pns") or "").strip() or "-"
    if col_key == "masa_kerja":
        thn = m.get("masa_kerja_tahun")
        bln = m.get("masa_kerja_bulan")
        if thn is not None or bln is not None:
            return f"{thn or 0} thn {bln or 0} bln"
        return "-"
    if col_key == "bup_pensiun":
        val = m.get("bup_pensiun")
        return str(val).strip() if val not in (None, "") else "-"
    if col_key == "tmt_pensiun":
        return (m.get("tmt_pensiun") or "").strip() or "-"

    if col_key == "jabatan":
        pos_name = getattr(getattr(prof, "position", None), "name", None) if prof else None
        if pos_name:
            return str(pos_name).strip()
        raw_jab = (m.get("st_jabatan") or m.get("jabatan_nama") or "").strip()
        return raw_jab.title() if raw_jab else "-"
    if col_key == "jenis_jabatan":
        return (getattr(user, "jenis_jabatan", None) or m.get("jenis_jabatan") or "").strip() or "-"
    if col_key == "jenjang_jabatan":
        return ((getattr(prof, "asn_jenjang_jabatan", None) if prof else None) or "").strip() or "-"
    if col_key == "kelas_jabatan":
        val = getattr(user, "kelas_jabatan", None) or m.get("kelas_jabatan")
        return str(val).strip() if val not in (None, "") else "-"
    if col_key == "eselon":
        return (m.get("eselon") or "").strip() or "-"
    if col_key == "tmt_jabatan":
        return (m.get("tmt_jabatan") or "").strip() or "-"
    if col_key == "unor_nama":
        org_name = getattr(getattr(prof, "organization_unit", None), "name", None) if prof else None
        return (
            (getattr(prof, "unor_nama", None) if prof else None)
            or org_name
            or m.get("st_unor_nama")
            or ""
        ).strip() or "-"
    if col_key == "st_unor_hierarki":
        return (m.get("st_unor") or "").strip() or "-"
    if col_key == "unor_induk_nama":
        return (
            (getattr(prof, "unor_induk_nama", None) if prof else None)
            or m.get("st_unor_induk")
            or ""
        ).strip() or "-"

    if col_key == "atasan_nip":
        return ((getattr(prof, "atasan_nip", None) if prof else None) or m.get("atasan_langsung_nip") or "").strip() or "-"
    if col_key == "atasan_nama":
        return ((getattr(prof, "atasan_nama", None) if prof else None) or m.get("atasan_langsung_nama") or "").strip() or "-"
    if col_key == "atasan_jabatan":
        return ((getattr(prof, "atasan_jabatan", None) if prof else None) or "").strip() or "-"
    if col_key == "atasan_unit":
        return ((getattr(prof, "atasan_unit", None) if prof else None) or "").strip() or "-"

    if col_key == "lokasi_kerja_simantap":
        return simantap_lokasi or "-"
    if col_key == "instansi_asal":
        return (getattr(user, "instansi_asal", None) or "").strip() or "-"
    if col_key == "provinsi":
        return (getattr(user, "provinsi", None) or "").strip() or "-"
    if col_key == "kota_kabupaten":
        return (getattr(user, "kota_kabupaten", None) or "").strip() or "-"

    return "-"


def build_users_xlsx_bytes(users_queryset, selected_columns):
    """
    Build an XLSX file in memory for the given queryset and selected column keys.
    Returns bytes of the generated .xlsx workbook.
    """
    valid_cols = [c for c in selected_columns if c in EXPORT_COLUMN_MAP]
    if not valid_cols:
        valid_cols = ["nip", "nama_gelar", "email_pribadi"]

    need_master = any(EXPORT_COLUMN_MAP[c][2] == "master" for c in valid_cols)
    need_simantap = any(EXPORT_COLUMN_MAP[c][2] == "simantap" for c in valid_cols)

    master_map = {}
    if need_master:
        master_map, _ = fetch_master_pegawai_map()

    simantap_map = {}
    if need_simantap:
        simantap_map = _fetch_simantap_lokasi_by_nip()

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = "Data Pengguna"

    header_fill = PatternFill(start_color="0F294A", end_color="0F294A", fill_type="solid")
    header_font = Font(name="Calibri", size=11, bold=True, color="FFFFFF")
    body_font = Font(name="Calibri", size=10, color="1E293B")
    thin_border = Border(
        left=Side(style="thin", color="CBD5E1"),
        right=Side(style="thin", color="CBD5E1"),
        top=Side(style="thin", color="CBD5E1"),
        bottom=Side(style="thin", color="CBD5E1"),
    )

    headers = [EXPORT_COLUMN_MAP[c][1] for c in valid_cols]
    ws.append(headers)
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
        cell.border = thin_border
    ws.row_dimensions[1].height = 26
    ws.freeze_panes = "A2"

    col_widths = [len(h) + 4 for h in headers]

    for user in users_queryset.iterator(chunk_size=250):
        prof = getattr(user, "profile", None)
        nip_key = str(getattr(user, "nip", None) or "").strip()
        master_item = master_map.get(nip_key) if nip_key else None
        sim_lokasi = simantap_map.get(nip_key) if nip_key else None

        row_vals = [
            _extract_cell_value(col_key, user, prof, master_item, sim_lokasi)
            for col_key in valid_cols
        ]
        ws.append(row_vals)
        current_row = ws.max_row
        for idx, val in enumerate(row_vals):
            cell = ws.cell(row=current_row, column=idx + 1)
            cell.font = body_font
            cell.border = thin_border
            cell.alignment = Alignment(vertical="center")
            val_len = len(str(val)) + 3
            if val_len > col_widths[idx]:
                col_widths[idx] = min(val_len, 48)

    for idx, width in enumerate(col_widths, start=1):
        col_letter = openpyxl.utils.get_column_letter(idx)
        ws.column_dimensions[col_letter].width = max(14, min(width, 48))

    buf = BytesIO()
    wb.save(buf)
    buf.seek(0)
    return buf.getvalue()
