from django.core.management.base import BaseCommand
from django.db import transaction
from django.db.models import Count
from corpu.models import JobCompetencyStandard
from userauths.models import Position


RUMPUN_1 = 'Rumpun 1 — Legislasi, Kebijakan, & Aspirasi Daerah (T.01)'
RUMPUN_2 = 'Rumpun 2 — Persidangan & Risalah Legislatif (T.02)'
RUMPUN_3 = 'Rumpun 3 — Perancangan & Layanan Hukum (T.03)'
RUMPUN_4 = 'Rumpun 4 — TIK, Data, Humas, & Keprotokolan (T.04)'
RUMPUN_5 = 'Rumpun 5 — SDM, Arsip, Layanan Umum, & Kesehatan (T.05)'
RUMPUN_6 = 'Rumpun 6 — Perencanaan, Anggaran, PBJ, & Pengawasan (T.06)'
RUMPUN_7 = 'Rumpun 7 — Pimpinan & Manajerial (JPT / Administrator / Kepala Kantor)'

OFFICIAL_RUMPUNS = {
    RUMPUN_1,
    RUMPUN_2,
    RUMPUN_3,
    RUMPUN_4,
    RUMPUN_5,
    RUMPUN_6,
    RUMPUN_7,
}


def classify_job_title_to_rumpun(title: str) -> str:
    t = ' '.join((title or '').strip().lower().split())
    if not t:
        return RUMPUN_5

    # 1. Pimpinan & Manajerial (JPT / Administrator / Pengawas / Kepala Kantor)
    if any(k in t for k in (
        'sekretaris jenderal',
        'deputi ',
        'inspektur',
        'kepala biro',
        'kepala pusat',
        'kepala bidang',
        'kepala bagian',
        'kepala subbagian',
        'kepala kantor',
    )):
        return RUMPUN_7

    # 2. Persidangan & Risalah Legislatif (T.02)
    if any(k in t for k in (
        'perisalah',
        'risalah',
        'notulis',
        'persidangan',
        'materi sidang',
    )):
        return RUMPUN_2

    # 3. Perancangan & Layanan Hukum (T.03)
    if any(k in t for k in (
        'perancang peraturan',
        'analis hukum',
        'produk hukum',
        'penata kelola hukum',
        'materi hukum',
        'pelanggaran disiplin',
        'hukum dan perundang',
    )):
        return RUMPUN_3

    # 4. Legislasi, Kebijakan, & Aspirasi Daerah (T.01)
    if any(k in t for k in (
        'analis legislasi',
        'analis legislatif',
        'analis kebijakan',
        'penelaah teknis kebijakan',
        'pemantauan peraturan',
        'politik hukum dan keamanan',
        'pemerintahan umum dan otonomi',
        'pemberdayaan masyarakat',
        'penerjemah',
    )):
        return RUMPUN_1

    # 5. TIK, Data, Humas, & Keprotokolan (T.04)
    if any(k in t for k in (
        'pranata komputer',
        'sistem dan teknologi informasi',
        'analis sistem informasi',
        'aplikasi',
        'data dan informasi',
        'pengolah data',
        'hubungan masyarakat',
        'humas',
        'protokol',
        'keprotokolan',
        'pranata acara',
        'berita',
        'media sosial',
        'fotografi',
        'perancang grafis',
        'informasi media',
        'ajudan',
        'kerja sama',
        'antar lembaga',
        'pengaduan masyarakat',
    )):
        return RUMPUN_4

    # 6. Perencanaan, Anggaran, PBJ, & Pengawasan (T.06)
    if any(k in t for k in (
        'perencana',
        'perencanaan',
        'anggaran',
        'apbn',
        'keuangan',
        'bendahara',
        'pajak',
        'remunerasi',
        'risiko keuangan',
        'verifikator',
        'surat perintah membayar',
        'auditor',
        'pengadaan barang',
        'unit layanan pengadaan',
        'layanan pengadaan secara elektronik',
    )):
        return RUMPUN_6

    # 7. SDM, Arsip, Layanan Umum, & Kesehatan (T.05)
    return RUMPUN_5


DEFAULT_SKJ_MAN_SOS = [
    ('M.01', 'MANAJERIAL', 'Integritas'),
    ('M.02', 'MANAJERIAL', 'Kerjasama'),
    ('M.03', 'MANAJERIAL', 'Komunikasi'),
    ('M.04', 'MANAJERIAL', 'Orientasi pada Hasil'),
    ('M.05', 'MANAJERIAL', 'Pelayanan Publik'),
    ('M.06', 'MANAJERIAL', 'Pengembangan Diri dan Orang Lain'),
    ('M.07', 'MANAJERIAL', 'Mengelola Perubahan'),
    ('M.08', 'MANAJERIAL', 'Pengambilan Keputusan'),
    ('SK.01', 'SOSIO_KULTURAL', 'Perekat Bangsa'),
]

DEFAULT_SKJ_TEKNIS = [
    ('T.01', 'TEKNIS', 'Analisis Kebijakan, Legislasi, & Aspirasi Daerah'),
    ('T.02', 'TEKNIS', 'Pengelolaan Persidangan & Risalah Legislatif'),
    ('T.03', 'TEKNIS', 'Perancangan Peraturan & Layanan Hukum'),
    ('T.04', 'TEKNIS', 'Pengelolaan Data, Sistem Informasi, Humas & Protokol'),
    ('T.05', 'TEKNIS', 'Pengelolaan SDM, Arsip, Layanan Umum & Kesehatan'),
    ('T.06', 'TEKNIS', 'Perencanaan, Anggaran, PBJ & Pengawasan Internal'),
]


