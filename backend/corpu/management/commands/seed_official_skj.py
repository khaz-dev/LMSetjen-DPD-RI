import json
from pathlib import Path
from django.core.management.base import BaseCommand
from django.db import transaction
from corpu.models import CompetencyDictionary, JobCompetencyStandard


DEFAULT_FIXTURE_PATH = (
    Path(__file__).resolve().parents[2] / 'data' / 'skj_persesjen_5_2023.json'
)

OFFICIAL_NAME_OVERRIDES = {
    'T.03': 'Pengelolaan Layanan Hukum dan Penyusunan Produk Hukum',
    'T.06': 'Pengelolaan Program, Anggaran, Kinerja, dan Pengawasan Internal',
}

_ALL_ASN_TARGET = 'Seluruh Jabatan ASN Setjen DPD RI (JPT, Administrator, Pengawas, JF, & Pelaksana)'

OFFICIAL_TARGET_POSITION_MAP = {
    'M.01': _ALL_ASN_TARGET,
    'M.02': _ALL_ASN_TARGET,
    'M.03': _ALL_ASN_TARGET,
    'M.04': _ALL_ASN_TARGET,
    'M.05': _ALL_ASN_TARGET,
    'M.06': _ALL_ASN_TARGET,
    'M.07': _ALL_ASN_TARGET,
    'M.08': _ALL_ASN_TARGET,
    'SK.01': _ALL_ASN_TARGET,
    'T.01': 'Rumpun 1 — Legislasi, Kebijakan, & Aspirasi Daerah (JF Analis Legislatif, Analis Kebijakan, Perancang, & Set. AKD)',
    'T.02': 'Rumpun 2 — Persidangan & Risalah Legislatif (JF Perisalah Legislatif, Analis Materi Sidang, & Set. AKD)',
    'T.03': 'Rumpun 3 — Perancangan & Layanan Hukum (JF Perancang Peraturan Perundang-undangan, Analis Hukum, & Biro Hukum)',
    'T.04': 'Rumpun 4 — TIK, Data, Humas, & Keprotokolan (JF Pranata Komputer, Pranata Humas, Pustakawan, & Protokol)',
    'T.05': 'Rumpun 5 — SDM, Organisasi, & Layanan Umum (JF Analis SDM Aparatur, Assesor, Pengadaan, Arsiparis, & Umum)',
    'T.06': 'Rumpun 6 — Perencanaan, Keuangan, & Pengawasan Internal (JF Perencana, Analis Anggaran, Auditor, & Inspektorat)',
}

CORE_COMPETENCIES = [
    {
        'code': 'CORE-DPD-01',
        'name': 'Pemahaman Mandat Konstitusional & Dukungan Fungsi DPD RI',
        'category': 'CORE',
        'target_position_name': 'Seluruh ASN Setjen DPD RI',
        'min_level': 1,
        'max_level': 5,
        'is_critical_col': True,
        'description': (
            'Pemahaman menyeluruh terhadap peran konstitusional DPD RI (fungsi legislasi, pertimbangan, '
            'pengawasan, dan representasi daerah) sebagai dasar dukungan administratif dan keahlian di Setjen DPD RI.'
        ),
        'indicators': (
            'Level 1: Memahami tugas, fungsi, dan kewenangan konstitusional DPD RI.\n'
            'Level 2: Mampu mengaitkan tugas unit kerja dengan dukungan fungsi DPD RI.\n'
            'Level 3: Mampu menyusun layanan/analisis dukungan fungsi DPD RI secara mandiri.\n'
            'Level 4: Mampu mengoordinasikan dukungan lintas unit bagi AKD dan Anggota DPD RI.\n'
            'Level 5: Merumuskan kebijakan strategis penguatan kelembagaan Setjen DPD RI.'
        ),
    },
    {
        'code': 'CORE-DPD-02',
        'name': 'Tata Kelola Kesekretariatan Parlemen & Pelayanan Prima AKD',
        'category': 'CORE',
        'target_position_name': 'Seluruh ASN Setjen DPD RI',
        'min_level': 1,
        'max_level': 5,
        'is_critical_col': False,
        'description': (
            'Kemampuan menyelenggarakan dukungan administrasi, keahlian, dan pelayanan prima kepada Anggota DPD RI '
            'serta Alat Kelengkapan DPD RI (AKD) secara profesional, akuntabel, dan berintegritas.'
        ),
        'indicators': (
            'Level 1: Memahami tata kerja kesekretariatan parlemen dan standar layanan AKD.\n'
            'Level 2: Memberikan layanan administrasi dan persidangan sesuai SOP Setjen DPD RI.\n'
            'Level 3: Menyelesaikan kendala layanan AKD/Anggota secara cepat dan akuntabel.\n'
            'Level 4: Mengoptimalkan tata kelola layanan kesekretariatan berbasis inovasi digital.\n'
            'Level 5: Menetapkan standar pelayanan prima kesekretariatan parlemen tingkat instansi.'
        ),
    },
]


