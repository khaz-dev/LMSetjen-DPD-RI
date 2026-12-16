from unittest.mock import patch
from django.test import SimpleTestCase
from api.simantap_service import (
    GROUP_MANAJERIAL_SOSKUL,
    GROUP_POTENSI_TALENTA,
    build_competency_gap_report,
    resolve_jenjang_tier,
)


class SimantapServiceTests(SimpleTestCase):
    def test_resolve_jenjang_tier_mappings(self):
        self.assertEqual(resolve_jenjang_tier("JPT Madya"), "JPT_UTAMA_MADYA")
        self.assertEqual(resolve_jenjang_tier("JPT Utama"), "JPT_UTAMA_MADYA")
        self.assertEqual(resolve_jenjang_tier("JF Ahli Utama"), "JF_AHLI_UTAMA")
        self.assertEqual(resolve_jenjang_tier("JPT Pratama"), "JPT_PRATAMA_JF_MADYA")
        self.assertEqual(resolve_jenjang_tier("Ahli Madya"), "JPT_PRATAMA_JF_MADYA")
        self.assertEqual(resolve_jenjang_tier("Ahli Muda"), "ADMIN_JF_MUDA_PENYELIA")
        self.assertEqual(resolve_jenjang_tier("Administrator"), "ADMIN_JF_MUDA_PENYELIA")
        self.assertEqual(resolve_jenjang_tier("JF Penyelia"), "ADMIN_JF_MUDA_PENYELIA")
        self.assertEqual(resolve_jenjang_tier("Pengawas"), "PENGAWAS_JF_PERTAMA_MAHIR")
        self.assertEqual(resolve_jenjang_tier("Ahli Pertama"), "PENGAWAS_JF_PERTAMA_MAHIR")
        self.assertEqual(resolve_jenjang_tier("JF Mahir"), "PENGAWAS_JF_PERTAMA_MAHIR")
        self.assertEqual(resolve_jenjang_tier("JF Terampil"), "JF_TERAMPIL")
        self.assertEqual(resolve_jenjang_tier("Pelaksana"), "PELAKSANA_JF_PEMULA")
        self.assertEqual(resolve_jenjang_tier("JF Pemula"), "PELAKSANA_JF_PEMULA")
        self.assertIsNone(resolve_jenjang_tier(""))
        self.assertIsNone(resolve_jenjang_tier(None))

    @patch("api.simantap_service.get_simantap_pegawai_by_nip")
    @patch("api.simantap_service.get_simantap_indikators")
    def test_build_competency_gap_report_ahli_utama_and_talenta(self, mock_indikators, mock_pegawai):
        mock_indikators.return_value = {
            GROUP_MANAJERIAL_SOSKUL: [
                {"id": "int-id", "nama": "Integritas", "kode": "INT", "bobot": 2.0},
                {"id": "ks-id", "nama": "Kerja Sama", "kode": "KS", "bobot": 2.0},
                {"id": "pb-id", "nama": "Perekat Bangsa", "kode": "PB", "bobot": 2.0},
            ],
            GROUP_POTENSI_TALENTA: [
                {"id": "tal-1", "nama": "Kemampuan interpersonal", "kode": None, "bobot": 3.0},
                {"id": "tal-2", "nama": "Kesadaran diri", "kode": None, "bobot": 3.0},
            ],
        }
        mock_pegawai.return_value = {
            "nip": "196801051988031001",
            "jenis_jabatan": "Ahli Utama",
            "penilaian": {
                "int-id": {"nilai": 4},
                "ks-id": {"nilai": 4},
                "pb-id": {"nilai": 5},
                "tal-1": {"nilai": 3},
                "tal-2": {"nilai": 2},
            },
        }

        report = build_competency_gap_report("196801051988031001", asn_jenjang_jabatan="JF Ahli Utama")

        self.assertTrue(report["found_in_simantap"])
        self.assertEqual(report["standar_jenjang_label"], "JF Ahli Utama")
        self.assertEqual(report["summary"], {"total_aspek": 5, "dinilai": 5, "memenuhi": 3, "kurang": 2})

        man = {item["kode"]: item for item in report["manajerial_soskul"]}
        self.assertEqual(man["INT"]["standar_minimal"], 5.0)
        self.assertEqual(man["INT"]["gap"], -1.0)
        self.assertEqual(man["INT"]["status"], "kurang")
        self.assertEqual(man["KS"]["standar_minimal"], 4.0)
        self.assertEqual(man["KS"]["gap"], 0.0)
        self.assertEqual(man["KS"]["status"], "memenuhi")
        self.assertEqual(man["PB"]["standar_minimal"], 5.0)
        self.assertEqual(man["PB"]["status"], "memenuhi")

        tal = {item["id"]: item for item in report["potensi_talenta"]}
        self.assertEqual(tal["tal-1"]["standar_minimal"], 2.5)
        self.assertEqual(tal["tal-1"]["gap"], 0.5)
        self.assertEqual(tal["tal-1"]["status"], "memenuhi")
        self.assertEqual(tal["tal-2"]["standar_minimal"], 2.5)
        self.assertEqual(tal["tal-2"]["gap"], -0.5)
        self.assertEqual(tal["tal-2"]["status"], "kurang")

        # Simulate targeting JPT_UTAMA_MADYA from JF Ahli Utama
        sim_report = build_competency_gap_report(
            "196801051988031001",
            asn_jenjang_jabatan="JF Ahli Utama",
            target_jenjang="JPT_UTAMA_MADYA",
        )
        self.assertTrue(sim_report["is_target_simulation"])
        self.assertEqual(sim_report["standar_jenjang_label"], "JPT Utama / JPT Madya")
        sim_man = {item["kode"]: item for item in sim_report["manajerial_soskul"]}
        self.assertEqual(sim_man["KS"]["standar_minimal"], 5.0)
        self.assertEqual(sim_man["KS"]["gap"], -1.0)
        self.assertEqual(sim_man["KS"]["status"], "kurang")
        self.assertEqual(len(sim_report["jenjang_options"]), 7)
