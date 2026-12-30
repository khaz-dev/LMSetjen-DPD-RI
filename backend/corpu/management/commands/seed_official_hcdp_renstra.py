from datetime import date
from decimal import Decimal
from django.core.management.base import BaseCommand
from django.db import transaction

from api.models import Course, ForumTopic
from corpu.models import (
    CompetencyDictionary,
    CorpuMandatoryCurriculum,
    HCDPCompetencyNeed,
    HCDPLearningProgram,
    HCDPPeriod,
    IDPPeriod,
    JobRumpun,
    StrategicMandate,
    UnitIKU,
)
from userauths.models import OrganizationUnit


class Command(BaseCommand):
    help = (
        "Mengisi (idempotent) data resmi Persesjen HCDP Setjen DPD RI 2025-2029 "
        "dan Renstra DPD RI 2025-2029 (Persekjen No. 13 Tahun 2025)."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--reset-hcdp",
            action="store_true",
            help="Hapus dan bangun ulang Mandat, Kebutuhan Kompetensi, dan Program HCDP 2025-2029.",
        )
        parser.add_argument(
            "--skip-if-seeded",
            action="store_true",
            help="Lewati seeding jika Periode HCDP 2025-2029 sudah ada di database.",
        )

    def _find_unit(self, *keywords):
        for kw in keywords:
            unit = OrganizationUnit.objects.filter(name__icontains=kw).first()
            if unit:
                return unit
        return None

    @transaction.atomic
    def handle(self, *args, **options):
        if (
            options.get("skip_if_seeded")
            and IDPPeriod.objects.filter(year=2027, is_active=True).exists()
            and CompetencyDictionary.objects.filter(code="GEN-AKR-01").exists()
        ):
            self.stdout.write(
                self.style.SUCCESS("Data resmi HCDP 2025-2029 & Siklus IDP 2027 sudah tersedia di database; dilewati (--skip-if-seeded).")
            )
            return

        # 1. Kamus Kompetensi Resmi (Lampiran I & II Persesjen HCDP)
        competencies_data = [
            # Program 1: Penguatan Core Business Kelembagaan
            (
                "TEK-LEG-01",
                "Analisis Legislasi dan Kebijakan Berbasis Evidence",
                "TEKNIS",
                "Rumpun 1 — Legislasi, Kebijakan, & Aspirasi Daerah (T.01)",
                3,
                5,
                True,
                "Kemampuan menyusun analisis legislasi, policy research, policy brief, dan kajian fiskal/anggaran berbasis data dan evidence.",
            ),
            (
                "TEK-LEG-02",
                "Legislative Drafting (Teknik Perancangan Peraturan Perundang-undangan)",
                "TEKNIS",
                "Rumpun 3 — Perancangan & Layanan Hukum (T.03); Rumpun 1 — Legislasi, Kebijakan, & Aspirasi Daerah (T.01)",
                3,
                5,
                True,
                "Kemampuan menyusun naskah akademik, harmonisasi regulasi, dan perancangan RUU sesuai kaidah UU 12/2011.",
            ),
            (
                "TEK-ASP-01",
                "Pengelolaan Aspirasi Masyarakat dan Daerah (ASMASDA)",
                "TEKNIS",
                "Rumpun 1 — Legislasi, Kebijakan, & Aspirasi Daerah (T.01)",
                2,
                5,
                True,
                "Kemampuan menghimpun, menelaah, mengintegrasikan, dan memprioritaskan aspirasi daerah sebagai bahan Prolegnas dan pengawasan.",
            ),
            (
                "TEK-KOM-01",
                "Komunikasi Kelembagaan dan Media Handling",
                "TEKNIS",
                "Rumpun 4 — TIK, Data, Humas, & Keprotokolan (T.04)",
                2,
                4,
                False,
                "Kemampuan mengelola komunikasi publik, hubungan media, fasilitasi pengaduan masyarakat, dan manajemen isu strategis.",
            ),
            (
                "MAN-STR-01",
                "Strategic Thinking & Evidence-Based Problem Solving",
                "MANAJERIAL",
                "Pejabat Pengawas, Pejabat Administrator, JPT Pratama, Talent Pool",
                3,
                5,
                True,
                "Kemampuan berpikir strategis, analitis lintas sektor, dan pemecahan masalah kompleks kelembagaan berbasis bukti.",
            ),
            # Program 2: Transformasi Digital dan Data
            (
                "GEN-DIG-01",
                "Literasi Digital dan Keamanan Informasi",
                "GENERIC",
                "Seluruh ASN Setjen DPD RI",
                2,
                4,
                False,
                "Pemahaman dan penggunaan teknologi digital serta keamanan informasi pemerintahan secara efektif, aman, dan produktif (Target SE LAN 9/2025: 50% ASN).",
            ),
            (
                "TEK-DAT-01",
                "Data Analytics, Visualisasi Data, dan AI Dasar",
                "TEKNIS",
                "Rumpun 4 — TIK, Data, Humas, & Keprotokolan (T.04); Rumpun 1 — Legislasi, Kebijakan, & Aspirasi Daerah (T.01)",
                3,
                5,
                True,
                "Kemampuan mengolah, menganalisis, dan memvisualisasikan data pengawasan dan legislasi untuk pengambilan keputusan.",
            ),
            (
                "GEN-SIS-01",
                "Pemanfaatan Sistem Informasi Internal dan e-Office",
                "GENERIC",
                "Seluruh ASN Setjen DPD RI",
                2,
                4,
                False,
                "Kemampuan mengoperasikan dan mengoptimalkan sistem informasi internal organisasi pada proses bisnis unit kerja.",
            ),
            (
                "TEK-DAT-02",
                "Manajemen Data, Data Governance, dan Knowledge Management",
                "TEKNIS",
                "Rumpun 4 — TIK, Data, Humas, & Keprotokolan (T.04); Rumpun 6 — Perencanaan, Anggaran, PBJ, & Pengawasan (T.06)",
                2,
                5,
                False,
                "Kemampuan mengelola tata kelola data terstruktur, terintegrasi, serta repository pengetahuan organisasi.",
            ),
            (
                "GEN-DIG-02",
                "Digital Mindset dan Transformasi Pemerintahan Digital",
                "GENERIC",
                "Seluruh ASN Setjen DPD RI",
                2,
                4,
                False,
                "Pola pikir adaptif, inovatif, dan terbuka terhadap pemanfaatan teknologi dalam tata kelola pemerintahan digital (Prioritas Pejabat & Talent Pool).",
            ),
            (
                "TEK-EPR-01",
                "Pemanfaatan Sistem Digital Persidangan (e-Parliament)",
                "TEKNIS",
                "Rumpun 2 — Persidangan & Risalah Legislatif (T.02); Rumpun 4 — TIK, Data, Humas, & Keprotokolan (T.04)",
                2,
                5,
                True,
                "Kemampuan mengoperasikan dan mendukung proses persidangan elektronik secara profesional dan andal.",
            ),
            # Program 3: Kepemimpinan dan Manajemen Talenta
            (
                "MAN-KEP-01",
                "Kepemimpinan Adaptif, Kolaboratif, dan Manajemen Talenta",
                "MANAJERIAL",
                "Pejabat Pengawas, Pejabat Administrator, JPT Pratama, Talent Pool",
                3,
                5,
                True,
                "Kemampuan memimpin transformasi organisasi, coaching & mentoring, succession planning, dan kolaborasi lintas unit.",
            ),
            # Program 4: Budaya Belajar dan Kolaborasi
            (
                "SOS-BUD-01",
                "Budaya Belajar, Akuntabilitas Kinerja, Etika Publik, dan Kolaborasi",
                "SOSIO_KULTURAL",
                "Seluruh ASN Setjen DPD RI",
                2,
                5,
                False,
                "Penguatan integritas, etika publik, BerAKHLAK, collaborative working, dan budaya organisasi pembelajar.",
            ),
            # Program 5: Arah Pembelajaran ASN Nasional (SE Kepala LAN No. 9/K.1/HKM.02.2/2025)
            (
                "GEN-INO-01",
                "Adaptasi dan Inovasi",
                "GENERIC",
                "Seluruh ASN Setjen DPD RI",
                2,
                5,
                False,
                "Kemampuan beradaptasi terhadap perubahan lingkungan strategis, berpikir kreatif, serta merancang dan menerapkan inovasi layanan atau proses kerja (Design Thinking & Continuous Improvement) sesuai SE Kepala LAN No. 9/2025 (Target Nasional: 6% ASN).",
            ),
            (
                "GEN-ENV-01",
                "Praktik Ramah Lingkungan (Green Practices)",
                "GENERIC",
                "Seluruh ASN Setjen DPD RI",
                1,
                4,
                False,
                "Kesadaran dan penerapan praktik kerja ramah lingkungan di lingkungan instansi pemerintah (efisiensi energi dan air, paperless office, pengelolaan limbah, serta tata kelola kantor berkelanjutan) sesuai SE Kepala LAN No. 9/2025 (Target Nasional: 6% ASN).",
            ),
            (
                "GEN-LAY-01",
                "Layanan Unggul (Pelayanan Prima)",
                "GENERIC",
                "Seluruh ASN Setjen DPD RI",
                2,
                5,
                True,
                "Kemampuan memberikan pelayanan publik dan layanan internal/kelembagaan yang cepat, responsif, solutif, berorientasi kepuasan pemangku kepentingan, serta melampaui standar layanan prima sesuai SE Kepala LAN No. 9/2025 (Target Nasional: 50% ASN).",
            ),
            (
                "GEN-AKR-01",
                "Anti Korupsi dan Penguatan Integritas",
                "GENERIC",
                "Seluruh ASN Setjen DPD RI",
                2,
                5,
                True,
                "Pemahaman dan komitmen aktif dalam pencegahan tindak pidana korupsi, pengendalian gratifikasi, pengelolaan benturan kepentingan, serta penegakan budaya integritas dan Zona Integritas sesuai SE Kepala LAN No. 9/2025 (Target Nasional: 50% ASN).",
            ),
        ]

        generic_indicators_map = {
            "GEN-INO-01": (
                "Level 1: Memahami pentingnya adaptasi dan inovasi dalam pelaksanaan tugas.\n"
                "Level 2: Mampu menerapkan perbaikan proses kerja sederhana (continuous improvement).\n"
                "Level 3: Mampu merancang solusi inovatif berbasis Design Thinking di unit kerja.\n"
                "Level 4: Mampu memimpin inisiatif inovasi lintas unit dan mengelola perubahan.\n"
                "Level 5: Merumuskan kebijakan dan ekosistem inovasi kelembagaan Setjen DPD RI."
            ),
            "GEN-ENV-01": (
                "Level 1: Memahami prinsip efisiensi energi, pengurangan kertas, dan kantor ramah lingkungan.\n"
                "Level 2: Menerapkan praktik kerja hijau (paperless, hemat energi, pilah sampah) sehari-hari.\n"
                "Level 3: Menginisiasi program kerja ramah lingkungan di lingkup unit kerja.\n"
                "Level 4: Mengoordinasikan kebijakan tata kelola perkantoran berkelanjutan tingkat instansi."
            ),
            "GEN-LAY-01": (
                "Level 1: Memahami standar pelayanan prima dan etika pelayanan ASN.\n"
                "Level 2: Memberikan layanan cepat, ramah, dan sesuai SLA kepada pemangku kepentingan.\n"
                "Level 3: Menyelesaikan keluhan layanan secara proaktif dan melakukan perbaikan mutu layanan.\n"
                "Level 4: Merancang standar dan inovasi layanan unggul lintas unit.\n"
                "Level 5: Menetapkan kebijakan transformasi layanan prima berstandar nasional."
            ),
            "GEN-AKR-01": (
                "Level 1: Memahami delik korupsi, gratifikasi, dan kode etik ASN.\n"
                "Level 2: Menolak gratifikasi serta melaporkan potensi benturan kepentingan secara konsisten.\n"
                "Level 3: Menerapkan prinsip pengendalian risiko kecurangan (SPIP/ZI) dalam proses kerja.\n"
                "Level 4: Mendorong budaya anti korupsi dan mengawal kepatuhan integritas di unit kerja.\n"
                "Level 5: Merumuskan strategi pencegahan korupsi dan penguatan Zona Integritas instansi."
            ),
        }

        comp_map = {}
        for code, name, cat, pos, min_l, max_l, is_col, desc in competencies_data:
            defaults_payload = {
                "name": name,
                "category": cat,
                "target_position_name": pos,
                "min_level": min_l,
                "max_level": max_l,
                "is_critical_col": is_col,
                "description": desc,
                "is_active": True,
            }
            if code in generic_indicators_map:
                defaults_payload["indicators"] = generic_indicators_map[code]
            comp, _ = CompetencyDictionary.objects.update_or_create(
                code=code,
                defaults=defaults_payload,
            )
            comp_map[code] = comp

        # 2. Renstra DPD RI 2025-2029 (Persekjen No. 13 Tahun 2025) - UnitIKU
        # 3 Sasaran Strategis + 8 Sasaran Program + 32 Sasaran Kegiatan (Tahun Aktif 2026)
        unit_sdm = self._find_unit("Pengembangan Sumber Daya Manusia", "Keanggotaan dan Kepegawaian")
        unit_perencanaan = self._find_unit("Perencanaan")
        unit_ti = self._find_unit("Pengelolaan Sistem Informasi")
        unit_hukum = self._find_unit("Hukum")
        unit_humas = self._find_unit("Hubungan Masyarakat")
        unit_risalah = self._find_unit("Risalah")
        unit_aspirasi = self._find_unit("Diseminasi Aspirasi", "Biro Persidangan I")
        unit_persidangan_2 = self._find_unit("Biro Persidangan II", "Pusat Kajian Daerah dan Anggaran")
        unit_kerjasama_rt = self._find_unit("Badan Kerja Sama Parlemen", "Biro Umum")
        unit_pusat_hukum = self._find_unit("Pusat Perancangan dan Kajian Kebijakan Hukum")
        unit_biro_persidangan_2 = self._find_unit("Biro Persidangan II")
        unit_biro_okk = self._find_unit("Biro Organisasi, Keanggotaan, dan Kepegawaian")
        unit_inspektorat = self._find_unit("Inspektorat")

        ss_definitions = [
            (
                "SS-01",
                "Meningkatnya kualitas legislasi RUU (termasuk memberikan pandangan dan pendapat serta pertimbangan atas RUU)",
                "Nilai kualitas RUU inisiatif, pandangan/pendapat RUU, dan pertimbangan APBN/RUU lainnya",
                "99 Output RUU Inisiatif, 10 Pandangan/Pendapat, 6 Pertimbangan (2026-2029)",
                unit_pusat_hukum or unit_hukum,
            ),
            (
                "SS-02",
                "Meningkatnya kualitas pengawasan atas pelaksanaan UU dan peraturan perundang-undangan lainnya (termasuk pemantauan & evaluasi Perda/Ranperda)",
                "Nilai kualitas hasil pengawasan & tindak lanjut pemantauan UU/Ranperda/Perda sesuai ASMASDA",
                "84 Output Pengawasan Sesuai ASMASDA (2026-2029)",
                unit_biro_persidangan_2 or unit_risalah,
            ),
            (
                "SS-03",
                "Terwujudnya tata kelola Dewan Perwakilan Daerah Republik Indonesia yang efektif",
                "Nilai Reformasi Birokrasi (RB General & RB Tematik)",
                "4.914 Output Layanan Tata Kelola & RB (2026-2029)",
                unit_biro_okk or unit_perencanaan,
            ),
        ]

        ss_2027_map = {}
        for yr in (2025, 2026, 2027):
            for code, title, ind, tgt, unit_obj in ss_definitions:
                obj, _ = UnitIKU.objects.update_or_create(
                    year=yr,
                    code=code,
                    defaults={
                        "level": "STRATEGIS",
                        "organization_unit": unit_obj,
                        "unit_name_text": unit_obj.name if unit_obj else "Sekretariat Jenderal DPD RI",
                        "title": title,
                        "indicator_name": ind,
                        "target_value": tgt,
                        "is_active": True,
                    },
                )
                if yr == 2027:
                    ss_2027_map[code] = obj

        # 8 Sasaran Program Renstra (2026 & 2027)
        sp_definitions = [
            ("SP-01", "SS-01", "Tersedianya dukungan bahan dan keahlian legislasi rancangan undang-undang", "Nilai kualitas dukungan bahan & keahlian legislasi RUU sesuai standar", "Sesuai Standar", unit_hukum),
            ("SP-02", "SS-01", "Tersedianya dukungan bahan dan keahlian pandangan dan pendapat atas RUU usul Pemerintah dan DPR", "Nilai kualitas dukungan bahan & keahlian pandangan/pendapat RUU", "Sesuai Standar", unit_hukum),
            ("SP-03", "SS-01", "Tersedianya dukungan bahan dan keahlian pertimbangan atas RUU mengenai APBN dan RUU Lainnya", "Nilai kualitas dukungan bahan & keahlian pertimbangan RUU APBN/Lainnya", "Sesuai Standar", unit_perencanaan),
            ("SP-04", "SS-02", "Tersedianya dukungan bahan dan keahlian hasil pengawasan atas pelaksanaan UU sesuai ASMASDA", "Nilai kualitas dukungan bahan & keahlian hasil pengawasan pelaksanaan UU", "Sesuai Standar", unit_risalah),
            ("SP-05", "SS-02", "Tersedianya dukungan bahan dan keahlian tindak lanjut pemantauan dan peninjauan pelaksanaan UU", "Nilai kualitas dukungan bahan & keahlian tindak lanjut pemantauan UU", "Sesuai Standar", unit_risalah),
            ("SP-06", "SS-02", "Tersedianya dukungan bahan dan keahlian tindak lanjut pemantauan dan evaluasi Ranperda dan Perda", "Nilai kualitas dukungan bahan & keahlian pemantauan/evaluasi Ranperda & Perda", "Sesuai Standar", unit_hukum),
            ("SP-07", "SS-03", "Terselenggaranya sistem dan tata kelola internal pada Sekretariat Jenderal DPD RI", "Nilai Indeks Reformasi Birokrasi General", "Nilai RB General Meningkat", unit_sdm),
            ("SP-08", "SS-03", "Tersedianya upaya dan sarana mengurai dan mengatasi permasalahan tata kelola pemerintah yang dirasakan masyarakat", "Nilai Indeks Reformasi Birokrasi Tematik", "Nilai RB Tematik Meningkat", unit_perencanaan),
        ]
        sp_map = {}
        for yr in (2026, 2027):
            parent_ss_map = ss_2027_map if yr == 2027 else {
                c: UnitIKU.objects.get(year=2026, code=c) for c in ("SS-01", "SS-02", "SS-03")
            }
            for code, ss_code, title, ind, tgt, unit_obj in sp_definitions:
                obj, _ = UnitIKU.objects.update_or_create(
                    year=yr,
                    code=code,
                    defaults={
                        "level": "PROGRAM",
                        "parent_iku": parent_ss_map[ss_code],
                        "organization_unit": unit_obj,
                        "unit_name_text": unit_obj.name if unit_obj else "Sekretariat Jenderal DPD RI",
                        "title": title,
                        "indicator_name": ind,
                        "target_value": tgt,
                        "is_active": True,
                    },
                )
                if yr == 2027:
                    sp_map[code] = obj

        # 32 Sasaran Kegiatan / IKK Renstra (2026)
        sk_definitions = [
            ("IKK-01", "SP-01", "Terhimpunnya aspirasi masyarakat dan daerah yang berkualitas untuk legislasi RUU", "Nilai tertimbang aspirasi masyarakat dan daerah untuk legislasi RUU", "Sesuai Standar", unit_aspirasi),
            ("IKK-02", "SP-01", "Tersusunnya hasil analisa kajian - naskah akademik sesuai standar untuk legislasi RUU", "Nilai tertimbang analisa kajian - naskah akademik (RIA & ROCCIPI)", "Sesuai Standar", unit_hukum),
            ("IKK-03", "SP-01", "Tersusunnya rumusan rancangan undang-undang", "Nilai tertimbang pelaksanaan uji sahih dan finalisasi RUU", "Sesuai Standar", unit_hukum),
            ("IKK-04", "SP-02", "Tersusunnya tabulasi data aspirasi masyarakat dan daerah untuk pandangan/pendapat atas RUU usul Pemerintah & DPR", "Nilai tertimbang ASMASDA untuk pandangan dan pendapat RUU", "Sesuai Standar", unit_aspirasi),
            ("IKK-05", "SP-02", "Tersusunnya hasil analisa kajian sesuai standar untuk pandangan dan pendapat atas RUU usul Pemerintah & DPR", "Nilai tertimbang analisa kajian pandangan dan pendapat RUU", "Sesuai Standar", unit_hukum),
            ("IKK-06", "SP-03", "Tersusunnya tabulasi data ASMASDA untuk pertimbangan atas RUU mengenai APBN", "Nilai tertimbang ASMASDA untuk pertimbangan RUU APBN", "Sesuai Standar", unit_perencanaan),
            ("IKK-07", "SP-03", "Tersusunnya tabulasi data ASMASDA untuk pertimbangan atas RUU Pajak, Pendidikan, dan Agama", "Nilai tertimbang ASMASDA untuk pertimbangan RUU Pajak, Pendidikan & Agama", "Sesuai Standar", unit_perencanaan),
            ("IKK-08", "SP-03", "Tersusunnya hasil analisa kajian sesuai standar untuk pertimbangan atas RUU mengenai APBN", "Nilai tertimbang kajian RKP, KEM-PPKF, RPJMN, RPJPN, APBN-P", "Sesuai Standar", unit_perencanaan),
            ("IKK-09", "SP-03", "Tersusunnya hasil analisa kajian sesuai standar untuk pertimbangan atas RUU Pajak, Pendidikan, dan Agama", "Nilai tertimbang analisa kajian RUU Pajak, Pendidikan & Agama", "Sesuai Standar", unit_hukum),
            ("IKK-10", "SP-04", "Tersusunnya tabulasi data ASMASDA untuk pengawasan atas pelaksanaan UU", "Nilai tertimbang telaahan & prioritas pengawasan pelaksanaan UU", "Sesuai Standar", unit_persidangan_2),
            ("IKK-11", "SP-04", "Tersedianya uji petik pengawasan atas pelaksanaan undang-undang", "Nilai tertimbang uji petik peninjauan lapangan & FGD pengawasan UU", "Sesuai Standar", unit_persidangan_2),
            ("IKK-12", "SP-04", "Tersusunnya bahan masukan terhadap RUU inisiatif, pandangan/pendapat, dan perubahan kebijakan Pemerintah", "Nilai tertimbang usulan perubahan kebijakan peraturan pelaksanaan", "Sesuai Standar", unit_hukum),
            ("IKK-13", "SP-04", "Tersampaikannya hasil produk hukum DPD RI", "Nilai tertimbang sosialisasi/FGD produk hukum DPD RI & Indeks Reformasi Hukum", "Sesuai Standar", unit_humas),
            ("IKK-14", "SP-07", "Terlaksananya pengelolaan kerumahtanggaan dan kerjasama parlemen DPD RI", "Nilai tertimbang pengelolaan kerumahtanggaan dan kerjasama parlemen", "Sesuai Standar", unit_kerjasama_rt),
            ("IKK-15", "SP-05", "Tersusunnya tabulasi data ASMASDA untuk pemantauan dan peninjauan pelaksanaan UU", "Nilai tertimbang ASMASDA untuk pemantauan dan peninjauan UU", "Sesuai Standar", unit_persidangan_2),
            ("IKK-16", "SP-05", "Tersedianya masukan terhadap RUU inisiatif untuk pemantauan dan peninjauan pelaksanaan UU", "Nilai tertimbang usulan & penetapan RUU inisiatif hasil pemantauan UU", "Sesuai Standar", unit_hukum),
            ("IKK-17", "SP-05", "Terukurnya efektivitas pelaksanaan undang-undang, dampak, dan kemanfaatannya", "Nilai tertimbang kajian dampak pelaksanaan UU", "Sesuai Standar", unit_hukum),
            ("IKK-18", "SP-06", "Terhimpunnya ASMASDA sebagai bahan penyusunan hasil pemantauan dan evaluasi Ranperda dan Perda", "Nilai tertimbang pengkajian dan perumusan pemantauan Ranperda/Perda", "Sesuai Standar", unit_persidangan_2),
            ("IKK-19", "SP-06", "Tersedianya masukan sebagai penyempurnaan kebijakan kepada Pemerintah dan Pemerintah Daerah", "Nilai tertimbang kajian penyempurnaan kebijakan Pemerintah/Pemda", "Sesuai Standar", unit_persidangan_2),
            ("IKK-20", "SP-06", "Tersedianya masukan dalam rangka harmonisasi legislasi pusat dan daerah", "Nilai tertimbang kajian harmonisasi legislasi pusat dan daerah", "Sesuai Standar", unit_hukum),
            ("IKK-21", "SP-07", "Terlaksananya pengelolaan organisasi yang tepat fungsi", "Nilai capaian RB pengelolaan organisasi, penyederhanaan sistem kerja, & SKM", "Sesuai Target RB", self._find_unit("Organisasi dan Ketatalaksanaan")),
            ("IKK-22", "SP-07", "Terlaksananya pengelolaan sumber daya manusia profesional", "Nilai capaian RB pengelolaan SDM (Indeks Sistem Merit & Indeks BerAKHLAK)", "Sistem Merit & BerAKHLAK Optimal", unit_sdm),
            ("IKK-23", "SP-07", "Terlaksananya pengelolaan perencanaan, anggaran, dan kinerja yang berkualitas", "Nilai SAKIP dan Indeks Perencanaan Pembangunan Nasional (IPPN)", "SAKIP Meningkat", unit_perencanaan),
            ("IKK-24", "SP-07", "Terlaksananya capaian RB pengelolaan capaian prioritas nasional", "Capaian prioritas nasional & Capaian IKU Kementerian/Lembaga", "100% Tercapai", unit_perencanaan),
            ("IKK-25", "SP-07", "Terlaksananya pengelolaan keuangan yang transparan dan akuntabel", "Indikator Kinerja Pelaksanaan Anggaran (IKPA) dan Opini BPK", "Opini WTP", self._find_unit("Akuntansi dan Pelaporan", "Perbendaharaan")),
            ("IKK-26", "SP-07", "Terlaksananya digitalisasi tata kelola pemerintahan (Pemerintahan Digital 2026-2029)", "Indeks Pemerintahan Digital, Arsitektur Pemerintahan Digital, Digitalisasi Arsip, Indeks Statistik", "Indeks Digital Meningkat", unit_ti),
            ("IKK-27", "SP-07", "Terlaksananya pelayanan informasi publik yang transparan dan responsif", "Tingkat tindak lanjut pengaduan masyarakat (LAPOR) yang diselesaikan", "Sesuai SLA", unit_humas),
            ("IKK-28", "SP-07", "Terlaksananya pelayanan informasi publik yang transparan dan responsif di daerah pemilihan", "Indeks pelayanan publik di daerah pemilihan", "Sesuai Target", unit_humas),
            ("IKK-29", "SP-07", "Terlaksananya pengelolaan sarana dan prasarana sesuai standar di ibukota negara", "Indeks pengelolaan aset dan indeks tata kelola pengadaan", "Sesuai Standar", self._find_unit("Pengelolaan Barang Milik Negara", "Pemeliharaan")),
            ("IKK-30", "SP-07", "Terlaksananya pengelolaan sarana dan prasarana sesuai standar di ibukota provinsi", "Indeks tata kelola pengadaan di ibukota provinsi", "Sesuai Standar", self._find_unit("Layanan Pengadaan")),
            ("IKK-31", "SP-07", "Terlaksananya pengawasan internal yang independen", "Maturitas SPIP, Zona Integritas, Tindak Lanjut Rekomendasi, Survei Penilaian Integritas", "SPIP Level >=3 & ZI", unit_inspektorat),
            ("IKK-32", "SP-08", "Terlaksananya pengelolaan reformasi birokrasi tematik (GDRBN 2025-2045 & RMRBN 2025-2029)", "Capaian RB Tematik (Kemiskinan, Investasi, Hilirisasi, Prioritas Presiden, Digitalisasi)", "Sesuai Target RMRBN", unit_perencanaan),
        ]

        for yr in (2026, 2027):
            parent_sp_map = sp_map if yr == 2027 else {
                sp.code: sp for sp in UnitIKU.objects.filter(year=2026, level="PROGRAM")
            }
            for code, sp_code, title, ind, tgt, unit_obj in sk_definitions:
                UnitIKU.objects.update_or_create(
                    year=yr,
                    code=code,
                    defaults={
                        "level": "KEGIATAN",
                        "parent_iku": parent_sp_map[sp_code],
                        "organization_unit": unit_obj,
                        "unit_name_text": unit_obj.name if unit_obj else "Unit Kerja Terkait Setjen DPD RI",
                        "title": title,
                        "indicator_name": ind,
                        "target_value": tgt,
                        "is_active": True,
                    },
                )

        # 3. Periode HCDP Resmi 2025-2029 (Persesjen HCDP)
        hcdp, _ = HCDPPeriod.objects.update_or_create(
            start_year=2025,
            end_year=2029,
            defaults={
                "title": "HCDP Setjen DPD RI 2025-2029 (Persesjen HCDP)",
                "status": "APPROVED_PPK",
                "executive_summary": (
                    "Rencana Pengembangan Kompetensi ASN Tingkat Instansi (HCDP) Sekretariat Jenderal DPD RI "
                    "Tahun 2025-2029 disusun sebagai pelaksanaan sistem pembelajaran terintegrasi (ASN Corporate University) "
                    "untuk mendukung pencapaian 3 Sasaran Strategis Renstra DPD RI 2025-2029 melalui 4 Program Strategis: "
                    "(1) Penguatan Core Business Kelembagaan, (2) Transformasi Digital dan Data, "
                    "(3) Kepemimpinan dan Manajemen Talenta, dan (4) Budaya Belajar dan Kolaborasi."
                ),
                "sotk_notes": (
                    "Tata kelola ASN Corpu Setjen DPD RI terdiri atas Dewan Pengarah/PPK (Sekretaris Jenderal), "
                    "Chief Learning Officer (CLO), Chief Group Skill (CGS) / Koordinator Kelompok Keahlian, "
                    "serta Forum Pembelajaran Strategis, Operasional, dan Teknis."
                ),
                "redeployment_strategy": (
                    "Pasal 7 Persesjen HCDP: Pegawai alumni Tugas Belajar (S2/S3) dan pelatihan strategis wajib mengikuti "
                    "Re-entry Program meliputi penempatan berbasis kompetensi baru dan kewajiban diseminasi pengetahuan "
                    "(narasumber internal, coaching/mentoring, dan berbagi praktik baik di Forum Komunitas Belajar LMS)."
                ),
            },
        )

        if options.get("reset_hcdp"):
            hcdp.mandates.all().delete()

        deputi_persidangan = (
            OrganizationUnit.objects.filter(name__iexact="Deputi Bidang Persidangan").first()
            or unit_hukum
        )
        deputi_administrasi = (
            OrganizationUnit.objects.filter(name__iexact="Deputi Bidang Administrasi").first()
            or unit_sdm
            or unit_ti
        )

        # Jika mandat belum ada, isi lengkap dari Lampiran I, II, dan III Persesjen HCDP
        if not hcdp.mandates.exists():
            mandates_spec = [
                {
                    "iku": ss_2027_map["SS-01"],
                    "title": "Meningkatnya kualitas legislasi RUU",
                    "scope": "INSTANSI",
                    "unit": deputi_persidangan,
                    "is_coe": True,
                    "learning_problem": (
                        "• Ketidakselarasan antara aspirasi masyarakat dan daerah dengan arah kebijakan nasional/RPJMN.\n"
                        "• Keterlambatan dalam penyusunan dokumen ASMAS sesuai jadwal.\n"
                        "• Penetapan isu prioritas ASMASDA belum diharmonisasi optimal untuk usulan Prolegnas Prioritas.\n"
                        "• Naskah Akademik RUU belum selaras dengan regulasi eksisting; substansi pandangan belum berbasis riset kuat."
                    ),
                    "needs": [
                        {
                            "comp": comp_map["TEK-LEG-01"],
                            "name": "Analisis legislasi dan kebijakan berbasis evidence",
                            "type": "TEKNIS",
                            "target": "JF Analis Legislatif, Analis Pemantauan Peraturan Perundang-undangan Legislatif, Analis Kebijakan",
                            "aspect": "PENGETAHUAN",
                            "method": "FORMAL",
                            "programs": [
                                ("Meningkatkan kemampuan ASN dalam menyusun analisis legislasi dan kebijakan yang berbasis data, argumentatif, dan relevan", "JF Analis Legislatif, Analis Pemantauan PUU Legislatif, Analis Kebijakan", "FORMAL", "PENDIDIKAN_BERJENJANG", "Perguruan Tinggi (Pendidikan Lanjutan S2/S3 Administrasi Publik/Studi Kebijakan/Hukum)", {"2025": 6, "2026": 6, "2027": 6, "2028": 6, "2029": 6}, 350000000),
                                ("Meningkatkan kemampuan analisis kebijakan dan evidence-based policy untuk produk legislasi", "JF Analis Legislatif, Analis Kebijakan", "FORMAL", "PELATIHAN", "Lembaga Riset Kebijakan / Kementerian Hukum", {"2025": 30, "2026": 30, "2027": 30, "2028": 30, "2029": 30}, 70000000),
                                ("Pendampingan penyusunan kajian legislasi oleh praktisi legislasi dan akademisi", "JF Analis Legislatif, Analis Kebijakan", "SOCIAL", "COACHING", "Praktisi Legislatif, Internal Expert, Perguruan Tinggi", {"2025": 10, "2026": 15, "2027": 15, "2028": 15, "2029": 15}, 15000000),
                                ("Project-based learning, penyusunan policy brief, dan penugasan kajian legislasi", "JF Analis Legislatif, Analis Kebijakan", "EXPERIENTIAL", "BIMBINGAN_TEMPAT_KERJA", "Unit Legislasi dan Pusat Kajian Daerah dan Anggaran", {"2025": 10, "2026": 15, "2027": 20, "2028": 20, "2029": 20}, 0),
                            ],
                        },
                        {
                            "comp": comp_map["TEK-LEG-02"],
                            "name": "Legislative drafting (teknik perancangan peraturan perundang-undangan)",
                            "type": "TEKNIS",
                            "target": "JF Perancang Peraturan Perundang-undangan, JF Analis Legislatif, ASN Pendukung Legislasi",
                            "aspect": "KETERAMPILAN_PERILAKU",
                            "method": "FORMAL",
                            "programs": [
                                ("Meningkatkan kemampuan ASN menyusun naskah akademik, harmonisasi regulasi, dan teknik legislative drafting", "JF Perancang PUU, JF Analis Legislatif, ASN Pendukung Legislasi", "FORMAL", "PELATIHAN", "Kementerian Hukum, Perguruan Tinggi Hukum (Diklat Legislative Drafting)", {"2025": 15, "2026": 15, "2027": 15, "2028": 15, "2029": 15}, 350000000),
                                ("Coaching penyusunan RUU dan peer review naskah akademik", "JF Perancang PUU, JF Analis Legislatif", "SOCIAL", "COACHING", "Praktisi Legislasi, Senior Drafter", {"2025": 10, "2026": 10, "2027": 15, "2028": 15, "2029": 15}, 10000000),
                                ("Penugasan langsung penyusunan RUU prioritas dan naskah akademik", "JF Perancang PUU, ASN Pendukung Legislasi", "EXPERIENTIAL", "SQUAD_TEAM", "Unit Legislasi dan AKD (Internal Unit Kerja)", {"2025": 15, "2026": 20, "2027": 20, "2028": 20, "2029": 20}, 0),
                            ],
                        },
                        {
                            "comp": comp_map["TEK-ASP-01"],
                            "name": "Pengelolaan aspirasi daerah",
                            "type": "TEKNIS",
                            "target": "ASN Kantor Daerah, ASN Bidang Persidangan dan Aspirasi, Analis Kebijakan, Analis Legislasi",
                            "aspect": "KETERAMPILAN_PERILAKU",
                            "method": "FORMAL",
                            "programs": [
                                ("Meningkatkan kemampuan menghimpun, mengelola, dan menganalisis aspirasi masyarakat & daerah secara sistematis", "ASN Kantor Daerah, ASN Persidangan & Aspirasi, Analis Kebijakan", "FORMAL", "PELATIHAN", "BAPPENAS, Kemendagri, Perguruan Tinggi", {"2025": 20, "2026": 25, "2027": 25, "2028": 25, "2029": 25}, 50000000),
                                ("Sharing session dan community of practice pengelolaan aspirasi antar kantor daerah", "ASN Kantor Daerah, Analis Kebijakan", "SOCIAL", "KOMUNITAS_KEPAKARAN", "Kantor Daerah dan Internal Expert", {"2025": 15, "2026": 15, "2027": 20, "2028": 20, "2029": 20}, 7500000),
                                ("Penugasan lapangan dan integrasi data aspirasi berbasis wilayah", "ASN Kantor Daerah, ASN Bidang Aspirasi", "EXPERIENTIAL", "BIMBINGAN_TEMPAT_KERJA", "Kantor Daerah dan Puskadaran (Internal Unit Kerja)", {"2025": 20, "2026": 25, "2027": 25, "2028": 25, "2029": 25}, 0),
                            ],
                        },
                        {
                            "comp": comp_map["TEK-KOM-01"],
                            "name": "Komunikasi kelembagaan",
                            "type": "TEKNIS",
                            "target": "ASN Humas dan Protokol, PPID, ASN Kantor Daerah",
                            "aspect": "KETERAMPILAN_PERILAKU",
                            "method": "FORMAL",
                            "programs": [
                                ("Meningkatkan kapasitas ASN mengelola komunikasi publik, media handling, dan hubungan kelembagaan strategis", "ASN Humas & Protokol, ASN Sekretariat AKD, PPID", "FORMAL", "PELATIHAN", "Kementerian Komunikasi dan Digital, Lembaga Komunikasi", {"2025": 15, "2026": 20, "2027": 20, "2028": 20, "2029": 20}, 40000000),
                                ("Mentoring komunikasi strategis dan media engagement", "ASN Humas & Protokol, PPID", "SOCIAL", "MENTORING", "Praktisi Media dan Komunikasi", {"2025": 10, "2026": 10, "2027": 10, "2028": 10, "2029": 10}, 10000000),
                                ("Simulasi konferensi pers dan penanganan isu strategis kelembagaan", "ASN Humas & Protokol, ASN Sekretariat AKD", "EXPERIENTIAL", "BIMBINGAN_TEMPAT_KERJA", "Unit Humas Setjen DPD RI (Internal Unit Kerja)", {"2025": 15, "2026": 15, "2027": 15, "2028": 15, "2029": 15}, 0),
                            ],
                        },
                        {
                            "comp": comp_map["MAN-STR-01"],
                            "name": "Strategic thinking & problem solving",
                            "type": "MANAJERIAL",
                            "target": "Pejabat Administrator, JF Ahli Muda/Madya, Talent Pool",
                            "aspect": "KETERAMPILAN_PERILAKU",
                            "method": "FORMAL",
                            "programs": [
                                ("Mengembangkan kemampuan berpikir strategis dan pemecahan masalah kompleks berbasis evidence", "Pejabat Administrator, JF Ahli Muda/Madya, Talent Pool", "FORMAL", "PELATIHAN", "LAN RI, Perguruan Tinggi (Executive Course & Strategic Policy Analysis)", {"2025": 10, "2026": 15, "2027": 15, "2028": 15, "2029": 15}, 60000000),
                                ("Coaching dan peer learning lintas unit untuk penyelesaian isu strategis", "Pejabat Administrator, JF Ahli Muda/Madya", "SOCIAL", "COACHING", "Pimpinan Internal dan Coach Profesional", {"2025": 10, "2026": 10, "2027": 15, "2028": 15, "2029": 15}, 12500000),
                                ("Action learning project dan penugasan lintas fungsi", "Pejabat Administrator, Talent Pool", "EXPERIENTIAL", "SQUAD_TEAM", "Seluruh Unit Kerja Terkait", {"2025": 10, "2026": 15, "2027": 15, "2028": 15, "2029": 15}, 0),
                            ],
                        },
                    ],
                },
                {
                    "iku": ss_2027_map["SS-02"],
                    "title": "Meningkatnya kualitas pengawasan atas pelaksanaan UU dan peraturan perundang-undangan lainnya",
                    "scope": "INSTANSI",
                    "unit": deputi_persidangan,
                    "is_coe": True,
                    "learning_problem": (
                        "• Belum optimalnya integrasi data hasil pengawasan dari daerah.\n"
                        "• Monitoring pelaksanaan UU dan kebijakan pemerintah belum berbasis data yang kuat.\n"
                        "• Hasil pengawasan belum terhubung secara sistematis dengan rekomendasi kebijakan.\n"
                        "• Keterbatasan kapasitas analisis isu strategis nasional/daerah dan pemanfaatan dashboard monitoring pengawasan."
                    ),
                    "needs": [
                        {
                            "comp": comp_map["TEK-DAT-01"],
                            "name": "Data analytics dan visualisasi data pengawasan",
                            "type": "TEKNIS",
                            "target": "Pranata Komputer, JF Analis Legislatif, Analis Pemantauan PUU, Perencana, Analis Kebijakan, Pejabat Struktural",
                            "aspect": "KETERAMPILAN_PERILAKU",
                            "method": "FORMAL",
                            "programs": [
                                ("Meningkatkan kemampuan mengolah, menganalisis, dan menginterpretasikan data sebagai dasar pengambilan keputusan", "Pranata Komputer, JF Analis Legislatif, Perencana, Analis Kebijakan, Pejabat Struktural", "FORMAL", "PELATIHAN", "Kementerian Komunikasi dan Digital, Perguruan Tinggi, Vendor Teknologi", {"2025": 30, "2026": 40, "2027": 40, "2028": 50, "2029": 50}, 100000000),
                                ("Community of practice data analytics dan mentoring teknis", "Pranata Komputer, Analis Kebijakan, Perencana", "SOCIAL", "KOMUNITAS_KEPAKARAN", "Internal Expert dan Praktisi Data", {"2025": 15, "2026": 20, "2027": 20, "2028": 20, "2029": 20}, 15000000),
                                ("Pengembangan dashboard dan analisis data pengawasan unit kerja", "Pranata Komputer, Analis Pemantauan PUU", "EXPERIENTIAL", "SQUAD_TEAM", "Unit Data dan Informasi / Internal Unit", {"2025": 20, "2026": 20, "2027": 25, "2028": 25, "2029": 25}, 0),
                            ],
                        },
                        {
                            "comp": comp_map["TEK-EPR-01"],
                            "name": "Pemanfaatan sistem digital persidangan (e-Parliament)",
                            "type": "TEKNIS",
                            "target": "Pranata Komputer, ASN di Lingkungan Persidangan dan Dukungan AKD",
                            "aspect": "KETERAMPILAN_PERILAKU",
                            "method": "FORMAL",
                            "programs": [
                                ("Meningkatkan kemampuan mendukung proses persidangan berbasis elektronik secara profesional dan efektif", "Pranata Komputer, ASN Persidangan dan Dukungan AKD", "FORMAL", "PELATIHAN", "Unit TI, Vendor Sistem Persidangan", {"2025": 40, "2026": 50, "2027": 50, "2028": 50, "2029": 50}, 80000000),
                                ("Coaching dan simulasi penggunaan sistem persidangan digital", "ASN Persidangan dan Dukungan AKD", "SOCIAL", "COACHING", "Internal Expert dan Administrator Sistem", {"2025": 20, "2026": 20, "2027": 20, "2028": 20, "2029": 20}, 10000000),
                                ("Simulasi dan implementasi persidangan digital pada agenda AKD", "ASN Persidangan dan TI", "EXPERIENTIAL", "BIMBINGAN_TEMPAT_KERJA", "Unit Persidangan dan TI (Internal Unit Kerja)", {"2025": 30, "2026": 40, "2027": 40, "2028": 40, "2029": 40}, 0),
                            ],
                        },
                    ],
                },
                {
                    "iku": ss_2027_map["SS-03"],
                    "title": "Terwujudnya tata kelola Dewan Perwakilan Daerah Republik Indonesia yang efektif",
                    "scope": "KEDUANYA",
                    "unit": deputi_administrasi,
                    "is_coe": False,
                    "learning_problem": (
                        "• Belum optimalnya budaya kerja berbasis kinerja dan kolaborasi (masih adanya silo mentality).\n"
                        "• Transformasi digital organisasi belum merata di seluruh unit kerja dan pengambilan keputusan belum sepenuhnya berbasis data.\n"
                        "• Kesenjangan kompetensi integritas, kerja sama, dan pengembangan orang lain masih perlu diperkuat.\n"
                        "• Belum optimalnya implementasi manajemen talenta dan succession planning."
                    ),
                    "needs": [
                        {
                            "comp": comp_map["GEN-DIG-01"],
                            "name": "Literasi digital",
                            "type": "GENERIC",
                            "target": "Seluruh ASN Setjen DPD RI",
                            "aspect": "PENGETAHUAN",
                            "method": "FORMAL",
                            "programs": [
                                ("Meningkatkan pemahaman dasar ASN dalam penggunaan teknologi digital secara efektif, aman, dan produktif", "Seluruh ASN", "FORMAL", "E_LEARNING", "Kementerian Komunikasi dan Digital, LMS ASN Unggul, Unit TI Internal", {"2025": 150, "2026": 150, "2027": 150, "2028": 150, "2029": 150}, 75000000),
                                ("Sharing session dan coaching penggunaan aplikasi kerja digital", "Seluruh ASN", "SOCIAL", "COACHING", "Internal Expert dan Mentor Digital", {"2025": 50, "2026": 50, "2027": 50, "2028": 50, "2029": 50}, 10000000),
                                ("Implementasi penggunaan aplikasi digital dalam proses kerja harian", "Seluruh ASN", "EXPERIENTIAL", "BIMBINGAN_TEMPAT_KERJA", "Unit TI / Internal Unit Kerja", {"2025": 100, "2026": 100, "2027": 100, "2028": 100, "2029": 100}, 0),
                            ],
                        },
                        {
                            "comp": comp_map["GEN-SIS-01"],
                            "name": "Pemanfaatan sistem informasi internal dan e-Office",
                            "type": "GENERIC",
                            "target": "Seluruh ASN Pengguna Sistem",
                            "aspect": "KETERAMPILAN_PERILAKU",
                            "method": "FORMAL",
                            "programs": [
                                ("Meningkatkan kemampuan ASN mengoperasikan dan mengoptimalkan sistem informasi internal organisasi", "Seluruh ASN Pengguna Sistem", "FORMAL", "PELATIHAN", "Unit TI Setjen DPD RI", {"2025": 100, "2026": 100, "2027": 100, "2028": 100, "2029": 100}, 40000000),
                                ("Klinik konsultasi dan pendampingan penggunaan sistem internal", "Seluruh ASN Pengguna Sistem", "SOCIAL", "COACHING", "Helpdesk Internal dan Mentor Digital", {"2025": 40, "2026": 40, "2027": 40, "2028": 40, "2029": 40}, 7500000),
                                ("Implementasi penggunaan sistem pada proses bisnis unit kerja", "Seluruh ASN Pengguna Sistem", "EXPERIENTIAL", "BIMBINGAN_TEMPAT_KERJA", "Unit Kerja / Internal", {"2025": 100, "2026": 100, "2027": 100, "2028": 100, "2029": 100}, 0),
                            ],
                        },
                        {
                            "comp": comp_map["TEK-DAT-02"],
                            "name": "Manajemen data & informasi (Data Governance & Knowledge Management)",
                            "type": "TEKNIS",
                            "target": "Pranata Komputer, Pejabat Struktural, JF Terkait Data dan Perencanaan",
                            "aspect": "PENGETAHUAN",
                            "method": "FORMAL",
                            "programs": [
                                ("Meningkatkan kapasitas ASN mengelola data secara terstruktur, terintegrasi, dan berkualitas sebagai aset organisasi", "Pranata Komputer, Pejabat Struktural, JF Data & Perencanaan", "FORMAL", "PELATIHAN", "Perguruan Tinggi, Kementerian Komunikasi dan Digital", {"2025": 20, "2026": 25, "2027": 25, "2028": 25, "2029": 25}, 60000000),
                                ("Forum berbagi praktik baik pengelolaan data dan pengetahuan", "Pranata Komputer, JF Data & Perencanaan", "SOCIAL", "KOMUNITAS_KEPAKARAN", "Internal Expert dan Praktisi Data", {"2025": 10, "2026": 15, "2027": 15, "2028": 15, "2029": 15}, 10000000),
                                ("Penugasan integrasi data dan pengembangan knowledge repository", "Pranata Komputer, JF Data & Perencanaan", "EXPERIENTIAL", "SQUAD_TEAM", "Unit Data dan Informasi (Internal Unit Kerja)", {"2025": 15, "2026": 15, "2027": 20, "2028": 20, "2029": 20}, 0),
                            ],
                        },
                        {
                            "comp": comp_map["GEN-DIG-02"],
                            "name": "Digital mindset",
                            "type": "GENERIC",
                            "target": "Seluruh ASN (Prioritas Pejabat dan Talent Pool)",
                            "aspect": "KETERAMPILAN_PERILAKU",
                            "method": "FORMAL",
                            "programs": [
                                ("Mendorong perubahan pola pikir ASN agar adaptif, inovatif, dan terbuka terhadap pemanfaatan teknologi", "Seluruh ASN (Prioritas Pejabat dan Talent Pool)", "FORMAL", "WORKSHOP_LOKAKARYA", "LAN RI, Kementerian Komunikasi dan Digital", {"2025": 50, "2026": 50, "2027": 75, "2028": 75, "2029": 75}, 50000000),
                                ("Sharing session transformasi digital dan innovation talk", "Seluruh ASN, Talent Pool", "SOCIAL", "KOMUNITAS_KEPAKARAN", "Praktisi Transformasi Digital", {"2025": 25, "2026": 25, "2027": 25, "2028": 25, "2029": 25}, 12500000),
                                ("Action learning project inovasi digital unit kerja", "Pejabat dan Talent Pool", "EXPERIENTIAL", "SQUAD_TEAM", "Seluruh Unit Kerja", {"2025": 20, "2026": 20, "2027": 25, "2028": 25, "2029": 25}, 0),
                            ],
                        },
                        {
                            "comp": comp_map["MAN-KEP-01"],
                            "name": "Kepemimpinan dan Manajemen Talenta",
                            "type": "MANAJERIAL",
                            "target": "Pejabat Pengawas, Administrator, JPT, Talent Pool",
                            "aspect": "KETERAMPILAN_PERILAKU",
                            "method": "FORMAL",
                            "programs": [
                                ("Membangun pemimpin yang adaptif, kolaboratif, dan mampu mengelola talenta organisasi", "Pejabat Pengawas, Administrator, JPT, Talent Pool", "FORMAL", "PELATIHAN", "LAN RI, BKN", {"2025": 20, "2026": 20, "2027": 25, "2028": 25, "2029": 25}, 90000000),
                                ("Coaching, mentoring, dan leadership sharing", "Pejabat Pengawas, Administrator, JPT, Talent Pool", "SOCIAL", "MENTORING", "Pimpinan Internal dan Coach Profesional", {"2025": 15, "2026": 15, "2027": 20, "2028": 20, "2029": 20}, 20000000),
                                ("Penugasan project leader lintas sektor", "Pejabat Administrator, Talent Pool", "EXPERIENTIAL", "SQUAD_TEAM", "Seluruh Unit Strategis", {"2025": 10, "2026": 15, "2027": 15, "2028": 15, "2029": 15}, 0),
                            ],
                        },
                        {
                            "comp": comp_map["SOS-BUD-01"],
                            "name": "Integritas dan Kolaborasi",
                            "type": "SOSIO_KULTURAL",
                            "target": "Seluruh ASN Setjen DPD RI",
                            "aspect": "KETERAMPILAN_PERILAKU",
                            "method": "FORMAL",
                            "programs": [
                                ("Membangun budaya organisasi yang kolaboratif dan berbasis pembelajaran berkelanjutan", "Seluruh ASN", "FORMAL", "WORKSHOP_LOKAKARYA", "LAN RI, Konsultan SDM", {"2025": 50, "2026": 50, "2027": 75, "2028": 75, "2029": 75}, 45000000),
                            ],
                        },
                    ],
                },
            ]

            for m_spec in mandates_spec:
                mandate = StrategicMandate.objects.create(
                    hcdp_period=hcdp,
                    iku=m_spec["iku"],
                    mandate_title=m_spec["title"],
                    scope=m_spec["scope"],
                    responsible_unit=m_spec["unit"],
                    learning_problem=m_spec["learning_problem"],
                    is_center_of_excellence=m_spec["is_coe"],
                )
                for n_spec in m_spec["needs"]:
                    need = HCDPCompetencyNeed.objects.create(
                        mandate=mandate,
                        competency=n_spec["comp"],
                        competency_name=n_spec["name"],
                        competency_type=n_spec["type"],
                        target_participants=n_spec["target"],
                        development_aspect=n_spec["aspect"],
                        recommended_method=n_spec["method"],
                    )
                    for obj, tgt_p, method, pathway, provider, yr_targets, budget in n_spec["programs"]:
                        HCDPLearningProgram.objects.create(
                            competency_need=need,
                            learning_objective=obj,
                            target_participants=tgt_p,
                            method=method,
                            pathway=pathway,
                            content_provider=provider,
                            execution_level="STRATEGIS",
                            yearly_targets=yr_targets,
                            estimated_budget=Decimal(str(budget)),
                            is_verified_clo=True,
                            is_approved_ppk=True,
                        )

        # Pastikan Cakupan & Unit Mandat Form 1 selaras dengan Deputi Bidang Persidangan / Administrasi
        mandate_unit_map = {
            "SS-01": deputi_persidangan,
            "SS-02": deputi_persidangan,
            "SS-03": deputi_administrasi,
        }
        for mandate in hcdp.mandates.select_related("iku"):
            iku_code = mandate.iku.code if mandate.iku else ""
            target_unit = mandate_unit_map.get(iku_code)
            if target_unit and mandate.responsible_unit_id != target_unit.id:
                mandate.responsible_unit = target_unit
                mandate.save(update_fields=["responsible_unit", "updated_at"])

        # Sinkronkan penyesuaian sasaran/nama Kebutuhan Form 2-3 sesuai data resmi lms.dpd.go.id
        need_sync_map = {
            "TEK-ASP-01": {"target_participants": "ASN Kantor Daerah, ASN Bidang Persidangan dan Aspirasi, Analis Kebijakan, Analis Legislasi"},
            "TEK-KOM-01": {"target_participants": "ASN Humas dan Protokol, PPID, ASN Kantor Daerah"},
            "SOS-BUD-01": {"competency_name": "Integritas dan Kolaborasi"},
        }
        for code_key, updates in need_sync_map.items():
            HCDPCompetencyNeed.objects.filter(
                mandate__hcdp_period=hcdp,
                competency__code=code_key,
            ).update(**updates)

        # 3b. Pastikan 4 Kebutuhan Kompetensi Generik Nasional (SE Kepala LAN No. 9/2025)
        #     terdaftar idempoten di bawah Mandat SS-03 pada HCDP 2025-2029.
        mandate_ss03 = hcdp.mandates.filter(iku__code="SS-03").first() or hcdp.mandates.order_by("-id").first()
        if mandate_ss03:
            se_lan_needs_spec = [
                {
                    "comp": comp_map["GEN-INO-01"],
                    "name": "Adaptasi dan Inovasi (SE LAN 9/2025 — Target 6% ASN)",
                    "type": "GENERIC",
                    "target": "Seluruh ASN Setjen DPD RI (Minimal 6% ASN)",
                    "aspect": "KETERAMPILAN_PERILAKU",
                    "method": "FORMAL",
                    "programs": [
                        ("Meningkatkan kemampuan adaptasi dan inovasi proses kerja/layanan melalui Design Thinking", "Seluruh ASN Setjen DPD RI", "FORMAL", "WORKSHOP_LOKAKARYA", "LAN RI, Internal Expert Setjen DPD RI", {"2025": 40, "2026": 50, "2027": 60, "2028": 60, "2029": 60}, 35000000),
                        ("Proyek inovasi layanan unit kerja (Action Learning)", "Tim Inovasi Unit Kerja", "EXPERIENTIAL", "SQUAD_TEAM", "Seluruh Unit Kerja", {"2025": 25, "2026": 30, "2027": 35, "2028": 40, "2029": 40}, 0),
                    ],
                },
                {
                    "comp": comp_map["GEN-ENV-01"],
                    "name": "Praktik Ramah Lingkungan / Green Practices (SE LAN 9/2025 — Target 6% ASN)",
                    "type": "GENERIC",
                    "target": "Seluruh ASN Setjen DPD RI (Minimal 6% ASN)",
                    "aspect": "KETERAMPILAN_PERILAKU",
                    "method": "FORMAL",
                    "programs": [
                        ("Meningkatkan pemahaman dan penerapan kantor ramah lingkungan (paperless, efisiensi energi, green office)", "Seluruh ASN Setjen DPD RI", "FORMAL", "E_LEARNING", "LAN RI, Kementerian Lingkungan Hidup, Biro Umum", {"2025": 40, "2026": 50, "2027": 60, "2028": 60, "2029": 60}, 20000000),
                        ("Implementasi gerakan kantor hijau dan efisiensi sumber daya di unit kerja", "Seluruh Unit Kerja", "EXPERIENTIAL", "BIMBINGAN_TEMPAT_KERJA", "Biro Umum & Unit Kerja", {"2025": 30, "2026": 40, "2027": 50, "2028": 50, "2029": 50}, 0),
                    ],
                },
                {
                    "comp": comp_map["GEN-LAY-01"],
                    "name": "Layanan Unggul / Pelayanan Prima (SE LAN 9/2025 — Target 50% ASN)",
                    "type": "GENERIC",
                    "target": "Seluruh ASN Setjen DPD RI (Minimal 50% ASN)",
                    "aspect": "KETERAMPILAN_PERILAKU",
                    "method": "FORMAL",
                    "programs": [
                        ("Meningkatkan standar pelayanan prima bagi pemangku kepentingan internal, Anggota DPD RI, dan publik", "Seluruh ASN Setjen DPD RI", "FORMAL", "E_LEARNING", "LAN RI, KemenPANRB, LMS Setjen DPD RI", {"2025": 250, "2026": 300, "2027": 350, "2028": 350, "2029": 350}, 50000000),
                        ("Coaching standar layanan prima dan penanganan keluhan berbasis SLA", "ASN Layanan & Sekretariat AKD", "SOCIAL", "COACHING", "Biro Humas, Biro OKK, Internal Expert", {"2025": 50, "2026": 60, "2027": 75, "2028": 75, "2029": 75}, 10000000),
                    ],
                },
                {
                    "comp": comp_map["GEN-AKR-01"],
                    "name": "Anti Korupsi dan Penguatan Integritas (SE LAN 9/2025 — Target 50% ASN)",
                    "type": "GENERIC",
                    "target": "Seluruh ASN Setjen DPD RI (Minimal 50% ASN)",
                    "aspect": "PENGETAHUAN",
                    "method": "FORMAL",
                    "programs": [
                        ("Meningkatkan pemahaman pencegahan korupsi, pengendalian gratifikasi, dan budaya Zona Integritas", "Seluruh ASN Setjen DPD RI", "FORMAL", "E_LEARNING", "KPK (ACLC), LAN RI, Inspektorat Setjen DPD RI", {"2025": 250, "2026": 300, "2027": 350, "2028": 350, "2029": 350}, 45000000),
                        ("Sosialisasi dan pendampingan pengendalian gratifikasi serta manajemen risiko kecurangan", "Seluruh Unit Kerja", "SOCIAL", "KOMUNITAS_KEPAKARAN", "Inspektorat Setjen DPD RI", {"2025": 60, "2026": 75, "2027": 80, "2028": 80, "2029": 80}, 10000000),
                    ],
                },
            ]
            for n_spec in se_lan_needs_spec:
                if not HCDPCompetencyNeed.objects.filter(
                    mandate__hcdp_period=hcdp,
                    competency=n_spec["comp"],
                ).exists():
                    need = HCDPCompetencyNeed.objects.create(
                        mandate=mandate_ss03,
                        competency=n_spec["comp"],
                        competency_name=n_spec["name"],
                        competency_type=n_spec["type"],
                        target_participants=n_spec["target"],
                        development_aspect=n_spec["aspect"],
                        recommended_method=n_spec["method"],
                    )
                    for obj, tgt_p, method, pathway, provider, yr_targets, budget in n_spec["programs"]:
                        HCDPLearningProgram.objects.create(
                            competency_need=need,
                            learning_objective=obj,
                            target_participants=tgt_p,
                            method=method,
                            pathway=pathway,
                            content_provider=provider,
                            execution_level="STRATEGIS",
                            yearly_targets=yr_targets,
                            estimated_budget=Decimal(str(budget)),
                            is_verified_clo=True,
                            is_approved_ppk=True,
                        )

        # Pastikan Cakupan & Unit Mandat Form 1 selaras dengan Deputi Bidang Persidangan / Administrasi
        mandate_unit_map = {
            "SS-01": deputi_persidangan,
            "SS-02": deputi_persidangan,
            "SS-03": deputi_administrasi,
        }
        for mandate in hcdp.mandates.select_related("iku"):
            iku_code = mandate.iku.code if mandate.iku else ""
            target_unit = mandate_unit_map.get(iku_code)
            if target_unit and mandate.responsible_unit_id != target_unit.id:
                mandate.responsible_unit = target_unit
                mandate.save(update_fields=["responsible_unit", "updated_at"])

        # Sinkronkan penyesuaian sasaran/nama Kebutuhan Form 2-3 sesuai data resmi lms.dpd.go.id
        need_sync_map = {
            "TEK-ASP-01": {"target_participants": "ASN Kantor Daerah, ASN Bidang Persidangan dan Aspirasi, Analis Kebijakan, Analis Legislasi"},
            "TEK-KOM-01": {"target_participants": "ASN Humas dan Protokol, PPID, ASN Kantor Daerah"},
            "SOS-BUD-01": {"competency_name": "Integritas dan Kolaborasi"},
        }
        for code_key, updates in need_sync_map.items():
            HCDPCompetencyNeed.objects.filter(
                mandate__hcdp_period=hcdp,
                competency__code=code_key,
            ).update(**updates)

        # 4. Siklus IDP Tahunan 2026 (Arsip Manual / Referensi) & 2027 (aktif) terhubung ke HCDP 2025-2029
        IDPPeriod.objects.update_or_create(
            year=2026,
            defaults={
                "title": "Siklus IDP ASN Setjen DPD RI Tahun 2026 (Manual / Referensi HCDP 2025-2029)",
                "hcdp_period": hcdp,
                "submission_start": date(2026, 1, 5),
                "submission_end": date(2026, 3, 31),
                "is_active": False,
            },
        )
        IDPPeriod.objects.update_or_create(
            year=2027,
            defaults={
                "title": "Siklus IDP ASN Setjen DPD RI Tahun 2027",
                "hcdp_period": hcdp,
                "submission_start": date(2027, 1, 4),
                "submission_end": date(2027, 3, 31),
                "priority_direction": (
                    "Arah Pembelajaran HCDP 2027 (Persesjen HCDP): "
                    "(1) Penguatan Core Business Kelembagaan (Analisis Legislasi, Legislative Drafting, Pengelolaan ASMASDA, Komunikasi Kelembagaan), "
                    "(2) Transformasi Digital & Data (Literasi Digital, Data Analytics, e-Parliament, Manajemen Data, Digital Mindset), "
                    "(3) Kepemimpinan Adaptif & Manajemen Talenta, serta "
                    "(4) Budaya Belajar Berkelanjutan & Kolaborasi."
                ),
                "is_active": True,
            },
        )

        # 5. Penautan otomatis Kursus LMS & Topik Forum eksisting ke Program HCDP 2025-2029
        #    (Catatan: Seeder tidak membuat kursus baru; program tanpa kursus otomatis masuk Backlog Gap Kursus.)
        course_berakhlak = Course.objects.filter(platform_status="Published", title__icontains="BerAKHLAK").order_by("-id").first()
        course_integritas = Course.objects.filter(platform_status="Published", title__icontains="Berintegritas").order_by("-id").first()
        course_design_thinking = Course.objects.filter(platform_status="Published", title__icontains="Design Thinking").order_by("-id").first()
        course_green = Course.objects.filter(
            platform_status="Published",
            title__iregex=r"(ramah lingkungan|green|keberlanjutan|paperless)",
        ).order_by("-id").first()
        forum_risalah = ForumTopic.objects.filter(title__icontains="Risalah").first()
        forum_siber = ForumTopic.objects.filter(title__icontains="Keamanan Siber").first()

        linked_courses_count = 0
        linked_forums_count = 0
        for prog in HCDPLearningProgram.objects.filter(competency_need__mandate__hcdp_period=hcdp).select_related("competency_need__competency"):
            comp_code = prog.competency_need.competency.code if prog.competency_need.competency else ""
            updated_fields = []
            if not prog.linked_course:
                if comp_code == "SOS-BUD-01" and (course_berakhlak or course_integritas):
                    prog.linked_course = course_berakhlak or course_integritas
                    updated_fields.append("linked_course")
                elif comp_code in ("GEN-DIG-02", "MAN-STR-01", "GEN-INO-01") and prog.method == "FORMAL" and course_design_thinking:
                    prog.linked_course = course_design_thinking
                    updated_fields.append("linked_course")
                elif comp_code in ("GEN-DIG-01", "GEN-AKR-01") and prog.method == "FORMAL" and course_integritas:
                    prog.linked_course = course_integritas
                    updated_fields.append("linked_course")
                elif comp_code == "GEN-LAY-01" and prog.method == "FORMAL" and course_berakhlak:
                    prog.linked_course = course_berakhlak
                    updated_fields.append("linked_course")
                elif comp_code == "GEN-ENV-01" and prog.method == "FORMAL" and course_green:
                    prog.linked_course = course_green
                    updated_fields.append("linked_course")

            if not prog.linked_forum_topic and prog.method in ("SOCIAL", "EXPERIENTIAL"):
                if comp_code == "TEK-EPR-01" and forum_risalah:
                    prog.linked_forum_topic = forum_risalah
                    updated_fields.append("linked_forum_topic")
                elif comp_code == "GEN-DIG-01" and forum_siber:
                    prog.linked_forum_topic = forum_siber
                    updated_fields.append("linked_forum_topic")

            if updated_fields:
                prog.save(update_fields=updated_fields)
                if "linked_course" in updated_fields:
                    linked_courses_count += 1
                if "linked_forum_topic" in updated_fields:
                    linked_forums_count += 1

        # 6. Kurikulum Wajib Kompetensi Generik Nasional (SE Kepala LAN No. 9/K.1/HKM.02.2/2025)
        se_lan_curriculum, _ = CorpuMandatoryCurriculum.objects.update_or_create(
            code="SE_LAN_9_2025_GENERIK",
            defaults={
                "title": "Paket Kurikulum Wajib Kompetensi Generik Nasional (SE Kepala LAN No. 9/2025)",
                "audience": "Seluruh ASN Setjen DPD RI (Target 50% Digital/Layanan/Anti Korupsi & 6% Inovasi/Green)",
                "target_jp": 20,
                "description": (
                    "Pemenuhan 5 arah pembelajaran ASN nasional sesuai SE Kepala LAN No. 9/K.1/HKM.02.2/2025: "
                    "Literasi Digital (50%), Adaptasi & Inovasi (6%), Praktik Ramah Lingkungan (6%), "
                    "Layanan Unggul/Prima (50%), dan Anti Korupsi (50%)."
                ),
                "display_order": 4,
                "is_active": True,
            },
        )
        se_lan_courses = [c for c in (course_design_thinking, course_berakhlak, course_integritas, course_green) if c]
        if se_lan_courses:
            se_lan_curriculum.courses.set(se_lan_courses)

        # 7. Sinkronisasi relasi terstruktur target_rumpuns pada seluruh Kamus Kompetensi
        from corpu.views import CompetencyDictionaryViewSet, _ensure_default_rumpuns
        _ensure_default_rumpuns()
        for comp in CompetencyDictionary.objects.all():
            CompetencyDictionaryViewSet._sync_structured_targets(comp)

        self.stdout.write(
            self.style.SUCCESS(
                f"Seeding resmi selesai: "
                f"{CompetencyDictionary.objects.count()} Kamus Kompetensi, "
                f"{UnitIKU.objects.count()} IKU/Renstra, "
                f"{StrategicMandate.objects.count()} Mandat HCDP, "
                f"{HCDPCompetencyNeed.objects.count()} Kebutuhan Kompetensi, "
                f"{HCDPLearningProgram.objects.count()} Program Pembelajaran HCDP "
                f"(Tautan baru: {linked_courses_count} kursus LMS, {linked_forums_count} topik forum)."
            )
        )