def _format_indicators_text(levels_dict):
    if not isinstance(levels_dict, dict):
        return ''
    lines = []
    for lvl in sorted(levels_dict.keys()):
        info = levels_dict.get(lvl) or {}
        desc = info.get('description', '')
        inds = info.get('indicators') or []
        lines.append(f"Level {lvl}: {desc}")
        for ind in inds[:3]:
            lines.append(f"  - {ind}")
    return '\n'.join(lines)


class Command(BaseCommand):
    help = (
        'Seed 15 Kamus Kompetensi Resmi (M.01-M.08, SK.01, T.01-T.06) dan '
        'Standar Kompetensi Jabatan (JobCompetencyStandard) dari Persesjen DPD RI No. 5 Tahun 2023.'
    )

    def add_arguments(self, parser):
        parser.add_argument(
            '--fixture',
            type=str,
            default=str(DEFAULT_FIXTURE_PATH),
            help='Path ke file JSON hasil ekstraksi SKJ Persesjen 5/2023.',
        )
        parser.add_argument(
            '--skip-if-seeded',
            action='store_true',
            help='Lewati proses seeding apabila data SKJ Persesjen 5/2023 sudah lengkap di database.',
        )

    def handle(self, *args, **options):
        fixture_path = Path(options['fixture'])
        if not fixture_path.exists():
            self.stderr.write(self.style.ERROR(f'Fixture SKJ tidak ditemukan: {fixture_path}'))
            return

        if options.get('skip_if_seeded'):
            has_dict = CompetencyDictionary.objects.filter(code='T.06').exclude(target_position_name='').exists()
            has_core = CompetencyDictionary.objects.filter(category='CORE').exists()
            job_count = JobCompetencyStandard.objects.count()
            if has_dict and has_core and job_count >= 150:
                self.stdout.write(
                    self.style.SUCCESS(
                        f'[SKIP] Data SKJ Persesjen 5/2023 & Core Competency sudah lengkap ({job_count} jabatan).'
                    )
                )
                return

        payload = json.loads(fixture_path.read_text(encoding='utf-8'))
        kamus_list = payload.get('competency_dictionary') or []
        job_list = payload.get('job_standards') or []

        dict_created = 0
        dict_updated = 0
        job_created = 0
        job_updated = 0

        with transaction.atomic():
            for item in kamus_list:
                code = (item.get('code') or '').strip()
                if not code:
                    continue
                indicators_text = _format_indicators_text(item.get('levels'))
                resolved_name = OFFICIAL_NAME_OVERRIDES.get(code) or (item.get('name') or code)
                defaults_payload = {
                    'name': resolved_name[:255],
                    'category': item.get('category') or 'TEKNIS',
                    'description': item.get('description') or '',
                    'min_level': 1,
                    'max_level': 5,
                    'indicators': indicators_text,
                    'is_active': True,
                }
                if code in OFFICIAL_TARGET_POSITION_MAP:
                    defaults_payload['target_position_name'] = OFFICIAL_TARGET_POSITION_MAP[code][:255]
                _, created = CompetencyDictionary.objects.update_or_create(
                    code=code,
                    defaults=defaults_payload,
                )
                if created:
                    dict_created += 1
                else:
                    dict_updated += 1

            for core_item in CORE_COMPETENCIES:
                _, created = CompetencyDictionary.objects.update_or_create(
                    code=core_item['code'],
                    defaults={
                        'name': core_item['name'][:255],
                        'category': core_item['category'],
                        'target_position_name': core_item['target_position_name'][:255],
                        'min_level': core_item['min_level'],
                        'max_level': core_item['max_level'],
                        'is_critical_col': core_item['is_critical_col'],
                        'description': core_item['description'],
                        'indicators': core_item['indicators'],
                        'is_active': True,
                    },
                )
                if created:
                    dict_created += 1
                else:
                    dict_updated += 1

            for job in job_list:
                title = (job.get('job_title') or '').strip()
                if not title:
                    continue
                _, created = JobCompetencyStandard.objects.update_or_create(
                    job_title=title[:255],
                    defaults={
                        'job_group': (job.get('job_group') or '')[:150],
                        'job_code': (job.get('job_code') or '')[:50],
                        'summary': job.get('summary') or '',
                        'competency_levels': job.get('competencies') or [],
                        'required_trainings': job.get('required_trainings') or {},
                        'source_regulation': 'Persesjen DPD RI No. 5 Tahun 2023',
                        'is_active': True,
                    },
                )
                if created:
                    job_created += 1
                else:
                    job_updated += 1

        self.stdout.write(
            self.style.SUCCESS(
                f'Seeding SKJ Persesjen 5/2023 selesai: '
                f'Kamus Kompetensi (+{dict_created} baru, {dict_updated} diperbarui), '
                f'Standar Jabatan (+{job_created} baru, {job_updated} diperbarui).'
            )
        )
