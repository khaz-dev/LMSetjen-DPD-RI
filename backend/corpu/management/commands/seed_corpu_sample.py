from django.core.management.base import BaseCommand
from corpu.models import CompetencyDictionary, UnitIKU, HCDPPeriod, IDPPeriod


class Command(BaseCommand):
    help = 'Mengisi data awal contoh (idempotent) untuk Kamus Kompetensi, IKU, HCDP 2025-2029, & IDP 2026.'

    def handle(self, *args, **options):
        competencies = [
            ('TEK-LEG-01', 'Perancangan Peraturan Perundang-undangan (Legal Drafting)', 'TEKNIS', 'Perancang Peraturan Perundang-undangan', 3, 5, True),
            ('TEK-ANA-01', 'Analisis Kebijakan Publik & Aspirasi Daerah', 'TEKNIS', 'Analis Kebijakan', 3, 5, True),
            ('TEK-ANG-01', 'Perencanaan & Penganggaran Berbasis Kinerja', 'TEKNIS', 'Analis Pengelolaan Keuangan APBN', 2, 5, False),
            ('TEK-DIG-01', 'Transformasi Digital & Keamanan Informasi Pemerintahan', 'CORE', 'Seluruh Pegawai ASN Setjen DPD RI', 2, 4, False),
        ]
        for code, name, cat, pos, min_l, max_l, is_col in competencies:
            CompetencyDictionary.objects.get_or_create(
                code=code,
                defaults={
                    'name': name,
                    'category': cat,
                    'target_position_name': pos,
                    'min_level': min_l,
                    'max_level': max_l,
                    'is_critical_col': is_col,
                    'is_active': True,
                },
            )

        ikus = [
            (2026, 'SS-01', 'STRATEGIS', 'Sekretariat Jenderal DPD RI', 'Meningkatnya Kualitas Dukungan Keahlian & Administrasi terhadap Tugas Konstitusional DPD RI', 'Indeks Kepuasan Anggota DPD RI', '90%'),
            (2026, 'IKU-SDM-01', 'KEGIATAN', 'Biro Organisasi, Keanggotaan, dan Kepegawaian', 'Terwujudnya ASN Setjen DPD RI yang Kompeten Berbasis Corporate University', 'Persentase ASN Memenuhi Minimal 20 JP/Tahun', '85%'),
        ]
        for yr, code, lvl, unit_txt, title, ind, tgt in ikus:
            UnitIKU.objects.get_or_create(
                year=yr,
                code=code,
                defaults={
                    'level': lvl,
                    'unit_name_text': unit_txt,
                    'title': title,
                    'indicator_name': ind,
                    'target_value': tgt,
                    'is_active': True,
                },
            )

        hcdp, _ = HCDPPeriod.objects.get_or_create(
            start_year=2025,
            end_year=2029,
            defaults={
                'title': 'HCDP Setjen DPD RI 2025-2029',
                'executive_summary': 'Peta jalan pengembangan kompetensi ASN Setjen DPD RI berbasis Corporate University.',
                'status': 'DRAFT',
            },
        )

        IDPPeriod.objects.get_or_create(
            year=2026,
            defaults={
                'title': 'Siklus IDP ASN Setjen DPD RI Tahun 2026',
                'hcdp_period': hcdp,
                'priority_direction': 'Penguatan Kompetensi Legislasi Daerah, Penganggaran Kinerja, dan Literasi Digital ASN.',
                'is_active': True,
            },
        )

        self.stdout.write(self.style.SUCCESS('Data awal Corpu (Kamus Kompetensi, IKU, HCDP 2025-2029, IDP 2026) siap.'))
