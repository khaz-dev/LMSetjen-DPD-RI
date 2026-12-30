import re
from django.core.management.base import BaseCommand
from django.db import transaction
from userauths.models import OrganizationUnit, Profile


SEKJEN_NAME = "Sekretariat Jenderal DPD RI"

TOP_LEVEL_UNITS = {
    "Deputi Bidang Administrasi": SEKJEN_NAME,
    "Deputi Bidang Persidangan": SEKJEN_NAME,
    "Inspektorat": SEKJEN_NAME,
}

DEPUTI_ADMIN_UNITS = {
    "Biro Organisasi, Keanggotaan, dan Kepegawaian": "Deputi Bidang Administrasi",
    "Biro Perencanaan dan Keuangan": "Deputi Bidang Administrasi",
    "Biro Umum": "Deputi Bidang Administrasi",
    "Biro Sistem Informasi dan Dokumentasi": "Deputi Bidang Administrasi",
    "Biro Protokol, Hubungan Masyarakat, dan Media": "Deputi Bidang Administrasi",
}

DEPUTI_PERSIDANGAN_UNITS = {
    "Biro Persidangan I": "Deputi Bidang Persidangan",
    "Biro Persidangan II": "Deputi Bidang Persidangan",
    "Biro Sekretariat Pimpinan": "Deputi Bidang Persidangan",
    "Pusat Perancangan dan Kajian Kebijakan Hukum": "Deputi Bidang Persidangan",
    "Pusat Kajian Daerah dan Anggaran": "Deputi Bidang Persidangan",
}

SPECIFIC_SUB_UNITS = {
    "Bagian Pengembangan Sumber Daya Manusia": "Biro Organisasi, Keanggotaan, dan Kepegawaian",
    "Subbagian Pengembangan Kapasitas Sumber Daya Manusia": "Bagian Pengembangan Sumber Daya Manusia",
    "Subbagian Tata Usaha Inspektorat": "Inspektorat",
}

KANTOR_DAERAH_PREFIX = "Kantor DPD RI di Ibu Kota Provinsi "
SUBBAGIAN_KANTOR_RE = re.compile(
    r"^Subbagian\s+.+?,\s*(Kantor DPD RI di Ibu Kota Provinsi .+)$",
    re.IGNORECASE,
)


class Command(BaseCommand):
    help = (
        "Menyinkronkan hierarki parent OrganizationUnit sesuai SOTK Setjen DPD RI "
        "secara idempoten serta melengkapi Profile.unor_induk_nama."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Tampilkan rencana perubahan tanpa menyimpan ke database.",
        )

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        units = list(OrganizationUnit.objects.select_related("parent").all())
        unit_by_lower = {u.name.strip().lower(): u for u in units if u.name}

        sekjen = unit_by_lower.get(SEKJEN_NAME.lower())
        if not sekjen:
            self.stdout.write(
                self.style.WARNING(f"Unit induk '{SEKJEN_NAME}' tidak ditemukan di DB.")
            )
            return

        static_rules = {}
        static_rules.update(TOP_LEVEL_UNITS)
        static_rules.update(DEPUTI_ADMIN_UNITS)
        static_rules.update(DEPUTI_PERSIDANGAN_UNITS)
        static_rules.update(SPECIFIC_SUB_UNITS)

        updated_units = 0
        backfilled_profiles = 0

        with transaction.atomic():
            # 1. Terapkan aturan statis & pola Kantor Daerah
            for ou in units:
                name = (ou.name or "").strip()
                if not name or ou.id == sekjen.id:
                    continue

                target_parent = None
                if name in static_rules:
                    target_parent = unit_by_lower.get(static_rules[name].lower())
                elif name.startswith(KANTOR_DAERAH_PREFIX):
                    target_parent = sekjen
                else:
                    match = SUBBAGIAN_KANTOR_RE.match(name)
                    if match:
                        kantor_name = match.group(1).strip()
                        target_parent = unit_by_lower.get(kantor_name.lower()) or sekjen

                if target_parent and target_parent.id != ou.id and ou.parent_id != target_parent.id:
                    if not dry_run:
                        ou.parent = target_parent
                        ou.save(update_fields=["parent"])
                    else:
                        ou.parent = target_parent
                    updated_units += 1
                    self.stdout.write(f"  [SOTK] {ou.name} -> {target_parent.name}")

            # 2. Fallback: unit yang masih tanpa parent ditautkan via Profile.unor_induk_nama
            unlinked = [
                ou for ou in units
                if ou.id != sekjen.id and ou.parent_id is None
            ]
            for ou in unlinked:
                induk_name = (
                    Profile.objects.filter(organization_unit=ou)
                    .exclude(unor_induk_nama__isnull=True)
                    .exclude(unor_induk_nama__exact="")
                    .values_list("unor_induk_nama", flat=True)
                    .first()
                )
                if not induk_name:
                    continue
                target_parent = unit_by_lower.get(induk_name.strip().lower())
                if target_parent and target_parent.id != ou.id:
                    if not dry_run:
                        ou.parent = target_parent
                        ou.save(update_fields=["parent"])
                    else:
                        ou.parent = target_parent
                    updated_units += 1
                    self.stdout.write(f"  [PROFILE] {ou.name} -> {target_parent.name}")

            # 3. Backfill Profile.unor_induk_nama yang kosong dari OrganizationUnit.parent
            profiles_to_backfill = Profile.objects.select_related(
                "organization_unit__parent"
            ).filter(
                organization_unit__isnull=False,
                organization_unit__parent__isnull=False,
            )
            for prof in profiles_to_backfill:
                if not (prof.unor_induk_nama or "").strip():
                    parent_name = prof.organization_unit.parent.name
                    if not dry_run:
                        prof.unor_induk_nama = parent_name
                        prof.save(update_fields=["unor_induk_nama"])
                    backfilled_profiles += 1

            if dry_run:
                transaction.set_rollback(True)

        remaining = sum(
            1 for ou in units if ou.id != sekjen.id and ou.parent_id is None
        )
        prefix = "[DRY-RUN] " if dry_run else ""
        self.stdout.write(
            self.style.SUCCESS(
                f"{prefix}Selesai: {updated_units} unit ditautkan, "
                f"{backfilled_profiles} profil di-backfill unor_induk_nama, "
                f"sisa unit tanpa parent (selain Sekjen): {remaining}/{len(units)}."
            )
        )
