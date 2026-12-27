from django.core.management.base import BaseCommand
from api.models import MantaTypeWord


CORPU_VOCABULARY = [
    # Wave 1: Easy (3-4 huruf)
    ("IDP", "easy", "Individual Development Plan: rencana pengembangan kompetensi tahunan pegawai ASN."),
    ("RAP", "easy", "Rencana Aksi Pembelajaran tingkat unit kerja hasil konsolidasi IDP pegawai."),
    ("HCDP", "easy", "Human Capital Development Plan: rencana pengembangan kompetensi tingkat instansi."),
    ("IKU", "easy", "Indikator Kinerja Utama unit kerja dan instansi sebagai acuan sasaran belajar."),
    ("IKK", "easy", "Indeks Kesenjangan Kompetensi antara kondisi pegawai saat ini dan SKJ jabatan."),
    ("SKJ", "easy", "Standar Kompetensi Jabatan sesuai Persesjen DPD RI No. 5 Tahun 2023."),
    ("SKP", "easy", "Sasaran Kinerja Pegawai tahunan tempat menuangkan target pengembangan kompetensi."),
    ("RHK", "easy", "Rencana Hasil Kerja utama pada e-Kinerja BKN hasil cascading IDP."),
    ("RPL", "easy", "Rekognisi Pembelajaran Lampau: pengakuan sertifikat eksternal menjadi JP sah."),
    ("CLO", "easy", "Chief Learning Officer: pejabat pengelola Corpu pemberi pengesahan akhir IDP."),
    ("PPK", "easy", "Pejabat Pembina Kepegawaian pemberi penetapan akhir dokumen HCDP instansi."),
    ("GAP", "easy", "Kesenjangan kompetensi antara profil kemampuan pegawai dan standar jabatan."),

    # Wave 2-3: Medium (5-7 huruf)
    ("CORPU", "medium", "Corporate University: sistem pembelajaran terintegrasi untuk strategi instansi."),
    ("RUMPUN", "medium", "Pengelompokan 7 bidang keahlian jabatan ASN Setjen DPD RI untuk telaah IDP."),
    ("FORMAL", "medium", "Pembelajaran terstruktur (10%) seperti diklat, kursus LMS, seminar, atau studi."),
    ("SOSIAL", "medium", "Pembelajaran kolaboratif (20%) melalui coaching, mentoring, dan Community of Practice."),
    ("MENTOR", "medium", "Pendamping berpengalaman yang membimbing pengembangan karier dan keahlian ASN."),
    ("COACH", "medium", "Pembimbing dialog kinerja untuk menggali solusi dan penguatan kompetensi pegawai."),
    ("TALENTA", "medium", "Pegawai ASN potensial yang dikelola melalui pemetaan kompetensi dan IDP terarah."),
    ("KINERJA", "medium", "Capaian kerja individu dan unit yang ditingkatkan melalui program Corpu."),
    ("REENTRY", "medium", "Program penempatan kembali dan diseminasi ilmu bagi alumni tugas belajar S2/S3."),
    ("ATASAN", "medium", "Pejabat penilai langsung pelaksana Dialog Kinerja dan evaluasi L3–L4 triwulanan."),
    ("USULAN", "medium", "Daftar rencana belajar pada Bagian C IDP sebelum diverifikasi berjenjang."),
    ("PAGU", "medium", "Batas alokasi anggaran program pembelajaran HCDP dalam periode rencana."),
    ("SERAPAN", "medium", "Realisasi penggunaan anggaran program pembelajaran terhadap pagu tahunan."),

    # Wave 4+: Hard (8+ huruf)
    ("KIRKPATRICK", "hard", "Model evaluasi pelatihan 4 tingkat: Reaction, Learning, Behavior, dan Result."),
    ("EXPERIENTIAL", "hard", "Pembelajaran berbasis pengalaman kerja (70%) seperti magang, squad, dan detasering."),
    ("CASCADING", "hard", "Penyelarasan target pengembangan kompetensi IDP ke dalam butir RHK SKP pegawai."),
    ("KOMPETENSI", "hard", "Pengetahuan, keterampilan, dan sikap perilaku kerja yang dipersyaratkan jabatan."),
    ("DISEMINASI", "hard", "Berbagi pengetahuan dan praktik baik kepada rekan kerja pasca pelatihan/studi."),
    ("PORTFOLIO", "hard", "Kumpulan bukti nyata karya, laporan, dan sertifikat hasil pengembangan diri ASN."),
    ("EKSEKUTIF", "hard", "Dashboard pemantauan pimpinan atas kepatuhan 20 JP, IKK, anggaran, dan audit trail."),
    ("EVALUASI", "hard", "Penilaian kesesuaian penyelenggaraan, desain, serta dampak program pasca-belajar."),
    ("VERIFIKASI", "hard", "Pemeriksaan substansi butir IDP dan bukti RPL oleh Kelompok Keahlian dan CLO."),
    ("PENGESAHAN", "hard", "Persetujuan resmi akhir oleh CLO atau PPK agar dokumen IDP/HCDP berlaku sah."),
    ("REKOMENDASI", "hard", "Saran program belajar yang diturunkan otomatis dari SKJ jabatan dan matriks HCDP."),
    ("TRANSFORMASI", "hard", "Perubahan kapabilitas digital dan budaya belajar berkelanjutan di Setjen DPD RI."),
    ("KEAHLIAN", "hard", "Tim fungsional dan pakar bidang (Kelompok Keahlian) penelaah substansi IDP."),
    ("AKREDITASI", "hard", "Penjaminan mutu lembaga dan program pelatihan agar jam pelajaran diakui resmi."),
    ("EKSPOSUR", "hard", "Paparan pengalaman langsung lintas unit atau instansi untuk memperluas wawasan ASN."),
]


class Command(BaseCommand):
    help = "Mengisi (idempotent) Bank Kosakata MantaType bertema ASN Corpu, IDP, RAP, dan HCDP."

    def handle(self, *args, **options):
        created_count = 0
        updated_count = 0
        for word, diff, meaning in CORPU_VOCABULARY:
            obj, created = MantaTypeWord.objects.get_or_create(
                word=word.upper(),
                defaults={
                    "difficulty": diff,
                    "category": "corpu",
                    "meaning": meaning,
                    "is_active": True,
                },
            )
            if created:
                created_count += 1
            else:
                changed = False
                if obj.category != "corpu" and not obj.meaning:
                    obj.category = "corpu"
                    changed = True
                if not obj.meaning:
                    obj.meaning = meaning
                    changed = True
                if changed:
                    obj.save(update_fields=["category", "meaning", "updated_at"])
                    updated_count += 1
        self.stdout.write(
            self.style.SUCCESS(
                f"Bank Kosakata Corpu MantaType selesai: {created_count} ditambahkan, {updated_count} diperbarui (total katalog Corpu: {len(CORPU_VOCABULARY)})."
            )
        )