def _default_skj_levels_for(title: str, rumpun: str):
    t = (title or '').lower()
    if any(k in t for k in ('sekretaris jenderal', 'deputi', 'utama')):
        base_lvl = 5
    elif any(k in t for k in ('kepala biro', 'kepala pusat', 'inspektur', 'madya')):
        base_lvl = 4
    elif any(k in t for k in ('kepala bagian', 'kepala bidang', 'kepala kantor', 'muda', 'penyelia')):
        base_lvl = 3
    elif any(k in t for k in ('kepala subbagian', 'pertama', 'mahir')):
        base_lvl = 2
    else:
        base_lvl = 1

    levels = [
        {'code': c, 'category': cat, 'name': nm, 'level': base_lvl}
        for c, cat, nm in DEFAULT_SKJ_MAN_SOS
    ]
    primary_t = 'T.05'
    for code in ('T.01', 'T.02', 'T.03', 'T.04', 'T.05', 'T.06'):
        if code in rumpun:
            primary_t = code
            break
    for c, cat, nm in DEFAULT_SKJ_TEKNIS:
        lvl = min(5, base_lvl + 1) if c == primary_t else max(1, base_lvl - 1)
        levels.append({'code': c, 'category': cat, 'name': nm, 'level': lvl})
    return levels


class Command(BaseCommand):
    help = (
        'Menata ulang pengelompokan seluruh Jabatan Setjen DPD RI (JobCompetencyStandard & '
        'Position aktif) ke 7 Rumpun Jabatan Resmi dan membersihkan label rumpun yang tidak jelas.'
    )

    def add_arguments(self, parser):
        parser.add_argument(
            '--skip-if-seeded',
            action='store_true',
            help='Lewati apabila seluruh JobCompetencyStandard sudah memakai 7 Rumpun Resmi dan jabatan aktif sudah terpetakan.',
        )

    @transaction.atomic
    def handle(self, *args, **options):
        if options.get('skip_if_seeded'):
            has_unclear = JobCompetencyStandard.objects.exclude(job_group__in=OFFICIAL_RUMPUNS).exists()
            has_kabid_wrong = JobCompetencyStandard.objects.filter(
                job_title__icontains='Kepala Bidang'
            ).exclude(job_group=RUMPUN_7).exists()
            has_empty_levels = JobCompetencyStandard.objects.filter(competency_levels=[]).exists()
            active_positions = list(
                Position.objects.annotate(u=Count('profile')).filter(u__gt=0).values_list('name', flat=True)
            )
            existing_norm = set(JobCompetencyStandard.objects.values_list('normalized_title', flat=True))
            missing_active = any(
                ' '.join((nm or '').strip().lower().split()) not in existing_norm
                for nm in active_positions if (nm or '').strip()
            )
            if not has_unclear and not has_kabid_wrong and not has_empty_levels and not missing_active:
                self.stdout.write(self.style.SUCCESS('Rumpun & Pemetaan SKJ Jabatan sudah rapi dan lengkap (skipped).'))
                return

        reclassified = 0
        filled_levels = 0
        for std in JobCompetencyStandard.objects.all():
            target_rumpun = classify_job_title_to_rumpun(std.job_title)
            updates = []
            if std.job_group != target_rumpun:
                std.job_group = target_rumpun
                updates.append('job_group')
                reclassified += 1
            if not std.competency_levels:
                std.competency_levels = _default_skj_levels_for(std.job_title, target_rumpun)
                updates.append('competency_levels')
                filled_levels += 1
            if updates:
                std.save(update_fields=updates + ['updated_at'])

        # Sinkronkan jabatan pegawai aktif yang belum ada di JobCompetencyStandard
        created_count = 0
        existing_by_norm = {
            std.normalized_title: std for std in JobCompetencyStandard.objects.all()
        }
        active_positions = Position.objects.annotate(u=Count('profile')).filter(u__gt=0).order_by('name')
        for pos in active_positions:
            title = (pos.name or '').strip()
            if not title:
                continue
            norm = ' '.join(title.lower().split())
            if norm in existing_by_norm:
                continue
            target_rumpun = classify_job_title_to_rumpun(title)
            obj, created = JobCompetencyStandard.objects.get_or_create(
                job_title=title,
                defaults={
                    'job_group': target_rumpun,
                    'competency_levels': _default_skj_levels_for(title, target_rumpun),
                    'source_regulation': 'Persesjen DPD RI No. 5 Tahun 2023 / Peta Jabatan Setjen DPD RI',
                    'is_active': True,
                },
            )
            existing_by_norm[norm] = obj
            if created:
                created_count += 1

        summary = list(
            JobCompetencyStandard.objects.values('job_group').annotate(c=Count('id')).order_by('job_group')
        )
        self.stdout.write(
            self.style.SUCCESS(
                f'Penataan Rumpun & SKJ selesai: {reclassified} jabatan ditata ulang, {created_count} jabatan aktif baru ditambahkan, {filled_levels} standar diisi 15 indikator SKJ.'
            )
        )
        for row in summary:
            self.stdout.write(f"  - {row['job_group']}: {row['c']} jabatan")
