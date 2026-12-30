import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import AdminHeader from '../partials/AdminHeader';
import Footer from '../partials/Footer';
import api from '../../utils/useAxios';
import Toast from '../plugin/Toast';
import { confirmAction } from '../../utils/confirmDialog';
import SearchableSelect from '../../components/Common/SearchableSelect';
import { ResponsiveContainer, PieChart, Pie, Cell, Tooltip, Legend } from 'recharts';
import { useRoles } from '../../utils/useRoles';
import {
    parsePriorityPoints,
    splitPriorityTextToEditor,
    rebuildPriorityDirection,
} from '../../utils/priorityPoints';
import '../student/StudentIDP.css';

const SCOPE_OPTIONS = [
    { value: 'INSTANSI', label: 'Mandat Instansi' },
    { value: 'NASIONAL', label: 'Mandat Nasional' },
    { value: 'KEDUANYA', label: 'Mandat Nasional & Instansi' },
];

const COMP_TYPE_OPTIONS = [
    { value: 'TEKNIS', label: 'Kompetensi Teknis' },
    { value: 'MANAJERIAL', label: 'Kompetensi Manajerial' },
    { value: 'SOSIO_KULTURAL', label: 'Kompetensi Sosial Kultural' },
    { value: 'CORE', label: 'Core Competency Instansi' },
    { value: 'GENERIC', label: 'Generic Competency' },
];

const ASPECT_OPTIONS = [
    { value: 'PENGETAHUAN', label: 'Tingkat Pengetahuan (cocok Formal / Social)' },
    { value: 'KETERAMPILAN_PERILAKU', label: 'Keterampilan / Perilaku (cocok Experiential / Social)' },
];

const METHOD_OPTIONS = [
    { value: 'FORMAL', label: 'Pembelajaran Formal (Formal Learning)' },
    { value: 'SOCIAL', label: 'Berbasis Lingkungan Sosial (Social Learning)' },
    { value: 'EXPERIENTIAL', label: 'Berbasis Pengalaman (Experiential Learning)' },
];

const PATHWAY_OPTIONS = [
    { value: 'PENDIDIKAN_BERJENJANG', label: 'Pendidikan Berjenjang (D1/S1/S2/S3)' },
    { value: 'PELATIHAN', label: 'Pelatihan (Kepemimpinan/Manajerial/Teknis/Fungsional/Soskul)' },
    { value: 'SEMINAR_KONFERENSI', label: 'Seminar / Konferensi / Sarasehan' },
    { value: 'WORKSHOP_LOKAKARYA', label: 'Workshop / Lokakarya' },
    { value: 'KURSUS', label: 'Kursus' },
    { value: 'PENATARAN', label: 'Penataran' },
    { value: 'BIMTEK', label: 'Bimbingan Teknis' },
    { value: 'SOSIALISASI', label: 'Sosialisasi' },
    { value: 'E_LEARNING', label: 'E-Learning' },
    { value: 'PELATIHAN_JARAK_JAUH', label: 'Pelatihan Jarak Jauh' },
    { value: 'COACHING', label: 'Coaching (Bundling / Independent)' },
    { value: 'MENTORING', label: 'Mentoring' },
    { value: 'KOMUNITAS_KEPAKARAN', label: 'Komunitas Belajar Berdasarkan Kepakaran' },
    { value: 'SQUAD_TEAM', label: 'Squad Team (Pokja / Tim Ad Hoc / Akselerasi / Lintas Unit atau Fungsi)' },
    { value: 'PATOK_BANDING', label: 'Patok Banding (Benchmarking / Studi Banding)' },
    { value: 'MAGANG', label: 'Magang' },
    { value: 'DETASERING', label: 'Detasering (Secondment / Penempatan atau Penugasan Sementara)' },
    { value: 'PERTUKARAN_ASN', label: 'Pertukaran ASN' },
    { value: 'BIMBINGAN_TEMPAT_KERJA', label: 'Bimbingan di Tempat Kerja' },
    { value: 'KOMUNITAS_PROBLEM_SOLVING', label: 'Komunitas Belajar (Problem Solving)' },
    { value: 'OUTBOUND', label: 'Pembelajaran Alam Terbuka (Outbound)' },
    { value: 'RPL', label: 'Rekognisi Pembelajaran Lampau (RPL)' },
];

const EXEC_LEVEL_OPTIONS = [
    { value: 'STRATEGIS', label: 'Level Strategis (Instansi)' },
    { value: 'OPERASIONAL', label: 'Level Operasional (Lintas Unit)' },
    { value: 'TEKNIS', label: 'Level Teknis (Unit Organisasi)' },
];

const formatRupiah = (val) => {
    const num = Number(val || 0);
    return new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(num);
};

const NEED_TEMPLATES = [
    {
        id: 'gap_teknis',
        label: 'Contoh Gap Teknis (Formal)',
        competency_name: 'Analisis Legislasi & Penyusunan Naskah Akademik RUU',
        competency_type: 'TEKNIS',
        recommended_method: 'FORMAL',
        target_participants: 'JF Analis Legislatif, Perancang PUU Ahli Pertama & Muda',
        development_aspect: 'PENGETAHUAN',
        gap_description: '- Penguasaan teknik regulatory impact assessment (RIA) dan analisis evidence masih bervariasi.\n- Perlu pemutakhiran metodologi harmonisasi RUU sesuai UU 12/2011.',
    },
    {
        id: 'gap_social',
        label: 'Contoh Gap Kepemimpinan (Social)',
        competency_name: 'Kepemimpinan Adaptif, Coaching & Manajemen Talenta',
        competency_type: 'MANAJERIAL',
        recommended_method: 'SOCIAL',
        target_participants: 'Pejabat Pengawas, Pejabat Administrator, & Talent Pool',
        development_aspect: 'KETERAMPILAN_PERILAKU',
        gap_description: '- Praktik dialog kinerja rutin dan coaching bawahan belum berjalan seragam antarbiro.\n- Perlu penguatan keterampilan mentoring kader suksesi di unit kerja.',
    },
    {
        id: 'gap_exp',
        label: 'Contoh Gap Digital/ASMASDA (Experiential)',
        competency_name: 'Pengelolaan Aspirasi Daerah (ASMASDA) & Analitik Data Pengawasan',
        competency_type: 'TEKNIS',
        recommended_method: 'EXPERIENTIAL',
        target_participants: 'ASN Kantor Daerah, Pranata Komputer, & Analis Kebijakan',
        development_aspect: 'KETERAMPILAN_PERILAKU',
        gap_description: '- Keterampilan mengolah data aspirasi daerah menjadi ringkasan kebijakan berbasis dashboard masih perlu praktik langsung.\n- Diperlukan penugasan squad team lintas unit untuk integrasi alur ASMASDA.',
    },
];

const PROG_TEMPLATES = [
    {
        id: 'prog_formal',
        label: 'Contoh Formal (Pelatihan)',
        learning_objective: 'Meningkatkan kemampuan ASN menyusun Naskah Akademik RUU dan telaah regulasi berbasis bukti sesuai UU 12/2011.',
        target_participants: 'JF Perancang Peraturan Perundang-undangan, JF Analis Legislatif',
        method: 'FORMAL',
        execution_level: 'STRATEGIS',
        pathway: 'PELATIHAN',
        content_provider: 'Kementerian Hukum / Perguruan Tinggi / LMSetjen DPD RI',
        yearly_targets: { '2025': 10, '2026': 15, '2027': 20, '2028': 20, '2029': 20 },
        estimated_budget: 150000000,
    },
    {
        id: 'prog_social',
        label: 'Contoh Social (Coaching/CoP)',
        learning_objective: 'Memperkuat praktik coaching dialog kinerja dan berbagi pengetahuan lintas unit kerja melalui Community of Practice.',
        target_participants: 'Pejabat Pengawas, Pejabat Administrator, Talent Pool',
        method: 'SOCIAL',
        execution_level: 'OPERASIONAL',
        pathway: 'COACHING',
        content_provider: 'Pimpinan Internal & Coach Profesional',
        yearly_targets: { '2025': 15, '2026': 20, '2027': 25, '2028': 25, '2029': 25 },
        estimated_budget: 15000000,
    },
    {
        id: 'prog_exp',
        label: 'Contoh Experiential (Squad Team)',
        learning_objective: 'Penugasan langsung lintas unit dalam akselerasi integrasi data aspirasi daerah dan layanan digital persidangan.',
        target_participants: 'Pranata Komputer, ASN Kantor Daerah, Analis Kebijakan',
        method: 'EXPERIENTIAL',
        execution_level: 'TEKNIS',
        pathway: 'SQUAD_TEAM',
        content_provider: 'Internal Unit Kerja & Biro Persidangan',
        yearly_targets: { '2025': 12, '2026': 15, '2027': 20, '2028': 20, '2029': 20 },
        estimated_budget: 0,
    },
];

const MANDATE_TEMPLATES = [
    {
        id: 'legislasi',
        label: 'Contoh Legislasi & ASMASDA',
        mandate_title: 'Meningkatnya kualitas penyusunan Naskah Akademik, RUU, dan penyerapan ASMASDA',
        scope: 'INSTANSI',
        learning_problem: '- Naskah Akademik RUU belum sepenuhnya berbasis riset dan evidence.\n- Keterampilan legislative drafting & telaah aspirasi daerah perlu diperkuat.',
        non_learning_problem: '- Pedoman standar telaah ASMASDA lintas AKD perlu diselaraskan.\n- Integrasi database aspirasi daerah antarbiro masih berjalan parsial.',
        is_center_of_excellence: true,
    },
    {
        id: 'pengawasan',
        label: 'Contoh Pengawasan & Data',
        mandate_title: 'Meningkatnya kualitas pengawasan pelaksanaan UU dan rekomendasi kebijakan berbasis data',
        scope: 'INSTANSI',
        learning_problem: '- Kapasitas analisis data pengawasan dan policy brief berbasis bukti belum merata.\n- Pemanfaatan dashboard analitik pengawasan belum optimal.',
        non_learning_problem: '- Alur pelaporan data pengawasan dari kantor daerah ke pusat perlu otomasi.',
        is_center_of_excellence: false,
    },
    {
        id: 'digital',
        label: 'Contoh Transformasi Digital & Talenta',
        mandate_title: 'Terwujudnya tata kelola pemerintahan digital, budaya kinerja, dan manajemen talenta ASN',
        scope: 'KEDUANYA',
        learning_problem: '- Literasi digital, keamanan informasi, dan digital mindset belum merata di seluruh unit.\n- Kemampuan coaching, mentoring, dan kepemimpinan adaptif perlu ditingkatkan.',
        non_learning_problem: '- Integrasi SIMANTAP dengan sistem e-Kinerja dan LMS perlu sinkronisasi berkala.',
        is_center_of_excellence: false,
    },
];

const EVAL_TEMPLATES = [
    {
        id: 'training',
        label: 'Contoh Evaluasi Pelatihan (L1–L4)',
        pathway_aligned: true,
        schedule_and_quota_aligned: true,
        budget_aligned: true,
        realized_participants: 24,
        realized_budget: 65000000,
        objective_aligned: true,
        participant_aligned: true,
        method_aligned: true,
        content_aligned: true,
        org_target_description: 'Meningkatkan kualitas kajian kebijakan dan naskah akademik RUU berbasis bukti (evidence-based) minimal 85% tepat waktu.',
        org_realization_description: '90% peserta mampu menyusun policy brief berbasis data dan mempercepat proses harmonisasi draf RUU di unit kerja.',
        roti_or_cippo_notes: 'RoTI positif (+18% efisiensi waktu penyusunan naskah akademik; biaya per peserta lebih hemat Rp 250 ribu dari pagu).',
        follow_up_plan: 'Replikasi modul ke Biro Persidangan dan jadwalkan klinik review draf kajian pada triwulan berikutnya.',
        kirkpatrick_l1_score: '4.60',
        kirkpatrick_l2_score: '86.5',
        kirkpatrick_l3_behavior_score: '4',
        kirkpatrick_l3_behavior_notes: 'Peserta rutin menggunakan kerangka analisis evidence dan matriks regulasi dalam penyusunan telaahan staf.',
        kirkpatrick_l4_result_score: '4',
        kirkpatrick_l4_result_notes: 'Berkontribusi pada peningkatan ketepatan waktu penyampaian draf kajian legislasi sesuai IKU unit.',
    },
    {
        id: 'coaching_squad',
        label: 'Contoh Evaluasi Coaching / Squad Team',
        pathway_aligned: true,
        schedule_and_quota_aligned: true,
        budget_aligned: true,
        realized_participants: 12,
        realized_budget: 12500000,
        objective_aligned: true,
        participant_aligned: true,
        method_aligned: true,
        content_aligned: true,
        org_target_description: 'Mempercepat penyelesaian proyek kolaboratif lintas unit dan transfer keahlian teknis antar-JF.',
        org_realization_description: 'Terbentuknya 3 purwarupa dashboard pemantauan kinerja dan SOP kolaborasi lintas biro yang langsung digunakan.',
        roti_or_cippo_notes: 'CIPPO Outcome: ketergantungan vendor berkurang karena internal squad team mampu melakukan pemeliharaan mandiri.',
        follow_up_plan: 'Dokumentasikan hasil squad team ke Knowledge Repository dan tugaskan alumni sebagai mentor angkatan selanjutnya.',
        kirkpatrick_l1_score: '4.75',
        kirkpatrick_l2_score: '90.0',
        kirkpatrick_l3_behavior_score: '5',
        kirkpatrick_l3_behavior_notes: 'Tim aktif melakukan peer-review mingguan dan berbagi pengetahuan lintas unit tanpa silo.',
        kirkpatrick_l4_result_score: '4',
        kirkpatrick_l4_result_notes: 'Mendukung pencapaian target digitalisasi layanan internal dan percepatan pelaporan pimpinan.',
    },
];

const REENTRY_TEMPLATES = [
    {
        id: 's2_policy',
        label: 'Contoh Alumni S2 Kebijakan Publik',
        program_type: 'TUGAS_BELAJAR_S2',
        institution_and_major: 'Universitas Indonesia — Magister Kebijakan Publik',
        target_role_or_position: 'Analis Kebijakan Ahli Muda / Koordinator Tim Kajian Legislasi',
        dissemination_type: 'POLICY_BRIEF',
        dissemination_topic: 'Penerapan Evidence-Based Regulatory Impact Assessment dalam Penyusunan Naskah Akademik RUU',
        evidence_notes: 'Menyusun 2 Policy Brief dan membawakan paparan di Forum Komunitas Belajar Setjen DPD RI.',
    },
    {
        id: 's3_law',
        label: 'Contoh Alumni S3 Hukum / Legislasi',
        program_type: 'TUGAS_BELAJAR_S3',
        institution_and_major: 'Universitas Gadjah Mada — Doktor Ilmu Hukum',
        target_role_or_position: 'Perancang Peraturan Perundang-undangan Ahli Madya / Internal Expert',
        dissemination_type: 'COACHING_MENTORING',
        dissemination_topic: 'Harmonisasi Regulasi Pusat-Daerah & Teknik Pengawasan Implementasi UU',
        evidence_notes: 'Menjadi mentor bagi 5 JF Perancang/Analis Legislatif serta mengunggah modul kajian ke Repository LMS.',
    },
];

const FORM79_GLOSSARY = [
    {
        term: 'HCDP',
        full: 'Human Capital Development Plan',
        idLabel: 'Rencana Pengembangan Kompetensi Instansi 5 Tahunan',
        desc: 'Dokumen induk perencanaan pembelajaran pegawai Setjen DPD RI (Kepka LAN No. 604/2025 & Persesjen HCDP).',
    },
    {
        term: 'LMS',
        full: 'Learning Management System',
        idLabel: 'Sistem Manajemen Pembelajaran Daring',
        desc: 'Platform e-learning internal Setjen DPD RI tempat kursus, jumlah peserta terdaftar, dan ulasan awal (L1) tercatat otomatis.',
    },
    {
        term: 'Formulir 7',
        full: 'Evaluasi Penyelenggaraan Program',
        idLabel: 'Kesesuaian Pelaksanaan & Anggaran',
        desc: 'Memastikan Jalur Belajar, Jadwal & Kuota, Realisasi Peserta, dan Realisasi Anggaran berjalan sesuai rencana.',
    },
    {
        term: 'Formulir 8',
        full: 'Evaluasi Desain Pembelajaran',
        idLabel: 'Kesesuaian Rancangan Kurikulum',
        desc: 'Menilai ketepatan Tujuan Pembelajaran, Sasaran Peserta, Metode Belajar, dan Konten/Kurikulum program.',
    },
    {
        term: 'Formulir 9',
        full: 'Evaluasi Dampak Organisasi',
        idLabel: 'Dampak Kinerja Unit & Tindak Lanjut',
        desc: 'Mengukur kontribusi nyata program terhadap target unit kerja/IKU, efektivitas biaya (RoTI/CIPPO), dan rencana tindak lanjut.',
    },
    {
        term: 'RoTI',
        full: 'Return on Training Investment',
        idLabel: 'Imbal Hasil Investasi Pelatihan',
        desc: 'Perbandingan manfaat kinerja/efisiensi yang diperoleh organisasi dibandingkan biaya anggaran pelatihan yang dikeluarkan.',
    },
    {
        term: 'CIPPO',
        full: 'Context, Input, Process, Product, Outcome',
        idLabel: 'Konteks, Masukan, Proses, Hasil, & Dampak',
        desc: 'Kerangka evaluasi menyeluruh untuk menilai kelayakan program dari awal perencanaan hingga dampak jangka panjang di unit kerja.',
    },
    {
        term: 'IKU',
        full: 'Indikator Kinerja Utama (Key Performance Indicator)',
        idLabel: 'Tolok Ukur Kinerja Unit/Instansi',
        desc: 'Target kinerja resmi unit atau instansi (misal kualitas kajian legislasi RUU, ketepatan waktu penyusunan naskah akademik).',
    },
    {
        term: 'L1 Reaction',
        full: 'Kirkpatrick Level 1 — Reaction',
        idLabel: 'Reaksi & Kepuasan Peserta (Skala 1–5)',
        desc: 'Menilai kepuasan peserta terhadap materi, fasilitator, dan relevansi program tepat setelah pelatihan selesai (ditarik otomatis dari LMS).',
    },
    {
        term: 'L2 Learning',
        full: 'Kirkpatrick Level 2 — Learning',
        idLabel: 'Pemahaman / Penguasaan Materi (0–100%)',
        desc: 'Mengukur peningkatan pengetahuan/keterampilan peserta berdasarkan nilai pre-test, post-test, kuis, atau ujian kelulusan.',
    },
    {
        term: 'L3 Behavior',
        full: 'Kirkpatrick Level 3 — Behavior',
        idLabel: 'Perubahan Perilaku Kerja (Skala 1–5)',
        desc: 'Menilai sejauh mana peserta menerapkan ilmu yang dipelajari dalam pekerjaan sehari-hari di unit (diamati 1–3 bulan pasca-program).',
    },
    {
        term: 'L4 Result',
        full: 'Kirkpatrick Level 4 — Result',
        idLabel: 'Dampak ke Kinerja Organisasi / IKU (Skala 1–5)',
        desc: 'Mengukur dampak nyata program terhadap pencapaian target IKU unit, kualitas layanan, atau efisiensi kerja instansi.',
    },
];

const RAP_GLOSSARY = [
    {
        term: 'RAP Unit Kerja',
        full: 'Rencana Aksi Pembelajaran Unit Kerja',
        idLabel: 'Konsolidasi Rencana Belajar per Unit (Pasal 5 Persesjen)',
        desc: 'Halaman rekap otomatis (tanpa input manual) yang menghimpun seluruh usulan belajar dari IDP pegawai di tiap unit kerja.',
    },
    {
        term: 'IDP',
        full: 'Individual Development Plan',
        idLabel: 'Rencana Pengembangan Kompetensi Individu',
        desc: 'Dokumen rencana belajar tahunan yang disusun masing-masing pegawai dan disetujui Atasan, Kelompok Keahlian, serta CLO.',
    },
    {
        term: 'SKJ (T.01–T.06)',
        full: 'Standar Kompetensi Jabatan (Persesjen DPD RI No. 5/2023)',
        idLabel: '6 Rumpun Kompetensi Teknis Jabatan',
        desc: 'T.01 Legislasi/Aspirasi, T.02 Persidangan, T.03 Hukum, T.04 Data/TI/Protokol, T.05 SDM/Umum, T.06 Program/Anggaran/Pengawasan.',
    },
    {
        term: 'JP (Real/Tgt)',
        full: 'Jam Pelajaran (Realisasi / Target)',
        idLabel: 'Kewajiban Minimal 20 JP per Tahun',
        desc: 'Target = rencana JP yang diajukan pegawai; Realisasi = JP yang sudah sah/selesai dari kursus LMS atau bukti RPL.',
    },
    {
        term: 'Formal / Social / Exp',
        full: 'Model Pembelajaran 10–20–70 (Kepka LAN)',
        idLabel: '3 Metode Pengembangan Kompetensi',
        desc: 'Formal (10%: Kursus/Diklat/E-Learning), Social (20%: Coaching/Mentoring/Komunitas), Experiential (70%: Magang/Squad Team/Detasering).',
    },
    {
        term: 'Gap HCDP',
        full: 'Kesenjangan Kompetensi Tingkat Instansi',
        idLabel: 'Kebutuhan di Formulir 2–3 HCDP',
        desc: 'Jumlah kebutuhan kompetensi yang sudah dipetakan pada Formulir 2–3 HCDP 5 tahunan untuk rumpun SKJ terkait.',
    },
];

const REENTRY_GLOSSARY = [
    {
        term: 'Re-entry Program',
        full: 'Program Penempatan Kembali & Pemanfaatan Alumni',
        idLabel: 'Pendayagunaan Pasca-Tugas Belajar (Pasal 7 Persesjen)',
        desc: 'Pemantauan penempatan kembali pegawai lulusan S2/S3 atau pelatihan strategis agar ilmunya berdampak langsung bagi unit kerja.',
    },
    {
        term: 'Tugas Belajar S2/S3',
        full: 'Pendidikan Lanjutan Bergelar (Magister / Doktor)',
        idLabel: 'Beasiswa / Penugasan Pendidikan Formal',
        desc: 'Program peningkatan kualifikasi akademik pegawai di perguruan tinggi dalam maupun luar negeri.',
    },
    {
        term: 'Pelatihan Strategis',
        full: 'Diklat Kepemimpinan / Eksekutif / Sertifikasi Khusus',
        idLabel: 'Pelatihan Non-Gelar Berdampak Tinggi',
        desc: 'Program pengembangan strategis (misal PKN, Diklat Legislasi Internasional, atau Sertifikasi Profesi Utama).',
    },
    {
        term: 'Narasumber Internal',
        full: 'Knowledge Sharing / Paparan Internal',
        idLabel: 'Berbagi Ilmu ke Pegawai Setjen DPD RI',
        desc: 'Alumni menyampaikan materi hasil studi/tesis/disertasi pada forum seminar, workshop, atau Rabuan di lingkungan Setjen DPD RI.',
    },
    {
        term: 'Coaching / Mentoring',
        full: 'Pendampingan Teknis & Pengembangan Rekan Kerja',
        idLabel: 'Pembimbingan Terstruktur di Unit Kerja',
        desc: 'Alumni membimbing pegawai lain (mentee) secara berkala untuk mentransfer keahlian analitis atau teknis hasil studi.',
    },
    {
        term: 'Forum Komunitas LMS',
        full: 'Community of Practice (CoP) di Platform LMS',
        idLabel: 'Diskusi & Repositori Pengetahuan Daring',
        desc: 'Alumni memandu topik diskusi dan mengunggah bahan kajian pada Forum Komunitas Belajar di LMS Setjen DPD RI.',
    },
    {
        term: 'Policy Brief',
        full: 'Risalah Kebijakan / Kajian Strategis',
        idLabel: 'Dokumen Rekomendasi Kebijakan Ringkas',
        desc: 'Tulisan singkat berbasis riset/bukti hasil studi yang memberi rekomendasi praktis bagi pimpinan atau alat kelengkapan DPD RI.',
    },
    {
        term: 'Status Diseminasi',
        full: 'Tahap Realisasi Kewajiban Berbagi Pengetahuan',
        idLabel: 'Direncanakan → Sedang Berjalan → Selesai',
        desc: 'Indikator progres pemenuhan kewajiban alumni setelah kembali bertugas di Setjen DPD RI.',
    },
];

const HCDP_OVERVIEW_GLOSSARY = [
    {
        term: 'HCDP',
        full: 'Human Capital Development Plan',
        idLabel: 'Rencana Pengembangan Kompetensi Instansi 5 Tahunan',
        desc: 'Dokumen induk strategi pembelajaran ASN Setjen DPD RI yang memayungi seluruh program pelatihan, coaching, dan tugas belajar.',
    },
    {
        term: 'Kepka LAN 604/2025',
        full: 'Keputusan Kepala LAN No. 604 Tahun 2025',
        idLabel: 'Standar Nasional Formulir 1–9 HCDP',
        desc: 'Pedoman baku penyusunan HCDP nasional mulai dari Analisis Organisasi (F1), Gap Kompetensi (F2–3), Program (F4–6), hingga Evaluasi (F7–9).',
    },
    {
        term: 'Persesjen HCDP',
        full: 'Peraturan Sekretaris Jenderal DPD RI tentang HCDP',
        idLabel: 'Regulasi Internal Pelaksanaan Bangkom Setjen DPD RI',
        desc: 'Mengatur siklus IDP pegawai, RAP Unit Kerja (Pasal 5), peran Kelompok Keahlian & CLO, serta Re-entry Alumni S2/S3 (Pasal 7).',
    },
    {
        term: 'CLO',
        full: 'Chief Learning Officer (Biro OKK / Pengelola Corpu)',
        idLabel: 'Pejabat Verifikator Teknis Program & IDP',
        desc: 'Memverifikasi keselarasan seluruh program HCDP dan memberikan pengesahan akhir IDP sebelum ditetapkan/dijalankan.',
    },
    {
        term: 'PPK',
        full: 'Pejabat Pembina Kepegawaian (Sekretaris Jenderal DPD RI)',
        idLabel: 'Pejabat Penetap Dokumen Resmi HCDP',
        desc: 'Memberikan penetapan resmi (dengan Nomor SK PPK) atas dokumen HCDP 5 Tahunan sebagai dasar anggaran dan pelaksanaan instansi.',
    },
    {
        term: 'RAP Unit Kerja',
        full: 'Rencana Aksi Pembelajaran Tingkat Unit Kerja',
        idLabel: 'Konsolidasi Tahunan IDP per Unit (Pasal 5)',
        desc: 'Menghimpun usulan belajar pegawai dari IDP yang telah disetujui untuk diselaraskan dengan program HCDP instansi.',
    },
    {
        term: 'Matriks 5–6 (.xlsx)',
        full: 'Ekspor Excel Formulir 4–6 HCDP',
        idLabel: 'Rekapitulasi Program, Target 5 Tahun, & Pagu Anggaran',
        desc: 'File spreadsheet siap olah berisi daftar program belajar, metode, jalur, target peserta 2025–2029, dan estimasi anggaran.',
    },
    {
        term: 'Kerangka 1 (.doc)',
        full: 'Dokumen Naskah Resmi HCDP (Bab I–V)',
        idLabel: 'Draf Dokumen HCDP Siap Cetak / Penetapan PPK',
        desc: 'Menghasilkan dokumen Word terstruktur lengkap dengan Ringkasan Eksekutif, Analisis Organisasi, Kebutuhan, dan Matriks Program.',
    },
];

const PERIOD_TEMPLATES = [
    {
        id: 'persesjen_2025_2029',
        label: 'Contoh HCDP Setjen DPD RI 2025–2029',
        title: 'HCDP Setjen DPD RI 2025-2029 (Persesjen HCDP)',
        start_year: 2025,
        end_year: 2029,
        executive_summary: 'Dokumen HCDP 5 Tahunan Setjen DPD RI untuk memperkuat kompetensi teknis legislasi, pengawasan, representasi daerah (ASMASDA), transformasi digital (e-Parliament & Data Analytics), serta kepemimpinan adaptif dan manajemen talenta ASN.',
    },
    {
        id: 'transisi_2026_2030',
        label: 'Contoh HCDP Transisi 2026–2030',
        title: 'HCDP Setjen DPD RI 2026-2030 (Pemutakhiran Renstra)',
        start_year: 2026,
        end_year: 2030,
        executive_summary: 'Pemutakhiran rencana pengembangan kompetensi 5 tahunan berbasis Standar Kompetensi Jabatan (Persesjen 5/2023) dan pemenuhan minimal 20 JP per ASN per tahun melalui pendekatan 10-20-70 (Formal, Social, Experiential).',
    },
];

const renderBulletLines = (text) => {
    if (!text) return '-';
    const parts = String(text)
        .split(/\n|•/)
        .map((s) => s.replace(/^[-*•]\s*/, '').trim())
        .filter(Boolean);
    if (parts.length <= 1) return parts[0] || '-';
    return (
        <ul className="mb-0 ps-3" style={{ fontSize: '0.76rem' }}>
            {parts.map((pt, idx) => (
                <li key={idx} className="mb-1">{pt}</li>
            ))}
        </ul>
    );
};

const normalizeBulletEdit = (text) => {
    if (!text) return '';
    const parts = String(text)
        .split(/\n|•/)
        .map((s) => s.replace(/^[-*•]\s*/, '').trim())
        .filter(Boolean);
    if (parts.length <= 1) return text;
    return parts.map((p) => `- ${p}`).join('\n');
};

function AutoResizeTextarea({ value, onChange, className = 'form-control form-control-sm', minRows = 2, ...props }) {
    const ref = useRef(null);
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
    }, [value]);
    return (
        <textarea
            ref={ref}
            rows={minRows}
            className={className}
            style={{ overflow: 'hidden', resize: 'none' }}
            value={value}
            onChange={onChange}
            {...props}
        />
    );
}

function TargetParticipantPicker({ value = '', onChange, options = [], label = 'Sasaran Peserta', required = false }) {
    const [manualMode, setManualMode] = useState(false);
    const chips = useMemo(
        () => String(value || '').split(',').map((s) => s.trim()).filter(Boolean),
        [value]
    );

    const handlePick = (val) => {
        if (!val) return;
        if (val === '__manual__') {
            setManualMode(true);
            return;
        }
        if (!chips.includes(val)) {
            onChange([...chips, val].join(', '));
        }
    };

    const handleRemoveChip = (idx) => {
        const next = chips.filter((_, i) => i !== idx);
        onChange(next.join(', '));
    };

    return (
        <div>
            <div className="d-flex justify-content-between align-items-center mb-1">
                <label className="form-label fw-semibold mb-0">{label}</label>
                <div className="d-flex align-items-center gap-2">
                    {chips.length > 0 && (
                        <button
                            type="button"
                            className="btn btn-link btn-sm p-0 text-danger text-decoration-none"
                            style={{ fontSize: '0.69rem' }}
                            onClick={() => onChange('')}
                        >
                            Bersihkan
                        </button>
                    )}
                    <button
                        type="button"
                        className="btn btn-link btn-sm p-0 text-decoration-none"
                        style={{ fontSize: '0.69rem' }}
                        onClick={() => setManualMode((prev) => !prev)}
                    >
                        {manualMode ? 'Sembunyikan Teks' : 'Edit Teks Manual'}
                    </button>
                </div>
            </div>
            <SearchableSelect
                options={options}
                value=""
                onChange={handlePick}
                placeholder="+ Pilih Jabatan / Unit / Rumpun / Pegawai..."
                searchPlaceholder="Cari jabatan, unit kerja, rumpun, atau pegawai..."
            />
            {chips.length > 0 && (
                <div className="d-flex flex-wrap gap-1 mt-2">
                    {chips.map((chip, idx) => (
                        <span
                            key={`${chip}-${idx}`}
                            className="badge bg-primary-subtle text-primary border border-primary-subtle d-inline-flex align-items-center gap-1 fw-normal"
                            style={{ fontSize: '0.72rem', whiteSpace: 'normal', textAlign: 'left' }}
                        >
                            <span>{chip}</span>
                            <button
                                type="button"
                                className="btn-close"
                                style={{ fontSize: '0.52rem' }}
                                aria-label="Hapus sasaran"
                                onClick={() => handleRemoveChip(idx)}
                            />
                        </span>
                    ))}
                </div>
            )}
            {(manualMode || (required && chips.length === 0)) && (
                <input
                    type={manualMode ? 'text' : 'hidden'}
                    className="form-control form-control-sm mt-1"
                    placeholder="Atau ketik manual sasaran peserta dipisahkan koma..."
                    value={value}
                    onChange={(e) => onChange(e.target.value)}
                    required={required}
                />
            )}
        </div>
    );
}

export function HCDPWorkspacePanel() {
    const { currentRole, availableRoles } = useRoles();
    const canCreateCourse = useMemo(() => {
        const roles = [currentRole, ...(Array.isArray(availableRoles) ? availableRoles : [])]
            .map((r) => String(r || '').toLowerCase().trim());
        return roles.some((r) => ['teacher', 'instructor', 'admin'].includes(r));
    }, [currentRole, availableRoles]);
    const [periods, setPeriods] = useState([]);
    const [selectedPeriodId, setSelectedPeriodId] = useState('');
    const [workspace, setWorkspace] = useState(null);
    const [loading, setLoading] = useState(false);
    const [activeStep, setActiveStep] = useState('form1');

    // Lookups
    const [orgUnits, setOrgUnits] = useState([]);
    const [ikus, setIkus] = useState([]);
    const [competencies, setCompetencies] = useState([]);
    const [courses, setCourses] = useState([]);
    const [forumTopics, setForumTopics] = useState([]);
    const [jobGroups, setJobGroups] = useState([]);
    const [jobTitles, setJobTitles] = useState([]);

    // New / Edit Period Form
    const [showNewPeriod, setShowNewPeriod] = useState(false);
    const [editingPeriodId, setEditingPeriodId] = useState(null);
    const [showHcdpGlossary, setShowHcdpGlossary] = useState(false);
    const [showExecSummary, setShowExecSummary] = useState(false);
    const [execSummaryMode, setExecSummaryMode] = useState('points');
    const [showSeLanMonitoring, setShowSeLanMonitoring] = useState(true);
    const [selectedSeLanKey, setSelectedSeLanKey] = useState('');
    const [periodForm, setPeriodForm] = useState({
        title: 'HCDP Setjen DPD RI 2025-2029',
        start_year: 2025,
        end_year: 2029,
        executive_summary: '',
        sotk_notes: '',
        redeployment_strategy: '',
        sync_to_idp: true,
    });

    // Formulir 1: Strategic Mandate
    const [mandateForm, setMandateForm] = useState({
        iku: '',
        mandate_title: '',
        scope: 'INSTANSI',
        responsible_unit: '',
        learning_problem: '',
        non_learning_problem: '',
        is_center_of_excellence: false,
    });

    // Formulir 2-3: Competency Need
    const [needForm, setNeedForm] = useState({
        mandate: '',
        competency: '',
        competency_name: '',
        competency_type: 'TEKNIS',
        target_participants: '',
        gap_description: '',
        development_aspect: 'PENGETAHUAN',
        recommended_method: 'FORMAL',
    });

    // Formulir 4-6: Learning Program
    const [progForm, setProgForm] = useState({
        competency_need: '',
        learning_objective: '',
        target_participants: '',
        method: 'FORMAL',
        pathway: 'E_LEARNING',
        content_provider: 'LMSetjen DPD RI / Internal',
        linked_course: '',
        linked_forum_topic: '',
        execution_level: 'STRATEGIS',
        estimated_budget: 0,
        yearly_targets: {},
    });

    const [skNumber, setSkNumber] = useState('');
    const [submitting, setSubmitting] = useState(false);
    const [showUnlinkedOnly, setShowUnlinkedOnly] = useState(false);
    const [showHcdpGuide, setShowHcdpGuide] = useState(false);
    const [mandateSearch, setMandateSearch] = useState('');
    const [mandateScopeFilter, setMandateScopeFilter] = useState('');
    const [mandatePage, setMandatePage] = useState(1);
    const [editingMandateId, setEditingMandateId] = useState(null);
    const [showForm1Guide, setShowForm1Guide] = useState(false);
    const [needSearch, setNeedSearch] = useState('');
    const [needTypeFilter, setNeedTypeFilter] = useState('');
    const [needPage, setNeedPage] = useState(1);
    const [editingNeedId, setEditingNeedId] = useState(null);
    const [showForm23Guide, setShowForm23Guide] = useState(false);
    const [programSearch, setProgramSearch] = useState('');
    const [progMethodFilter, setProgMethodFilter] = useState('');
    const [programPage, setProgramPage] = useState(1);
    const [editingProgramId, setEditingProgramId] = useState(null);
    const [showForm46Guide, setShowForm46Guide] = useState(false);
    const [showCourseBacklog, setShowCourseBacklog] = useState(false);
    const [progEstimate, setProgEstimate] = useState(null);
    const [estimatingProg, setEstimatingProg] = useState(false);
    const [unitCostPerPerson, setUnitCostPerPerson] = useState(0);
    const [autoBudgetCalc, setAutoBudgetCalc] = useState(true);
    const [showForm79Guide, setShowForm79Guide] = useState(false);
    const [showForm79Glossary, setShowForm79Glossary] = useState(false);
    const [showRapGlossary, setShowRapGlossary] = useState(false);
    const [showRapMissingUnits, setShowRapMissingUnits] = useState(false);
    const [rapUnorIndukFilter, setRapUnorIndukFilter] = useState('');
    const [rapUnitViewMode, setRapUnitViewMode] = useState('induk');
    const [selectedSotkUnitId, setSelectedSotkUnitId] = useState(null);
    const [expandedSotkIds, setExpandedSotkIds] = useState({});
    const [rapSkjFilter, setRapSkjFilter] = useState('');
    const [rapItemMethodFilter, setRapItemMethodFilter] = useState('');
    const [rapItemPriorityFilter, setRapItemPriorityFilter] = useState('');
    const [showReentryGlossary, setShowReentryGlossary] = useState(false);
    const [hcdpPageSize, setHcdpPageSize] = useState(10);
    const [editingEvalId, setEditingEvalId] = useState(null);
    const [evalSearch, setEvalSearch] = useState('');
    const [evalPage, setEvalPage] = useState(1);

    const EMPTY_EVAL_FORM = {
        hcdp_program: '',
        evaluation_year: new Date().getFullYear(),
        pathway_aligned: true,
        schedule_and_quota_aligned: true,
        budget_aligned: true,
        realized_participants: 0,
        realized_budget: 0,
        objective_aligned: true,
        participant_aligned: true,
        method_aligned: true,
        content_aligned: true,
        org_target_description: '',
        org_realization_description: '',
        roti_or_cippo_notes: '',
        follow_up_plan: '',
        kirkpatrick_l1_score: '',
        kirkpatrick_l2_score: '',
        kirkpatrick_l3_behavior_score: '',
        kirkpatrick_l3_behavior_notes: '',
        kirkpatrick_l4_result_score: '',
        kirkpatrick_l4_result_notes: '',
    };

    // Formulir 7-9: Evaluasi HCDP & Metrik Kirkpatrick LMS (Level 1-4)
    const [evaluations, setEvaluations] = useState([]);
    const [lmsMetrics, setLmsMetrics] = useState([]);
    const [evalForm, setEvalForm] = useState(EMPTY_EVAL_FORM);
    const [pendingEvalFilter, setPendingEvalFilter] = useState('ALL');
    const [showAllPendingEval, setShowAllPendingEval] = useState(false);

    // Step 5: RAP Unit Kerja (Pasal 5 Persesjen)
    const [rapYear, setRapYear] = useState(Math.max(2027, new Date().getFullYear()));
    const [rapUnitId, setRapUnitId] = useState('');
    const [rapScope, setRapScope] = useState('APPROVED');
    const [rapData, setRapData] = useState({ units_summary: [], items: [] });
    const [rapLoading, setRapLoading] = useState(false);
    const [showRapGuide, setShowRapGuide] = useState(false);
    const [rapUnitSearch, setRapUnitSearch] = useState('');
    const [rapUnitPage, setRapUnitPage] = useState(1);
    const [rapItemSearch, setRapItemSearch] = useState('');
    const [rapItemStatusFilter, setRapItemStatusFilter] = useState('');
    const [rapItemPage, setRapItemPage] = useState(1);

    // Step 6: Re-entry & Diseminasi Alumni S2/S3 (Pasal 7 Persesjen)
    const EMPTY_REENTRY_FORM = {
        user: '',
        program_type: 'TUGAS_BELAJAR_S2',
        institution_and_major: '',
        completion_year: new Date().getFullYear(),
        target_placement_unit: '',
        target_role_or_position: '',
        dissemination_type: 'NARASUMBER_INTERNAL',
        dissemination_topic: '',
        dissemination_target_date: '',
        evidence_notes: '',
    };
    const [reentryPlans, setReentryPlans] = useState([]);
    const [internalUsers, setInternalUsers] = useState([]);
    const [reentryForm, setReentryForm] = useState(EMPTY_REENTRY_FORM);
    const [editingReentryId, setEditingReentryId] = useState(null);
    const [showReentryGuide, setShowReentryGuide] = useState(false);
    const [reentrySearch, setReentrySearch] = useState('');
    const [reentryStatusFilter, setReentryStatusFilter] = useState('');
    const [reentryProgramFilter, setReentryProgramFilter] = useState('');
    const [reentryPage, setReentryPage] = useState(1);

    const fetchLookups = useCallback(async () => {
        try {
            const [lookRes, ikuRes, compRes] = await Promise.all([
                api.get('corpu/lookup-options/'),
                api.get('corpu/master/ikus/'),
                api.get('corpu/master/competencies/?page_size=200'),
            ]);
            setOrgUnits(lookRes.data?.organization_units || []);
            setCourses(lookRes.data?.courses || []);
            setForumTopics(lookRes.data?.forum_topics || []);
            setInternalUsers(lookRes.data?.users || []);
            setJobGroups(lookRes.data?.job_groups || []);
            setJobTitles(lookRes.data?.job_titles || []);
            setIkus(Array.isArray(ikuRes.data) ? ikuRes.data : (ikuRes.data?.results || []));
            setCompetencies(Array.isArray(compRes.data) ? compRes.data : (compRes.data?.results || []));
        } catch (err) {
            console.error('Failed to load HCDP lookups:', err);
        }
    }, [api]);

    const fetchPeriods = useCallback(async () => {
        try {
            const res = await api.get('corpu/hcdp/periods/');
            const list = Array.isArray(res.data) ? res.data : (res.data?.results || []);
            setPeriods(list);
            if (list.length > 0 && !selectedPeriodId) {
                setSelectedPeriodId(String(list[0].id));
            }
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memuat periode HCDP' });
        }
    }, [api, selectedPeriodId]);

    const fetchWorkspace = useCallback(async (periodId) => {
        if (!periodId) {
            setWorkspace(null);
            return;
        }
        setLoading(true);
        try {
            const res = await api.get(`corpu/hcdp/periods/${periodId}/workspace/`);
            setWorkspace(res.data);
            const [evalRes, metricRes, reentryRes] = await Promise.all([
                api.get(`corpu/hcdp/evaluations/?hcdp_period=${periodId}`),
                api.get(`corpu/hcdp/evaluations/lms-metrics/?hcdp_period=${periodId}`),
                api.get(`corpu/hcdp/reentry-plans/?hcdp_period=${periodId}`),
            ]);
            setEvaluations(Array.isArray(evalRes.data) ? evalRes.data : (evalRes.data?.results || []));
            setLmsMetrics(Array.isArray(metricRes.data) ? metricRes.data : []);
            setReentryPlans(Array.isArray(reentryRes.data) ? reentryRes.data : (reentryRes.data?.results || []));
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memuat workspace HCDP' });
        } finally {
            setLoading(false);
        }
    }, [api]);

    useEffect(() => {
        fetchLookups();
        fetchPeriods();
    }, [fetchLookups, fetchPeriods]);

    useEffect(() => {
        if (selectedPeriodId) {
            fetchWorkspace(selectedPeriodId);
        }
    }, [selectedPeriodId, fetchWorkspace]);

    const handleCreatePeriod = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        const { prefix: execPrefix, items: execItems } = splitPriorityTextToEditor(periodForm.executive_summary);
        const cleanedSummary = execSummaryMode === 'points'
            ? rebuildPriorityDirection(execPrefix, execItems, true)
            : periodForm.executive_summary;
        const periodPayload = { ...periodForm, executive_summary: cleanedSummary };
        try {
            if (editingPeriodId) {
                const res = await api.patch(`corpu/hcdp/periods/${editingPeriodId}/`, periodPayload);
                const syncedCnt = res.data?.synced_idp_periods || 0;
                Toast().fire({
                    icon: 'success',
                    title: syncedCnt > 0
                        ? `Dokumen HCDP & ${syncedCnt} siklus IDP terkait diperbarui`
                        : 'Dokumen Periode HCDP berhasil diperbarui',
                });
                setEditingPeriodId(null);
                setShowNewPeriod(false);
                await fetchPeriods();
                fetchWorkspace(selectedPeriodId);
            } else {
                const res = await api.post('corpu/hcdp/periods/', periodPayload);
                Toast().fire({ icon: 'success', title: 'Periode HCDP 5 Tahunan berhasil dibuat' });
                setShowNewPeriod(false);
                await fetchPeriods();
                setSelectedPeriodId(String(res.data.id));
            }
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menyimpan periode HCDP' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleOpenNewPeriod = () => {
        setEditingPeriodId(null);
        setPeriodForm({
            title: '',
            start_year: new Date().getFullYear(),
            end_year: new Date().getFullYear() + 4,
            executive_summary: '',
            sotk_notes: '',
            redeployment_strategy: '',
            sync_to_idp: true,
        });
        setShowNewPeriod((prev) => (editingPeriodId ? true : !prev));
    };

    const handleStartEditPeriod = () => {
        const cur = periods.find((p) => String(p.id) === String(selectedPeriodId));
        if (!cur) return;
        setEditingPeriodId(cur.id);
        setPeriodForm({
            title: cur.title || '',
            start_year: cur.start_year || 2025,
            end_year: cur.end_year || 2029,
            executive_summary: cur.executive_summary || '',
            sotk_notes: cur.sotk_notes || '',
            redeployment_strategy: cur.redeployment_strategy || '',
            sync_to_idp: true,
        });
        setShowNewPeriod(true);
    };

    const handleCarryOverHCDPPeriod = async () => {
        if (!selectedPeriodId) return;
        const ok = await confirmAction({
            title: 'Salin Kerangka HCDP dari Periode Sebelumnya?',
            text: 'Mandat, Gap Kompetensi, dan Program Pembelajaran yang belum ada pada periode aktif akan disalin dari periode HCDP sebelumnya sebagai baseline 5 tahunan baru (status direset ke Draf).',
            confirmText: 'Ya, Salin Kerangka',
            cancelText: 'Batal',
            icon: 'question',
        });
        if (!ok) return;
        try {
            const res = await api.post(`corpu/hcdp/periods/${selectedPeriodId}/carry-over/`);
            const d = res.data || {};
            Toast().fire({
                icon: 'success',
                title: `Carry-over selesai: ${d.mandates_cloned || 0} mandat, ${d.needs_cloned || 0} gap, ${d.programs_cloned || 0} program disalin.`,
            });
            loadWorkspace(selectedPeriodId);
        } catch (err) {
            Toast().fire({ icon: 'error', title: err?.response?.data?.error || 'Gagal menyalin kerangka HCDP sebelumnya' });
        }
    };

    const handleCreateMandate = async (e) => {
        e.preventDefault();
        if (!selectedPeriodId) return;
        setSubmitting(true);
        const payload = {
            ...mandateForm,
            hcdp_period: Number(selectedPeriodId),
            iku: mandateForm.iku || null,
            responsible_unit: mandateForm.responsible_unit || null,
        };
        try {
            if (editingMandateId) {
                await api.patch(`corpu/hcdp/mandates/${editingMandateId}/`, payload);
                Toast().fire({ icon: 'success', title: 'Mandat (Formulir 1) diperbarui' });
            } else {
                await api.post('corpu/hcdp/mandates/', payload);
                Toast().fire({ icon: 'success', title: 'Mandat / Analisis Organisasi (Formulir 1) disimpan' });
            }
            setEditingMandateId(null);
            setMandateForm({
                iku: '',
                mandate_title: '',
                scope: 'INSTANSI',
                responsible_unit: '',
                learning_problem: '',
                non_learning_problem: '',
                is_center_of_excellence: false,
            });
            fetchWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menyimpan Mandat HCDP' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleStartEditMandate = (m) => {
        setEditingMandateId(m.id);
        setMandateForm({
            iku: m.iku ? String(m.iku) : '',
            mandate_title: m.mandate_title || '',
            scope: m.scope || 'INSTANSI',
            responsible_unit: m.responsible_unit ? String(m.responsible_unit) : '',
            learning_problem: normalizeBulletEdit(m.learning_problem),
            non_learning_problem: normalizeBulletEdit(m.non_learning_problem),
            is_center_of_excellence: Boolean(m.is_center_of_excellence),
        });
    };

    const handleDeleteMandate = async (id) => {
        const ok = await confirmAction({
            title: 'Hapus Mandat Strategis?',
            text: 'Seluruh kebutuhan kompetensi & program di bawah mandat ini ikut terhapus.',
            confirmText: 'Ya, Hapus',
        });
        if (!ok) return;
        try {
            await api.delete(`corpu/hcdp/mandates/${id}/`);
            Toast().fire({ icon: 'success', title: 'Mandat dihapus' });
            fetchWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menghapus mandat' });
        }
    };

    const handleCreateNeed = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        const payload = {
            ...needForm,
            mandate: Number(needForm.mandate),
            competency: needForm.competency || null,
        };
        try {
            if (editingNeedId) {
                await api.patch(`corpu/hcdp/competency-needs/${editingNeedId}/`, payload);
                Toast().fire({ icon: 'success', title: 'Kebutuhan Kompetensi (Formulir 2–3) diperbarui' });
            } else {
                await api.post('corpu/hcdp/competency-needs/', payload);
                Toast().fire({ icon: 'success', title: 'Kebutuhan Kompetensi (Formulir 2-3) disimpan' });
            }
            setEditingNeedId(null);
            setNeedForm({
                mandate: '',
                competency: '',
                competency_name: '',
                competency_type: 'TEKNIS',
                target_participants: '',
                gap_description: '',
                development_aspect: 'PENGETAHUAN',
                recommended_method: 'FORMAL',
            });
            fetchWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menyimpan kebutuhan kompetensi' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleStartEditNeed = (n) => {
        setEditingNeedId(n.id);
        setNeedForm({
            mandate: n.mandate ? String(n.mandate) : '',
            competency: n.competency ? String(n.competency) : '',
            competency_name: n.competency_name || '',
            competency_type: n.competency_type || 'TEKNIS',
            target_participants: n.target_participants || '',
            gap_description: n.gap_description || '',
            development_aspect: n.development_aspect || 'PENGETAHUAN',
            recommended_method: n.recommended_method || 'FORMAL',
        });
    };

    const handleDeleteNeed = async (id) => {
        const ok = await confirmAction({
            title: 'Hapus Kebutuhan Kompetensi?',
            text: 'Program pembelajaran di bawah kebutuhan ini juga akan dihapus.',
            confirmText: 'Ya, Hapus',
        });
        if (!ok) return;
        try {
            await api.delete(`corpu/hcdp/competency-needs/${id}/`);
            Toast().fire({ icon: 'success', title: 'Kebutuhan kompetensi dihapus' });
            fetchWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menghapus kebutuhan kompetensi' });
        }
    };

    const handleCreateProgram = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        const payload = {
            ...progForm,
            competency_need: Number(progForm.competency_need),
            linked_course: progForm.linked_course || null,
            linked_forum_topic: progForm.linked_forum_topic || null,
            estimated_budget: Number(progForm.estimated_budget || 0),
        };
        try {
            if (editingProgramId) {
                await api.patch(`corpu/hcdp/programs/${editingProgramId}/`, payload);
                Toast().fire({ icon: 'success', title: 'Program Pembelajaran (Formulir 4–6) diperbarui' });
            } else {
                await api.post('corpu/hcdp/programs/', payload);
                Toast().fire({ icon: 'success', title: 'Program Pembelajaran (Formulir 4-6) disimpan' });
            }
            setEditingProgramId(null);
            setProgForm({
                competency_need: '',
                learning_objective: '',
                target_participants: '',
                method: 'FORMAL',
                pathway: 'E_LEARNING',
                content_provider: 'LMSetjen DPD RI / Internal',
                linked_course: '',
                linked_forum_topic: '',
                execution_level: 'STRATEGIS',
                estimated_budget: 0,
                yearly_targets: {},
            });
            fetchWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menyimpan program pembelajaran' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleStartEditProgram = (p) => {
        setEditingProgramId(p.id);
        const yt = p.yearly_targets || {};
        const tot = Object.values(yt).reduce((acc, v) => acc + Number(v || 0), 0);
        const estBud = Number(p.estimated_budget || 0);
        setUnitCostPerPerson(tot > 0 ? Math.round(estBud / tot) : estBud);
        setAutoBudgetCalc(true);
        setProgForm({
            competency_need: p.competency_need ? String(p.competency_need) : '',
            learning_objective: p.learning_objective || '',
            target_participants: p.target_participants || '',
            method: p.method || 'FORMAL',
            pathway: p.pathway || 'E_LEARNING',
            content_provider: p.content_provider || 'LMSetjen DPD RI / Internal',
            linked_course: p.linked_course ? String(p.linked_course) : '',
            linked_forum_topic: p.linked_forum_topic ? String(p.linked_forum_topic) : '',
            execution_level: p.execution_level || 'STRATEGIS',
            estimated_budget: estBud,
            yearly_targets: yt,
        });
    };

    const handleDeleteProgram = async (id) => {
        const ok = await confirmAction({
            title: 'Hapus Program Pembelajaran HCDP?',
            text: 'Program ini akan dihapus dari matriks Formulir 4–6.',
            confirmText: 'Ya, Hapus',
        });
        if (!ok) return;
        try {
            await api.delete(`corpu/hcdp/programs/${id}/`);
            Toast().fire({ icon: 'success', title: 'Program dihapus' });
            fetchWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menghapus program' });
        }
    };

    const handleVerifyCLO = async () => {
        if (!selectedPeriodId) return;
        try {
            await api.post(`corpu/hcdp/periods/${selectedPeriodId}/verify-clo/`);
            Toast().fire({ icon: 'success', title: 'HCDP diverifikasi oleh CLO (Forum Operasional)' });
            fetchWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal verifikasi CLO' });
        }
    };

    const handleApprovePPK = async () => {
        if (!selectedPeriodId) return;
        const ok = await confirmAction({
            title: 'Tetapkan Dokumen HCDP oleh PPK?',
            text: 'Periode HCDP akan ditetapkan resmi sebagai acuan pengembangan kompetensi instansi.',
            confirmText: 'Ya, Tetapkan PPK',
            icon: 'question',
            confirmButtonColor: '#198754',
        });
        if (!ok) return;
        try {
            await api.post(`corpu/hcdp/periods/${selectedPeriodId}/approve-ppk/`, { sk_number: skNumber });
            Toast().fire({ icon: 'success', title: 'HCDP ditetapkan oleh PPK (Forum Strategis)' });
            fetchWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal penetapan PPK' });
        }
    };

    const handleExportExcel = async () => {
        if (!selectedPeriodId) return;
        try {
            const res = await api.get(`corpu/hcdp/periods/${selectedPeriodId}/export-excel/`, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `HCDP_Formulir_5_6.xlsx`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal mengekspor Excel HCDP' });
        }
    };

    const handleExportKerangkaDoc = async () => {
        if (!selectedPeriodId) return;
        try {
            const res = await api.get(`corpu/hcdp/periods/${selectedPeriodId}/kerangka-document/`, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `Dokumen_HCDP_Kerangka1.doc`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal mengunduh Dokumen HCDP (Kerangka 1)' });
        }
    };

    const handleExportSeLanExcel = async () => {
        if (!selectedPeriodId) return;
        try {
            const res = await api.get(`corpu/hcdp/periods/${selectedPeriodId}/export-se-lan-9-2025/`, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `Laporan_Capaian_SE_LAN_9_2025.xlsx`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal mengekspor Excel SE LAN 9/2025' });
        }
    };

    const handleExportSeLanPdf = async () => {
        const mon = workspace?.se_lan_9_2025_monitoring;
        if (!mon?.items?.length) return;
        try {
            const { default: jsPDF } = await import('jspdf');
            const doc = new jsPDF('l', 'mm', 'a4');
            const margin = 12;
            const pageH = doc.internal.pageSize.getHeight();

            const drawTable = (startY, headers, colWidths, rows) => {
                let y = startY;
                const drawHeader = () => {
                    doc.setFillColor(27, 54, 93);
                    doc.setTextColor(255, 255, 255);
                    doc.setFont('helvetica', 'bold');
                    doc.setFontSize(7.5);
                    let x = margin;
                    headers.forEach((h, i) => {
                        doc.rect(x, y, colWidths[i], 7, 'F');
                        doc.text(String(h), x + 1.5, y + 4.8);
                        x += colWidths[i];
                    });
                    y += 7;
                    doc.setTextColor(15, 23, 42);
                    doc.setFont('helvetica', 'normal');
                };

                drawHeader();
                rows.forEach((row, rIdx) => {
                    const wrappedCells = row.map((val, i) => doc.splitTextToSize(String(val ?? ''), colWidths[i] - 3));
                    const maxLines = Math.max(1, ...wrappedCells.map((lines) => lines.length));
                    const rowH = Math.max(6, maxLines * 3.6 + 2.4);
                    if (y + rowH > pageH - 12) {
                        doc.addPage();
                        y = 14;
                        drawHeader();
                    }
                    let x = margin;
                    if (rIdx % 2 === 1) {
                        doc.setFillColor(248, 250, 252);
                        doc.rect(margin, y, colWidths.reduce((a, b) => a + b, 0), rowH, 'F');
                    }
                    doc.setDrawColor(203, 213, 225);
                    wrappedCells.forEach((lines, i) => {
                        doc.rect(x, y, colWidths[i], rowH);
                        doc.text(lines, x + 1.5, y + 4);
                        x += colWidths[i];
                    });
                    y += rowH;
                });
                return y;
            };

            doc.setFontSize(12);
            doc.setFont('helvetica', 'bold');
            doc.text('SEKRETARIAT JENDERAL DEWAN PERWAKILAN DAERAH RI', 148.5, 14, { align: 'center' });
            doc.setFontSize(10.5);
            doc.text(`LAPORAN CAPAIAN KOMPETENSI GENERIK NASIONAL (${mon.regulation})`, 148.5, 20, { align: 'center' });
            doc.setFontSize(8.5);
            doc.setFont('helvetica', 'normal');
            doc.text(
                `Periode HCDP: ${currentPeriod?.start_year || ''}-${currentPeriod?.end_year || ''}  |  Populasi ASN Internal Aktif: ${mon.total_asn || 0} Pegawai`,
                148.5,
                25,
                { align: 'center' },
            );

            drawTable(
                30,
                ['No', 'Kompetensi Generik Nasional', 'Kode SKJ', 'Target', 'Rencana IDP', 'Realisasi (RPL)', 'Capaian', 'Status'],
                [10, 56, 52, 34, 34, 42, 20, 25],
                mon.items.map((it, idx) => [
                    idx + 1,
                    it.title,
                    (it.competency_codes || []).join(', '),
                    `${it.target_pct}% (${it.target_asn_count} ASN)`,
                    `${it.planned_asn_count} ASN (${it.planned_pct}%)`,
                    `${it.realized_asn_count} ASN (${it.rpl_realized_asn_count || 0} RPL)`,
                    `${it.realized_pct}%`,
                    it.is_target_met ? 'Tercapai' : `Gap ${it.gap_pct}%`,
                ]),
            );

            const unitRows = [];
            mon.items.forEach((it) => {
                (it.unit_breakdown || []).forEach((u) => {
                    unitRows.push([
                        it.title,
                        u.unit_name,
                        u.total_asn,
                        u.planned_asn_count,
                        `${u.realized_asn_count} (${u.realized_pct}%)`,
                        `${it.target_pct}%`,
                        u.is_target_met ? 'Tercapai' : `Gap ${u.gap_pct}%`,
                    ]);
                });
            });
            if (unitRows.length > 0) {
                doc.addPage();
                doc.setFontSize(10.5);
                doc.setFont('helvetica', 'bold');
                doc.text(`DRILL-DOWN CAPAIAN PER UNIT KERJA — ${mon.regulation}`, margin, 14);
                drawTable(
                    18,
                    ['Kompetensi Generik', 'Unit Kerja', 'Total ASN', 'Rencana IDP', 'Realisasi', 'Target', 'Status'],
                    [48, 105, 22, 25, 32, 18, 23],
                    unitRows,
                );
            }

            doc.save(`Laporan_Capaian_SE_LAN_9_2025_${currentPeriod?.start_year || ''}_${currentPeriod?.end_year || ''}.pdf`);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal membuat PDF laporan SE LAN 9/2025' });
        }
    };

    const handleCreateEvaluation = async (e) => {
        e.preventDefault();
        if (!evalForm.hcdp_program) {
            Toast().fire({ icon: 'warning', title: 'Pilih Program Pembelajaran HCDP terlebih dahulu' });
            return;
        }
        setSubmitting(true);
        try {
            const payload = {
                ...evalForm,
                hcdp_program: Number(evalForm.hcdp_program),
                evaluation_year: Number(evalForm.evaluation_year),
                realized_participants: Number(evalForm.realized_participants || 0),
                realized_budget: Number(evalForm.realized_budget || 0),
                kirkpatrick_l1_score: evalForm.kirkpatrick_l1_score !== '' && evalForm.kirkpatrick_l1_score !== null ? Number(evalForm.kirkpatrick_l1_score) : null,
                kirkpatrick_l2_score: evalForm.kirkpatrick_l2_score !== '' && evalForm.kirkpatrick_l2_score !== null ? Number(evalForm.kirkpatrick_l2_score) : null,
                kirkpatrick_l3_behavior_score: evalForm.kirkpatrick_l3_behavior_score !== '' && evalForm.kirkpatrick_l3_behavior_score !== null ? Number(evalForm.kirkpatrick_l3_behavior_score) : null,
                kirkpatrick_l4_result_score: evalForm.kirkpatrick_l4_result_score !== '' && evalForm.kirkpatrick_l4_result_score !== null ? Number(evalForm.kirkpatrick_l4_result_score) : null,
            };
            if (editingEvalId) {
                await api.patch(`corpu/hcdp/evaluations/${editingEvalId}/`, payload);
                Toast().fire({ icon: 'success', title: 'Perubahan evaluasi HCDP (Formulir 7-9) tersimpan' });
            } else {
                await api.post('corpu/hcdp/evaluations/', payload);
                Toast().fire({ icon: 'success', title: 'Evaluasi HCDP (Formulir 7-9 & Kirkpatrick L1-L4) tersimpan' });
            }
            setEditingEvalId(null);
            setEvalForm({ ...EMPTY_EVAL_FORM });
            fetchWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menyimpan evaluasi (pastikan 1 evaluasi per program per tahun)' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleStartEditEvaluation = (ev) => {
        setEditingEvalId(ev.id);
        setEvalForm({
            hcdp_program: ev.hcdp_program ? String(ev.hcdp_program) : '',
            evaluation_year: ev.evaluation_year || new Date().getFullYear(),
            pathway_aligned: Boolean(ev.pathway_aligned),
            schedule_and_quota_aligned: Boolean(ev.schedule_and_quota_aligned),
            budget_aligned: Boolean(ev.budget_aligned),
            realized_participants: ev.realized_participants ?? 0,
            realized_budget: Number(ev.realized_budget || 0),
            objective_aligned: Boolean(ev.objective_aligned),
            participant_aligned: Boolean(ev.participant_aligned),
            method_aligned: Boolean(ev.method_aligned),
            content_aligned: Boolean(ev.content_aligned),
            org_target_description: ev.org_target_description || '',
            org_realization_description: ev.org_realization_description || '',
            roti_or_cippo_notes: ev.roti_or_cippo_notes || '',
            follow_up_plan: ev.follow_up_plan || '',
            kirkpatrick_l1_score: ev.kirkpatrick_l1_score ?? '',
            kirkpatrick_l2_score: ev.kirkpatrick_l2_score ?? '',
            kirkpatrick_l3_behavior_score: ev.kirkpatrick_l3_behavior_score ?? '',
            kirkpatrick_l3_behavior_notes: ev.kirkpatrick_l3_behavior_notes || '',
            kirkpatrick_l4_result_score: ev.kirkpatrick_l4_result_score ?? '',
            kirkpatrick_l4_result_notes: ev.kirkpatrick_l4_result_notes || '',
        });
    };

    const handleCancelEditEvaluation = () => {
        setEditingEvalId(null);
        setEvalForm({ ...EMPTY_EVAL_FORM });
    };

    const handleDeleteEvaluation = async (ev) => {
        const ok = await confirmAction({
            title: 'Hapus Catatan Evaluasi?',
            text: `Evaluasi tahun ${ev.evaluation_year} untuk program "${ev.program_title}" akan dihapus.`,
            confirmText: 'Ya, Hapus',
        });
        if (!ok) return;
        try {
            await api.delete(`corpu/hcdp/evaluations/${ev.id}/`);
            if (editingEvalId === ev.id) handleCancelEditEvaluation();
            Toast().fire({ icon: 'success', title: 'Catatan evaluasi dihapus' });
            fetchWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menghapus catatan evaluasi' });
        }
    };

    const getProgramAnnualPlan = (prog, year) => {
        if (!prog) return { plannedParticipants: 0, totalParticipants5Yr: 0, plannedBudget: 0, totalBudget5Yr: 0, hasYearKey: false };
        const yrStr = String(year || new Date().getFullYear());
        const yt = prog.yearly_targets || {};
        const totalParticipants5Yr = Object.values(yt).reduce((acc, v) => acc + Number(v || 0), 0);
        const hasYearKey = yt[yrStr] !== undefined && yt[yrStr] !== null;
        const plannedParticipants = hasYearKey ? Number(yt[yrStr] || 0) : 0;
        const totalBudget5Yr = Number(prog.estimated_budget || 0);
        let plannedBudget = 0;
        if (totalBudget5Yr > 0) {
            if (totalParticipants5Yr > 0 && hasYearKey) {
                plannedBudget = Math.round((totalBudget5Yr * plannedParticipants) / totalParticipants5Yr);
            } else {
                plannedBudget = Math.round(totalBudget5Yr / 5);
            }
        }
        return { plannedParticipants, totalParticipants5Yr, plannedBudget, totalBudget5Yr, hasYearKey };
    };

    const buildSyncedEvalDraft = (programId, targetYear, baseForm = EMPTY_EVAL_FORM) => {
        if (!programId) {
            return { ...baseForm, hcdp_program: '' };
        }
        const prog = allPrograms.find((p) => String(p.id) === String(programId));
        const matched = lmsMetrics.find((m) => String(m.hcdp_program_id) === String(programId));
        const yr = Number(targetYear || baseForm.evaluation_year || new Date().getFullYear());
        if (!prog) {
            return { ...baseForm, hcdp_program: String(programId), evaluation_year: yr };
        }

        const { plannedParticipants: plannedYrVal, plannedBudget: estAnnualBudget, hasYearKey } = getProgramAnnualPlan(prog, yr);
        const plannedYr = hasYearKey ? plannedYrVal : null;
        const lmsEnrolled = Number(matched?.enrolled_count || 0);
        const idpPart = Number(matched?.idp_participants || 0);
        const actualPart = Math.max(lmsEnrolled, idpPart);
        const realizedPart = actualPart > 0 ? actualPart : (plannedYr !== null && plannedYr > 0 ? plannedYr : 0);

        const pathwayOk = prog.method === 'FORMAL' ? Boolean(prog.linked_course || prog.content_provider) : true;
        const scheduleQuotaOk = plannedYr && plannedYr > 0 ? (actualPart > 0 ? actualPart >= Math.ceil(plannedYr * 0.5) : true) : true;
        const methodLabel = prog.method_display || prog.method || '-';
        const pathwayLabel = prog.pathway_display || prog.pathway || '-';

        const orgTarget = [
            `Mendukung mandat/IKU: ${prog.mandate_title || '-'}`,
            `melalui penguatan kompetensi ${prog.competency_name || '-'} (${methodLabel} — ${pathwayLabel})`,
            `bagi ${prog.target_participants || 'pegawai sasaran'}`,
            plannedYr !== null ? `(Target ${yr}: ${plannedYr} org).` : '.',
            prog.learning_objective ? `Tujuan: ${prog.learning_objective}` : '',
        ].filter(Boolean).join(' ');

        const realParts = [];
        if (actualPart > 0 || Number(matched?.idp_realized_jp || 0) > 0) {
            realParts.push(`Terealisasi ${actualPart} peserta (LMS: ${lmsEnrolled} org, IDP: ${idpPart} org / ${matched?.idp_realized_jp || 0} JP)`);
        }
        if (Number(matched?.l2_learning_avg || 0) > 0) {
            const gainParts = [];
            if (Number(matched?.pre_test_avg || 0) > 0 || Number(matched?.post_test_avg || 0) > 0) {
                gainParts.push(`Pre ${matched.pre_test_avg}% → Post ${matched.post_test_avg}%`);
            }
            if (Number(matched?.n_gain_count || 0) > 0) {
                gainParts.push(`N-Gain ${matched.n_gain_avg}%`);
            }
            realParts.push(
                `rata-rata nilai kuis/L2 ${matched.l2_learning_avg}%${gainParts.length > 0 ? ` (${gainParts.join(', ')})` : ''}`
            );
        }
        if (Number(matched?.l3l4_count || 0) > 0) {
            realParts.push(`skor L3 Perilaku ${matched.avg_l3_behavior}/5 & L4 Dampak ${matched.avg_l4_result}/5 (${matched.l3l4_count} nilai Atasan)`);
        }
        const orgRealization = realParts.length > 0 ? `${realParts.join(', ')}.` : '';

        let rotiNotes = '';
        if (plannedYr && plannedYr > 0 && actualPart > 0) {
            const pct = Math.round((actualPart / plannedYr) * 100);
            const nGainNote = Number(matched?.n_gain_count || 0) > 0
                ? ` N-Gain L2 ${matched.n_gain_avg}% (${matched.pre_test_avg}% → ${matched.post_test_avg}%, ${matched.n_gain_count} peserta).`
                : '';
            rotiNotes = `Capaian peserta ${pct}% (${actualPart}/${plannedYr} target ${yr}); estimasi pagu ${formatRupiah(estAnnualBudget)}/tahun (${methodLabel}).${nGainNote}`;
        } else if (estAnnualBudget > 0) {
            rotiNotes = `Mengacu pagu rencana tahunan ${formatRupiah(estAnnualBudget)} (${methodLabel} — ${pathwayLabel}).`;
        } else {
            rotiNotes = `Menunggu pencatatan realisasi peserta & anggaran ${prog.competency_name} (${methodLabel} — ${pathwayLabel}) untuk analisis RoTI/CIPPO tahun ${yr}.`;
        }

        let followUp = '';
        if (actualPart === 0 && plannedYr && plannedYr > 0) {
            followUp = `Perlu percepatan penjadwalan & sosialisasi ${prog.competency_name} agar target ${plannedYr} peserta tahun ${yr} tercapai.`;
        } else if (Number(matched?.l3l4_count || 0) > 0) {
            followUp = `Lanjutkan pemantauan penerapan kompetensi di unit kerja (L3–L4) & diseminasi praktik baik.`;
        }

        const l1 = Number(matched?.kirkpatrick_avg || 0) > 0 ? String(matched.kirkpatrick_avg) : '';
        const l2 = Number(matched?.l2_learning_avg || 0) > 0 ? String(matched.l2_learning_avg) : '';
        const l3 = Number(matched?.avg_l3_behavior || 0) > 0 ? String(matched.avg_l3_behavior) : '';
        const l4 = Number(matched?.avg_l4_result || 0) > 0 ? String(matched.avg_l4_result) : '';

        return {
            ...baseForm,
            hcdp_program: String(programId),
            evaluation_year: yr,
            pathway_aligned: pathwayOk,
            schedule_and_quota_aligned: scheduleQuotaOk,
            budget_aligned: true,
            realized_participants: realizedPart,
            realized_budget: estAnnualBudget,
            objective_aligned: Boolean(prog.learning_objective),
            participant_aligned: Boolean(prog.target_participants),
            method_aligned: Boolean(prog.method),
            content_aligned: pathwayOk,
            org_target_description: orgTarget,
            org_realization_description: orgRealization,
            roti_or_cippo_notes: rotiNotes,
            follow_up_plan: followUp,
            kirkpatrick_l1_score: l1,
            kirkpatrick_l2_score: l2,
            kirkpatrick_l3_behavior_score: l3,
            kirkpatrick_l3_behavior_notes: l3 && Number(matched?.l3l4_count || 0) > 0
                ? `Rata-rata skor L3 perilaku kerja dari ${matched.l3l4_count} penilaian triwulanan Atasan di IDP.`
                : '',
            kirkpatrick_l4_result_score: l4,
            kirkpatrick_l4_result_notes: l4 && Number(matched?.l3l4_count || 0) > 0
                ? `Rata-rata skor L4 dampak ke IKU/kinerja unit dari ${matched.l3l4_count} penilaian triwulanan Atasan di IDP.`
                : '',
        };
    };

    const handleSelectEvalProgram = (val) => {
        if (editingEvalId) {
            setEvalForm((prev) => ({ ...prev, hcdp_program: val }));
            return;
        }
        const nextDraft = buildSyncedEvalDraft(val, evalForm.evaluation_year, EMPTY_EVAL_FORM);
        setEvalForm(nextDraft);
        if (val) {
            Toast().fire({
                icon: 'info',
                title: 'Isi Form 7–9 disesuaikan otomatis dari Formulir 4–6 & metrik LMS/IDP.',
            });
        }
    };

    const handleChangeEvalYear = (rawYear) => {
        if (!editingEvalId && evalForm.hcdp_program && /^\d{4}$/.test(String(rawYear || '').trim())) {
            const nextDraft = buildSyncedEvalDraft(evalForm.hcdp_program, Number(rawYear), evalForm);
            setEvalForm({ ...nextDraft, evaluation_year: rawYear });
            return;
        }
        setEvalForm((prev) => ({ ...prev, evaluation_year: rawYear }));
    };

    const handlePullLmsToEval = () => {
        if (!evalForm.hcdp_program) {
            Toast().fire({ icon: 'info', title: 'Pilih Program Pembelajaran HCDP terlebih dahulu' });
            return;
        }
        const synced = buildSyncedEvalDraft(evalForm.hcdp_program, evalForm.evaluation_year, evalForm);
        setEvalForm((prev) => ({
            ...prev,
            ...synced,
            // Preserve user's manual text if already edited in edit mode when non-empty
            org_target_description: editingEvalId && prev.org_target_description ? prev.org_target_description : synced.org_target_description,
            org_realization_description: editingEvalId && prev.org_realization_description ? prev.org_realization_description : synced.org_realization_description,
        }));
        Toast().fire({
            icon: 'success',
            title: 'Data Formulir 4–6, LMS (L1–L2), & IDP (L3–L4) berhasil disinkronkan ke Form 7–9.',
        });
    };

    const fetchRap = useCallback(async (yr = rapYear, unitId = rapUnitId, scope = rapScope) => {
        setRapLoading(true);
        try {
            const params = new URLSearchParams({ year: yr });
            if (unitId) params.set('unit_id', unitId);
            if (scope === 'IN_REVIEW') params.set('include_in_review', '1');
            const res = await api.get(`corpu/rap/unit-summary/?${params.toString()}`);
            setRapData(res.data || { units_summary: [], items: [] });
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memuat konsolidasi RAP Unit Kerja' });
        } finally {
            setRapLoading(false);
        }
    }, [api, rapYear, rapUnitId, rapScope]);

    useEffect(() => {
        if (activeStep === 'rap') {
            fetchRap(rapYear, rapUnitId, rapScope);
        }
    }, [activeStep, rapYear, rapUnitId, rapScope, fetchRap]);

    const handleExportRap = async () => {
        try {
            const params = new URLSearchParams({ year: rapYear, export: 'xlsx' });
            if (rapUnitId) params.set('unit_id', rapUnitId);
            if (rapScope === 'IN_REVIEW') params.set('include_in_review', '1');
            const res = await api.get(`corpu/rap/unit-summary/?${params.toString()}`, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `RAP_Unit_Kerja_${rapYear}.xlsx`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal mengekspor RAP Unit Kerja' });
        }
    };

    const handleCreateReentry = async (e) => {
        e.preventDefault();
        if (!selectedPeriodId) return;
        if (!reentryForm.user) {
            Toast().fire({ icon: 'warning', title: 'Pilih Pegawai Alumni terlebih dahulu' });
            return;
        }
        setSubmitting(true);
        try {
            const payload = {
                ...reentryForm,
                hcdp_period: Number(selectedPeriodId),
                user: Number(reentryForm.user),
                completion_year: Number(reentryForm.completion_year),
                target_placement_unit: reentryForm.target_placement_unit ? Number(reentryForm.target_placement_unit) : null,
                dissemination_target_date: reentryForm.dissemination_target_date || null,
            };
            if (editingReentryId) {
                await api.patch(`corpu/hcdp/reentry-plans/${editingReentryId}/`, payload);
                Toast().fire({ icon: 'success', title: 'Perubahan data Re-entry & Diseminasi Alumni tersimpan' });
            } else {
                await api.post('corpu/hcdp/reentry-plans/', payload);
                Toast().fire({ icon: 'success', title: 'Rencana Re-entry & Diseminasi Alumni berhasil ditambahkan' });
            }
            setEditingReentryId(null);
            setReentryForm({ ...EMPTY_REENTRY_FORM });
            fetchWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menyimpan rencana re-entry alumni' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleStartEditReentry = (rp) => {
        setEditingReentryId(rp.id);
        setReentryForm({
            user: rp.user ? String(rp.user) : '',
            program_type: rp.program_type || 'TUGAS_BELAJAR_S2',
            institution_and_major: rp.institution_and_major || '',
            completion_year: rp.completion_year || new Date().getFullYear(),
            target_placement_unit: rp.target_placement_unit ? String(rp.target_placement_unit) : '',
            target_role_or_position: rp.target_role_or_position || '',
            dissemination_type: rp.dissemination_type || 'NARASUMBER_INTERNAL',
            dissemination_topic: rp.dissemination_topic || '',
            dissemination_target_date: rp.dissemination_target_date || '',
            evidence_notes: rp.evidence_notes || '',
        });
    };

    const handleCancelEditReentry = () => {
        setEditingReentryId(null);
        setReentryForm({ ...EMPTY_REENTRY_FORM });
    };

    const handleDeleteReentry = async (rp) => {
        const ok = await confirmAction({
            title: 'Hapus Data Re-entry Alumni?',
            text: `Data re-entry & diseminasi untuk "${rp.user_name}" akan dihapus.`,
            confirmText: 'Ya, Hapus',
        });
        if (!ok) return;
        try {
            await api.delete(`corpu/hcdp/reentry-plans/${rp.id}/`);
            if (editingReentryId === rp.id) handleCancelEditReentry();
            Toast().fire({ icon: 'success', title: 'Data re-entry alumni dihapus' });
            fetchWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menghapus data re-entry alumni' });
        }
    };

    const handleUpdateReentryStatus = async (planId, newStatus) => {
        try {
            await api.patch(`corpu/hcdp/reentry-plans/${planId}/`, { dissemination_status: newStatus });
            Toast().fire({ icon: 'success', title: 'Status diseminasi diperbarui' });
            fetchWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memperbarui status diseminasi' });
        }
    };

    const handleLinkCourseToProgram = async (programId, courseId) => {
        try {
            await api.patch(`corpu/hcdp/programs/${programId}/`, {
                linked_course: courseId ? Number(courseId) : null,
            });
            Toast().fire({ icon: 'success', title: 'Tautan Kursus LMS pada program HCDP diperbarui' });
            fetchWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menautkan kursus LMS' });
        }
    };

    const handleLinkForumToProgram = async (programId, topicId) => {
        try {
            await api.patch(`corpu/hcdp/programs/${programId}/`, {
                linked_forum_topic: topicId ? Number(topicId) : null,
            });
            Toast().fire({ icon: 'success', title: 'Tautan Topik Forum Komunitas Belajar diperbarui' });
            fetchWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menautkan topik forum' });
        }
    };

    const handleGenerateForumTopics = async () => {
        setSubmitting(true);
        try {
            const res = await api.post('corpu/hcdp/programs/generate-forum-topics/');
            const st = res.data || {};
            Toast().fire({
                icon: 'success',
                title: `Topik Forum digenerate (+${st.created_topics || 0} baru, ${st.linked_programs || 0} ditautkan)`,
            });
            await fetchLookups();
            fetchWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menggenerate topik forum HCDP' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleFetchProgramEstimate = async (applyImmediately = false) => {
        setEstimatingProg(true);
        try {
            const res = await api.post('corpu/hcdp/programs/estimate-recommendation/', {
                target_participants: progForm.target_participants,
                method: progForm.method,
                pathway: progForm.pathway,
                competency_need_id: progForm.competency_need || null,
                years,
            });
            const est = res.data || {};
            setProgEstimate(est);
            if (applyImmediately) {
                const nextUnitCost = Number(est.unit_cost || 0);
                const nextTargets = est.yearly_targets || progForm.yearly_targets;
                const nextTotal = Object.values(nextTargets || {}).reduce((acc, v) => acc + Number(v || 0), 0);
                setUnitCostPerPerson(nextUnitCost);
                setAutoBudgetCalc(true);
                setProgForm((prev) => ({
                    ...prev,
                    yearly_targets: nextTargets,
                    estimated_budget: nextTotal * nextUnitCost,
                }));
                Toast().fire({
                    icon: 'success',
                    title: `Rekomendasi diterapkan (${nextTotal} peserta × ${formatRupiah(nextUnitCost)} = ${formatRupiah(nextTotal * nextUnitCost)})`,
                });
            }
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menghitung rekomendasi target & anggaran' });
        } finally {
            setEstimatingProg(false);
        }
    };

    useEffect(() => {
        if (activeStep !== 'form46') return;
        const timer = setTimeout(() => {
            handleFetchProgramEstimate(false);
        }, 300);
        return () => clearTimeout(timer);
    }, [activeStep, progForm.target_participants, progForm.method, progForm.pathway, progForm.competency_need]); // eslint-disable-line react-hooks/exhaustive-deps

    useEffect(() => {
        if (!autoBudgetCalc) return;
        const totalOrg = years.reduce((sum, y) => sum + Number(progForm.yearly_targets?.[String(y)] || 0), 0);
        const computed = totalOrg * Number(unitCostPerPerson || 0);
        setProgForm((prev) => (Number(prev.estimated_budget) === computed ? prev : { ...prev, estimated_budget: computed }));
    }, [autoBudgetCalc, progForm.yearly_targets, unitCostPerPerson]); // eslint-disable-line react-hooks/exhaustive-deps

    const mandates = workspace?.mandates || [];
    const allNeeds = mandates.flatMap((m) => (m.competency_needs || []).map((n) => ({ ...n, mandate_title: m.mandate_title })));
    const allPrograms = allNeeds.flatMap((n) => (n.learning_programs || []).map((p) => ({ ...p, competency_name: n.competency_name, mandate_title: n.mandate_title })));
    const years = workspace?.years || [2025, 2026, 2027, 2028, 2029];
    const stats = workspace?.stats || {};
    const currentPeriod = workspace?.period;

    const ikuOptions = useMemo(() => ([
        { value: '', label: '-- Input Manual / Tanpa Tautan IKU --' },
        ...ikus.map((i) => ({ value: String(i.id), label: `[${i.year}] ${i.code} — ${i.title}` })),
    ]), [ikus]);

    const orgUnitOptions = useMemo(() => ([
        { value: '', label: 'Instansi (Setjen DPD RI)' },
        ...orgUnits.map((u) => ({ value: String(u.id), label: u.name })),
    ]), [orgUnits]);

    const mandateOptions = useMemo(() => (
        mandates.map((m) => ({ value: String(m.id), label: m.mandate_title }))
    ), [mandates]);

    const competencyOptions = useMemo(() => ([
        { value: '', label: '-- Input Manual / Tanpa Tautan Kamus --' },
        ...competencies.map((c) => ({ value: String(c.id), label: `[${c.code}] ${c.name}` })),
    ]), [competencies]);

    const needOptions = useMemo(() => (
        allNeeds.map((n) => ({ value: String(n.id), label: `${n.competency_name} (${n.recommended_method})` }))
    ), [allNeeds]);

    const programOptions = useMemo(() => (
        allPrograms.map((p) => ({ value: String(p.id), label: `${p.competency_name} — ${p.pathway_display}` }))
    ), [allPrograms]);

    const courseOptions = useMemo(() => ([
        { value: '', label: '-- Penyelenggara Eksternal / Non-Kursus --' },
        ...courses.map((c) => ({ value: String(c.id), label: `${c.title} (${c.total_jam_pelatihan || 0} JP)` })),
    ]), [courses]);

    const forumTopicOptions = useMemo(() => ([
        { value: '', label: '-- Tanpa Tautan Topik Forum --' },
        ...forumTopics.map((ft) => ({ value: String(ft.id), label: ft.title })),
    ]), [forumTopics]);

    const userOptions = useMemo(() => (
        internalUsers.map((u) => ({ value: String(u.id), label: `${u.full_name || u.username}${u.nip ? ` (${u.nip})` : ''}` }))
    ), [internalUsers]);

    const targetParticipantOptions = useMemo(() => {
        const opts = [];
        const seen = new Set();
        const add = (val, label) => {
            const v = (val || '').trim();
            if (!v || seen.has(v)) return;
            seen.add(v);
            opts.push({ value: v, label });
        };
        [
            'Seluruh ASN Setjen DPD RI',
            'JPT Pratama & Pejabat Administrator',
            'Pejabat Pengawas',
            'Talent Pool / Kelompok Rencana Suksesi',
            'ASN Kantor Daerah',
            'Seluruh Jabatan Fungsional (JF)',
        ].forEach((g) => add(g, `[Umum] ${g}`));
        jobGroups.forEach((jg) => add(jg, `[Rumpun] ${jg}`));
        orgUnits.forEach((u) => add(u.name, `[Unit Kerja] ${u.name}`));
        jobTitles.forEach((jt) => add(jt, `[Jabatan] ${jt}`));
        internalUsers.forEach((u) => {
            const nameLabel = u.full_name || u.username;
            if (nameLabel) add(nameLabel, `[Pegawai] ${nameLabel}${u.nip ? ` (${u.nip})` : ''}`);
        });
        opts.push({ value: '__manual__', label: '+ Ketik Sasaran Peserta Manual...' });
        return opts;
    }, [jobGroups, orgUnits, jobTitles, internalUsers]);

    return (
        <div>
            {/* Compact Header */}
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                <div>
                    <h5 className="fw-bold mb-0">
                        <i className="fas fa-sitemap text-primary me-2"></i>
                        HCDP Tingkat Instansi (Kepka LAN 604/2025)
                    </h5>
                    <p className="text-muted small mb-0">
                        Rencana Pengembangan Kompetensi 5 Tahunan (Formulir 1–9), RAP Unit Kerja, &amp; Re-entry Alumni.
                    </p>
                </div>
                <div className="d-flex flex-wrap gap-1 align-items-center ms-auto justify-content-end">
                    <select
                        className="form-select form-select-sm"
                        style={{ width: 'auto', minWidth: '300px' }}
                        value={selectedPeriodId}
                        onChange={(e) => setSelectedPeriodId(e.target.value)}
                    >
                        <option value="">-- Pilih Periode HCDP --</option>
                        {periods.map((p) => (
                            <option key={p.id} value={p.id}>
                                {p.title} ({p.status_display})
                            </option>
                        ))}
                    </select>
                    {selectedPeriodId && (
                        <button type="button" className="btn btn-outline-primary btn-sm" onClick={handleStartEditPeriod} title="Ubah judul, tahun, atau ringkasan eksekutif dokumen HCDP aktif">
                            <i className="fas fa-edit me-1"></i> Edit Dokumen
                        </button>
                    )}
                    <button type="button" className="btn btn-primary btn-sm" onClick={handleOpenNewPeriod}>
                        <i className="fas fa-plus me-1"></i> Periode Baru
                    </button>
                    {selectedPeriodId && periods.length > 1 && (
                        <button
                            type="button"
                            className="btn btn-outline-info btn-sm text-dark"
                            onClick={handleCarryOverHCDPPeriod}
                            title="Salin Mandat, Gap, & Program dari periode HCDP 5 tahunan sebelumnya"
                        >
                            <i className="fas fa-level-up-alt me-1"></i> Carry-Over Periode
                        </button>
                    )}
                    {selectedPeriodId && (
                        <>
                            <button type="button" className="btn btn-outline-success btn-sm" onClick={handleExportExcel} title="Unduh rekapitulasi Excel Matriks Program & Pagu Anggaran 5 Tahun (Formulir 4–6)">
                                <i className="fas fa-file-excel me-1"></i> Ekspor Matriks 5–6 (.xlsx)
                            </button>
                            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={handleExportKerangkaDoc} title="Unduh naskah resmi HCDP Bab I–V dalam format Word (.doc) untuk penetapan PPK">
                                <i className="fas fa-file-word me-1"></i> Unduh Kerangka 1 (.doc)
                            </button>
                        </>
                    )}
                </div>
            </div>

            {/* Modal / Card Create / Edit Period */}
            {showNewPeriod && (
                <div className="card border-primary shadow-sm mb-4">
                    <div className="card-header bg-primary text-white fw-semibold d-flex justify-content-between align-items-center">
                        <span>{editingPeriodId ? 'Edit Dokumen Periode HCDP 5 Tahunan' : 'Buat Periode HCDP 5 Tahunan Baru'}</span>
                        <button type="button" className="btn btn-sm btn-light" onClick={() => { setShowNewPeriod(false); setEditingPeriodId(null); }}>Tutup</button>
                    </div>
                    <div className="card-body small">
                        <div className="mb-3 p-2 rounded bg-light border">
                            <div className="text-muted fw-semibold mb-1" style={{ fontSize: '0.73rem' }}>
                                <i className="fas fa-magic text-primary me-1"></i>
                                Contoh Siap Pakai (klik untuk mengisi draf dokumen HCDP 5 tahunan):
                            </div>
                            <div className="d-flex flex-wrap gap-1">
                                {PERIOD_TEMPLATES.map((tpl) => (
                                    <button
                                        key={tpl.id}
                                        type="button"
                                        className="btn btn-outline-primary btn-sm py-0 px-2"
                                        style={{ fontSize: '0.72rem' }}
                                        onClick={() => setPeriodForm((prev) => ({
                                            ...prev,
                                            title: tpl.title,
                                            start_year: tpl.start_year,
                                            end_year: tpl.end_year,
                                            executive_summary: tpl.executive_summary,
                                        }))}
                                    >
                                        {tpl.label}
                                    </button>
                                ))}
                            </div>
                        </div>
                        <form onSubmit={handleCreatePeriod} className="row g-3">
                            <div className="col-md-6">
                                <label className="form-label small fw-semibold mb-1">1. Judul Dokumen HCDP</label>
                                <input
                                    type="text"
                                    className="form-control form-control-sm"
                                    placeholder="Misal: HCDP Setjen DPD RI 2025-2029 (Persesjen HCDP)"
                                    value={periodForm.title}
                                    onChange={(e) => setPeriodForm({ ...periodForm, title: e.target.value })}
                                    required
                                />
                                <div className="text-muted mt-1" style={{ fontSize: '0.7rem' }}>Nama resmi dokumen induk pengembangan kompetensi 5 tahunan instansi.</div>
                            </div>
                            <div className="col-md-3">
                                <label className="form-label small fw-semibold mb-1">2. Tahun Mulai</label>
                                <input
                                    type="number"
                                    className="form-control form-control-sm"
                                    value={periodForm.start_year}
                                    onChange={(e) => setPeriodForm({ ...periodForm, start_year: Number(e.target.value) })}
                                    required
                                />
                            </div>
                            <div className="col-md-3">
                                <label className="form-label small fw-semibold mb-1">3. Tahun Akhir (Siklus 5 Thn)</label>
                                <input
                                    type="number"
                                    className="form-control form-control-sm"
                                    value={periodForm.end_year}
                                    onChange={(e) => setPeriodForm({ ...periodForm, end_year: Number(e.target.value) })}
                                    required
                                />
                            </div>
                            <div className="col-12">
                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-1">
                                    <label className="form-label small fw-semibold mb-0">4. Ringkasan Eksekutif &amp; Arah Strategis</label>
                                    <button
                                        type="button"
                                        className="btn btn-outline-secondary btn-sm py-0 px-2"
                                        style={{ fontSize: '0.7rem' }}
                                        onClick={() => setExecSummaryMode((m) => (m === 'points' ? 'raw' : 'points'))}
                                    >
                                        {execSummaryMode === 'points' ? 'Mode Teks Penuh' : 'Mode Pengantar & Poin'}
                                    </button>
                                </div>

                                {execSummaryMode === 'points' ? (
                                    (() => {
                                        const { prefix, items } = splitPriorityTextToEditor(periodForm.executive_summary);
                                        return (
                                            <div className="p-2 rounded bg-light border">
                                                <div className="mb-2">
                                                    <label className="form-label mb-1 text-muted" style={{ fontSize: '0.72rem' }}>
                                                        Kalimat Pengantar (Opsional):
                                                    </label>
                                                    <input
                                                        type="text"
                                                        className="form-control form-control-sm"
                                                        placeholder="Misal: Rencana Pengembangan Kompetensi ASN Setjen DPD RI 2025-2029 melalui:"
                                                        value={prefix}
                                                        onChange={(e) => {
                                                            setPeriodForm((prev) => ({
                                                                ...prev,
                                                                executive_summary: rebuildPriorityDirection(e.target.value, items),
                                                            }));
                                                        }}
                                                    />
                                                </div>
                                                <label className="form-label mb-1 text-muted" style={{ fontSize: '0.72rem' }}>
                                                    Poin Arah Strategis ((1), (2), dst.):
                                                </label>
                                                {items.map((pt, ptIdx) => (
                                                    <div key={ptIdx} className="input-group input-group-sm mb-1">
                                                        <span className="input-group-text fw-semibold text-primary">({ptIdx + 1})</span>
                                                        <input
                                                            type="text"
                                                            className="form-control"
                                                            placeholder={`Poin arah strategis ke-${ptIdx + 1}...`}
                                                            value={pt}
                                                            onChange={(e) => {
                                                                const nextItems = [...items];
                                                                nextItems[ptIdx] = e.target.value;
                                                                setPeriodForm((prev) => ({
                                                                    ...prev,
                                                                    executive_summary: rebuildPriorityDirection(prefix, nextItems),
                                                                }));
                                                            }}
                                                        />
                                                        {items.length > 1 && (
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-danger"
                                                                title="Hapus poin"
                                                                onClick={() => {
                                                                    const nextItems = items.filter((_, idx) => idx !== ptIdx);
                                                                    setPeriodForm((prev) => ({
                                                                        ...prev,
                                                                        executive_summary: rebuildPriorityDirection(prefix, nextItems),
                                                                    }));
                                                                }}
                                                            >
                                                                <i className="fas fa-times"></i>
                                                            </button>
                                                        )}
                                                    </div>
                                                ))}
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-primary btn-sm mt-1"
                                                    style={{ fontSize: '0.72rem' }}
                                                    onClick={() => {
                                                        const nextItems = [...items, ''];
                                                        setPeriodForm((prev) => ({
                                                            ...prev,
                                                            executive_summary: rebuildPriorityDirection(prefix, nextItems),
                                                        }));
                                                    }}
                                                >
                                                    <i className="fas fa-plus me-1"></i> Tambah Poin ({items.length + 1})
                                                </button>
                                            </div>
                                        );
                                    })()
                                ) : (
                                    <AutoResizeTextarea
                                        minRows={2}
                                        placeholder="Jelaskan fokus strategis pengembangan kompetensi ASN selama 5 tahun (misal: penguatan legislasi, transformasi digital, dan manajemen talenta)..."
                                        value={periodForm.executive_summary}
                                        onChange={(e) => setPeriodForm({ ...periodForm, executive_summary: e.target.value })}
                                    />
                                )}

                                {periodForm.executive_summary && (
                                    <div className="mt-2 p-2 rounded bg-info-subtle border">
                                        <div className="fw-semibold text-dark mb-1" style={{ fontSize: '0.71rem' }}>
                                            Pratinjau Kartu Poin (ketika disinkronkan ke Siklus IDP Pegawai):
                                        </div>
                                        <div className="row g-1">
                                            {parsePriorityPoints(periodForm.executive_summary).map((pt, idx) => (
                                                <div key={idx} className="col-md-6">
                                                    <div className="px-2 py-1 rounded bg-white border text-dark h-100" style={{ fontSize: '0.7rem' }}>
                                                        {pt}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}

                                {editingPeriodId && (
                                    <div className="form-check mt-2">
                                        <input
                                            type="checkbox"
                                            className="form-check-input"
                                            id="syncHcdpToIdp"
                                            checked={periodForm.sync_to_idp !== false}
                                            onChange={(e) => setPeriodForm({ ...periodForm, sync_to_idp: e.target.checked })}
                                        />
                                        <label className="form-check-label small text-muted" htmlFor="syncHcdpToIdp">
                                            Sinkronkan otomatis ke <strong>Arah Prioritas Pembelajaran Instansi</strong> pada Siklus IDP Pegawai yang tertaut
                                        </label>
                                    </div>
                                )}
                            </div>
                            <div className="col-12 d-flex justify-content-end gap-2">
                                <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => { setShowNewPeriod(false); setEditingPeriodId(null); }}>
                                    Batal
                                </button>
                                <button type="submit" className="btn btn-primary btn-sm" disabled={submitting}>
                                    <i className="fas fa-save me-1"></i> {editingPeriodId ? 'Simpan Perubahan Dokumen' : 'Simpan Periode Baru'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* Panduan Penyusunan HCDP 5 Tahunan */}
            <div className="alert alert-primary bg-primary-subtle border-primary-subtle py-2 px-3 mb-3 small text-dark">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <div className="fw-bold">
                        <i className="fas fa-book-reader text-primary me-1"></i>
                        Panduan Penyusunan HCDP 5 Tahunan (Kepka LAN 604/2025)
                    </div>
                    <div className="d-flex flex-wrap gap-1">
                        <button
                            type="button"
                            className="btn btn-outline-info btn-sm py-0 px-2 text-dark"
                            style={{ fontSize: '0.73rem' }}
                            onClick={() => setShowHcdpGlossary((prev) => !prev)}
                        >
                            <i className="fas fa-book-open me-1"></i>
                            {showHcdpGlossary ? 'Sembunyikan Kamus Istilah' : 'Kamus Singkatan & Istilah Utama (8)'}
                        </button>
                        <button
                            type="button"
                            className="btn btn-outline-primary btn-sm py-0 px-2"
                            style={{ fontSize: '0.73rem' }}
                            onClick={() => setShowHcdpGuide((prev) => !prev)}
                        >
                            <i className="fas fa-info-circle me-1"></i>
                            {showHcdpGuide ? 'Sembunyikan Alur Formulir 1–9' : 'Lihat Alur Formulir 1–9 & Peran'}
                        </button>
                    </div>
                </div>
                <div className="mt-1" style={{ fontSize: '0.77rem' }}>
                    Susun rencana pengembangan kompetensi instansi secara berurutan dari <strong>Form 1 (Mandat)</strong> → <strong>Form 2–3 (Gap)</strong> → <strong>Form 4–6 ({stats.total_programs || 0} Program &amp; Tautan LMS/Forum)</strong> → <strong>Form 7–9 (Evaluasi Kirkpatrick L1–L4)</strong>, lalu sahkan melalui <strong>Verifikasi CLO</strong> dan <strong>Penetapan PPK</strong>.
                </div>
                {showHcdpGlossary && (
                    <div className="row g-1 mt-2 pt-2 border-top border-primary-subtle" style={{ fontSize: '0.72rem' }}>
                        {HCDP_OVERVIEW_GLOSSARY.map((item) => (
                            <div key={item.term} className="col-md-6 col-xl-3">
                                <div className="bg-white rounded p-2 border border-primary-subtle h-100">
                                    <div><span className="fw-bold text-primary">{item.term}</span> <span className="text-dark fw-semibold">({item.full})</span></div>
                                    <div className="text-success fw-semibold" style={{ fontSize: '0.69rem' }}>{item.idLabel}</div>
                                    <div className="text-muted mt-1">{item.desc}</div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
                {showHcdpGuide && (
                    <div className="row g-2 mt-2 pt-2 border-top border-primary-subtle" style={{ fontSize: '0.74rem' }}>
                        <div className="col-md-4">
                            <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                <strong className="text-primary d-block">1. Mandat &amp; Gap (Form 1–3)</strong>
                                Petakan sasaran strategis Renstra/IKU dan masalah pembelajaran (<em>learning problem</em>) unit kerja menjadi kebutuhan kompetensi.
                            </div>
                        </div>
                        <div className="col-md-4">
                            <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                <strong className="text-primary d-block">2. Program &amp; Tautan LMS (Form 4–6)</strong>
                                Rancang metode belajar (Formal/Social/Experiential), target peserta 5 tahun, estimasi anggaran, serta tautkan ke Kursus LMS/Topik Forum.
                            </div>
                        </div>
                        <div className="col-md-4">
                            <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                <strong className="text-primary d-block">3. Evaluasi, RAP Unit &amp; Re-entry</strong>
                                Pantau realisasi Kirkpatrick L1–L4, Rencana Aksi Pembelajaran (RAP) unit kerja, serta diseminasi alumni tugas belajar S2/S3.
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {!selectedPeriodId ? (
                <div className="alert alert-info">
                    Belum ada periode HCDP yang dipilih. Klik <strong>Periode Baru</strong> untuk memulai penyusunan HCDP 5 Tahunan Setjen DPD RI.
                </div>
            ) : loading && !workspace ? (
                <div className="text-center py-5">Memuat workspace HCDP...</div>
            ) : (
                <>
                    {/* KPI Summary & Approval Bar */}
                    <div className="row g-3 mb-4">
                        <div className="col-md-2 col-6">
                            <div
                                className={`card border-0 shadow-sm h-100 ${activeStep === 'form1' ? 'border border-primary bg-primary-subtle' : ''}`}
                                style={{ cursor: 'pointer' }}
                                onClick={() => setActiveStep('form1')}
                                title="Klik untuk membuka Langkah 1: Form 1 Mandat"
                            >
                                <div className="card-body py-3">
                                    <div className="text-muted small">Mandat (Form 1)</div>
                                    <div className="h4 fw-bold mb-0">{stats.mandates_count || 0}</div>
                                </div>
                            </div>
                        </div>
                        <div className="col-md-2 col-6">
                            <div
                                className={`card border-0 shadow-sm h-100 ${activeStep === 'form46' ? 'border border-primary bg-primary-subtle' : ''}`}
                                style={{ cursor: 'pointer' }}
                                onClick={() => setActiveStep('form46')}
                                title="Klik untuk membuka Langkah 3: Form 4–6 Program"
                            >
                                <div className="card-body py-3">
                                    <div className="text-muted small">Program (Form 4-6)</div>
                                    <div className="h4 fw-bold mb-0">{stats.total_programs || 0}</div>
                                </div>
                            </div>
                        </div>
                        <div className="col-md-2 col-6">
                            <div
                                className="card border-0 shadow-sm h-100"
                                style={{ cursor: 'pointer' }}
                                onClick={() => setActiveStep('form46')}
                                title="Klik untuk meninjau status verifikasi CLO pada Program"
                            >
                                <div className="card-body py-3">
                                    <div className="text-muted small">Verifikasi CLO</div>
                                    <div className="h4 fw-bold text-info mb-0">{stats.verified_clo_count || 0}</div>
                                </div>
                            </div>
                        </div>
                        <div className="col-md-3 col-6">
                            <div className="card border-0 shadow-sm h-100">
                                <div className="card-body py-3">
                                    <div className="text-muted small">Estimasi Anggaran 5 Tahun</div>
                                    <div className="h5 fw-bold text-success mb-0">{formatRupiah(stats.total_budget)}</div>
                                </div>
                            </div>
                        </div>
                        <div className="col-md-3">
                            <div className="card border-0 shadow-sm h-100">
                                <div className="card-body py-2 d-flex flex-column justify-content-center gap-1">
                                    <div className="d-flex justify-content-between align-items-center small">
                                        <span className="fw-semibold">Status Dokumen:</span>
                                        <span className={`badge ${currentPeriod?.status === 'APPROVED_PPK' ? 'bg-success' : 'bg-warning text-dark'}`}>
                                            {currentPeriod?.status_display}
                                        </span>
                                    </div>
                                    {currentPeriod?.sk_number && (
                                        <div className="text-muted" style={{ fontSize: '0.7rem' }}>
                                            <strong>SK PPK:</strong> {currentPeriod.sk_number}
                                        </div>
                                    )}
                                    <div className="d-flex gap-1 mt-1">
                                        <button type="button" className="btn btn-outline-info btn-sm flex-fill" onClick={handleVerifyCLO} title="Tahap 1: Verifikasi keselarasan program oleh Chief Learning Officer (CLO)">
                                            1. Verifikasi CLO
                                        </button>
                                        <button type="button" className="btn btn-success btn-sm flex-fill" onClick={handleApprovePPK} title="Tahap 2: Penetapan resmi dokumen HCDP oleh Pejabat Pembina Kepegawaian (PPK)">
                                            2. Tetapkan PPK
                                        </button>
                                    </div>
                                    <input
                                        type="text"
                                        className="form-control form-control-sm mt-1"
                                        placeholder="No. SK Penetapan PPK (opsional)"
                                        value={skNumber}
                                        onChange={(e) => setSkNumber(e.target.value)}
                                    />
                                </div>
                            </div>
                        </div>
                    </div>

                    {currentPeriod?.executive_summary && (
                        <div className="alert alert-light border py-2 px-3 mb-3 small">
                            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                <span className="fw-semibold text-dark">
                                    <i className="fas fa-bullseye text-primary me-1"></i>
                                    Arah Strategis &amp; Ringkasan Eksekutif: <span className="fw-normal text-muted">{currentPeriod.title}</span>
                                </span>
                                <button
                                    type="button"
                                    className="btn btn-outline-secondary btn-sm py-0 px-2"
                                    style={{ fontSize: '0.71rem' }}
                                    onClick={() => setShowExecSummary((prev) => !prev)}
                                >
                                    {showExecSummary ? 'Tutup Ringkasan' : 'Baca Ringkasan Eksekutif'}
                                </button>
                            </div>
                            {showExecSummary && (
                                <div className="mt-2 pt-2 border-top">
                                    {(() => {
                                        const { prefix } = splitPriorityTextToEditor(currentPeriod.executive_summary);
                                        const pts = parsePriorityPoints(currentPeriod.executive_summary);
                                        return (
                                            <>
                                                {prefix && (
                                                    <div className="px-2 py-1 rounded bg-primary-subtle border border-primary-subtle text-dark mb-2" style={{ fontSize: '0.74rem' }}>
                                                        <strong className="text-primary">Arah Strategis HCDP 5 Tahunan:</strong> {prefix}
                                                    </div>
                                                )}
                                                <div className="row g-1">
                                                    {pts.map((pt, idx) => (
                                                        <div key={idx} className="col-md-6">
                                                            <div className="px-2 py-1 rounded bg-white border text-dark h-100" style={{ fontSize: '0.73rem' }}>
                                                                {pt}
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            </>
                                        );
                                    })()}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Monitoring Target Kompetensi Generik Nasional (SE Kepala LAN No. 9/K.1/HKM.02.2/2025) */}
                    {workspace?.se_lan_9_2025_monitoring?.items?.length > 0 && (
                        <div className="card border-0 shadow-sm mb-3">
                            <div className="card-header bg-white py-2 px-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
                                <div className="d-flex flex-wrap align-items-center gap-2">
                                    <span className="fw-bold text-dark small">
                                        <i className="fas fa-flag-checkered text-primary me-1"></i>
                                        Monitoring Target Kompetensi Generik Nasional ({workspace.se_lan_9_2025_monitoring.regulation})
                                    </span>
                                    <span className="badge bg-light text-dark border" style={{ fontSize: '0.7rem' }}>
                                        Populasi ASN Internal Aktif: {workspace.se_lan_9_2025_monitoring.total_asn || 0} Pegawai
                                    </span>
                                </div>
                                <div className="d-flex flex-wrap align-items-center gap-1 ms-auto justify-content-end">
                                    <button
                                        type="button"
                                        className="btn btn-outline-success btn-sm py-0 px-2"
                                        style={{ fontSize: '0.71rem' }}
                                        onClick={handleExportSeLanExcel}
                                        title="Unduh Laporan Capaian SE LAN 9/2025 format Excel (.xlsx)"
                                    >
                                        <i className="fas fa-file-excel me-1"></i>Ekspor Excel
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-outline-danger btn-sm py-0 px-2"
                                        style={{ fontSize: '0.71rem' }}
                                        onClick={handleExportSeLanPdf}
                                        title="Unduh Laporan Capaian SE LAN 9/2025 format PDF"
                                    >
                                        <i className="fas fa-file-pdf me-1"></i>Ekspor PDF
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-outline-secondary btn-sm py-0 px-2"
                                        style={{ fontSize: '0.71rem' }}
                                        onClick={() => setShowSeLanMonitoring((prev) => !prev)}
                                    >
                                        {showSeLanMonitoring ? 'Sembunyikan' : 'Tampilkan Monitoring'}
                                    </button>
                                </div>
                            </div>
                            {showSeLanMonitoring && (
                                <div className="card-body py-2 px-3">
                                    <div className="row g-2">
                                        {workspace.se_lan_9_2025_monitoring.items.map((item) => {
                                            const pctRelativeToTarget = item.target_pct > 0
                                                ? Math.min(100, Math.round((item.realized_pct / item.target_pct) * 100))
                                                : 0;
                                            const isSelected = selectedSeLanKey === item.key;
                                            return (
                                                <div key={item.key} className="col-12 col-md-6 col-xl">
                                                    <div
                                                        className={`border rounded-3 p-2 h-100 ${isSelected ? 'border-primary bg-primary-subtle shadow-sm' : 'bg-light-subtle'}`}
                                                        style={{ cursor: 'pointer' }}
                                                        title="Klik untuk melihat drill-down realisasi per Unit Kerja"
                                                        onClick={() => setSelectedSeLanKey((prev) => (prev === item.key ? '' : item.key))}
                                                    >
                                                        <div className="d-flex justify-content-between align-items-start gap-1 mb-1">
                                                            <div className="fw-semibold text-dark" style={{ fontSize: '0.78rem', lineHeight: 1.25 }}>
                                                                {item.title}
                                                            </div>
                                                            <span
                                                                className={`badge flex-shrink-0 ${item.is_target_met ? 'bg-success' : 'bg-warning text-dark'}`}
                                                                style={{ fontSize: '0.66rem' }}
                                                            >
                                                                {item.is_target_met ? 'Tercapai' : `Target ${item.target_pct}%`}
                                                            </span>
                                                        </div>
                                                        <div className="text-muted mb-1" style={{ fontSize: '0.68rem' }}>
                                                            Kode SKJ: {(item.competency_codes || []).join(', ')}
                                                        </div>
                                                        <div className="d-flex justify-content-between align-items-baseline mb-1" style={{ fontSize: '0.74rem' }}>
                                                            <span>
                                                                Realisasi: <strong className={item.is_target_met ? 'text-success' : 'text-primary'}>{item.realized_pct}%</strong>{' '}
                                                                <span className="text-muted">({item.realized_asn_count}/{item.target_asn_count} ASN)</span>
                                                            </span>
                                                        </div>
                                                        <div className="progress mb-1" style={{ height: '6px' }}>
                                                            <div
                                                                className={`progress-bar ${item.is_target_met ? 'bg-success' : 'bg-primary'}`}
                                                                role="progressbar"
                                                                style={{ width: `${pctRelativeToTarget}%` }}
                                                                aria-valuenow={pctRelativeToTarget}
                                                                aria-valuemin="0"
                                                                aria-valuemax="100"
                                                            />
                                                        </div>
                                                        <div className="d-flex justify-content-between text-muted" style={{ fontSize: '0.67rem' }}>
                                                            <span>IDP: {item.planned_asn_count} ASN ({item.planned_pct}%)</span>
                                                            <span>{isSelected ? 'Tutup Unit ▲' : 'Detail Unit ▼'}</span>
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                    {(() => {
                                        const activeItem = workspace.se_lan_9_2025_monitoring.items.find((x) => x.key === selectedSeLanKey);
                                        if (!activeItem) return null;
                                        const rows = activeItem.unit_breakdown || [];
                                        return (
                                            <div className="mt-3 pt-2 border-top">
                                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                                                    <span className="fw-semibold small text-dark">
                                                        <i className="fas fa-building text-primary me-1"></i>
                                                        Drill-down Realisasi per Unit Kerja — {activeItem.title} (Target Nasional: {activeItem.target_pct}%)
                                                    </span>
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                        style={{ fontSize: '0.7rem' }}
                                                        onClick={() => setSelectedSeLanKey('')}
                                                    >
                                                        Tutup
                                                    </button>
                                                </div>
                                                {rows.length === 0 ? (
                                                    <div className="text-muted small">Belum ada data ASN per unit kerja.</div>
                                                ) : (
                                                    <div className="table-responsive" style={{ maxHeight: '260px' }}>
                                                        <table className="table table-sm table-hover align-middle mb-0" style={{ fontSize: '0.76rem' }}>
                                                            <thead className="table-light sticky-top">
                                                                <tr>
                                                                    <th>Unit Kerja</th>
                                                                    <th className="text-center">Total ASN</th>
                                                                    <th className="text-center">Rencana IDP</th>
                                                                    <th className="text-center">Realisasi</th>
                                                                    <th style={{ minWidth: '140px' }}>Capaian vs Target ({activeItem.target_pct}%)</th>
                                                                    <th className="text-center">Status</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody>
                                                                {rows.map((u) => {
                                                                    const barPct = activeItem.target_pct > 0
                                                                        ? Math.min(100, Math.round((u.realized_pct / activeItem.target_pct) * 100))
                                                                        : 0;
                                                                    return (
                                                                        <tr key={u.unit_name}>
                                                                            <td className="fw-medium">{u.unit_name}</td>
                                                                            <td className="text-center">{u.total_asn}</td>
                                                                            <td className="text-center">{u.planned_asn_count}</td>
                                                                            <td className="text-center fw-semibold">{u.realized_asn_count} ({u.realized_pct}%)</td>
                                                                            <td>
                                                                                <div className="progress" style={{ height: '6px' }}>
                                                                                    <div
                                                                                        className={`progress-bar ${u.is_target_met ? 'bg-success' : 'bg-warning'}`}
                                                                                        style={{ width: `${barPct}%` }}
                                                                                    />
                                                                                </div>
                                                                            </td>
                                                                            <td className="text-center">
                                                                                <span className={`badge ${u.is_target_met ? 'bg-success' : 'bg-warning text-dark'}`} style={{ fontSize: '0.66rem' }}>
                                                                                    {u.is_target_met ? 'Tercapai' : `Gap ${u.gap_pct}%`}
                                                                                </span>
                                                                            </td>
                                                                        </tr>
                                                                    );
                                                                })}
                                                            </tbody>
                                                        </table>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })()}
                                </div>
                            )}
                        </div>
                    )}

                    {/* Compact Step / Tab Bar */}
                    {(() => {
                        const evalYr = Number(evalForm.evaluation_year || new Date().getFullYear());
                        const evaluatedIds = new Set(
                            evaluations
                                .filter((e) => Number(e.evaluation_year) === evalYr)
                                .map((e) => Number(e.hcdp_program))
                        );
                        const pendingEvalCount = allPrograms.filter((p) => {
                            const tgt = Number((p.yearly_targets || {})[String(evalYr)] || 0);
                            return tgt > 0 && !evaluatedIds.has(Number(p.id));
                        }).length;

                        return (
                            <div className="bg-white border rounded-3 p-2 shadow-sm mb-3">
                                <div className="corpu-stepper-bar mb-0">
                                    {[
                                        { key: 'form1', num: '1', label: 'Form 1: Mandat', count: mandates.length },
                                        { key: 'form23', num: '2', label: 'Form 2–3: Gap', count: allNeeds.length },
                                        { key: 'form46', num: '3', label: 'Form 4–6: Program', count: allPrograms.length },
                                        { key: 'form79', num: '4', label: 'Form 7–9: Evaluasi', count: evaluations.length, pendingAlert: pendingEvalCount },
                                        { key: 'rap', num: '5', label: 'RAP Unit Kerja', count: null },
                                        { key: 'reentry', num: '6', label: 'Re-entry S2/S3', count: reentryPlans.length },
                                    ].map((tab, idx, arr) => {
                                        const isActive = activeStep === tab.key;
                                        return (
                                            <React.Fragment key={tab.key}>
                                                <button
                                                    type="button"
                                                    className={`idp-step-pill ${isActive ? 'active' : ''}`}
                                                    title={`${tab.num}. ${tab.label}${tab.count !== null ? ` (${tab.count})` : ''}`}
                                                    onClick={() => setActiveStep(tab.key)}
                                                >
                                                    <span className="d-flex align-items-center gap-1" style={{ minWidth: 0, lineHeight: 1.2 }}>
                                                        <span
                                                            className={`badge rounded-pill flex-shrink-0 ${isActive ? 'bg-white text-dark' : 'bg-light text-secondary border'}`}
                                                            style={{ fontSize: '0.66rem', minWidth: '18px' }}
                                                        >
                                                            {tab.num}
                                                        </span>
                                                        <span style={{ whiteSpace: 'normal', wordBreak: 'break-word' }}>{tab.label}</span>
                                                    </span>
                                                    {(tab.pendingAlert || 0) > 0 ? (
                                                        <span
                                                            className="badge bg-danger text-white rounded-pill flex-shrink-0 ms-1"
                                                            style={{ fontSize: '0.65rem' }}
                                                            title={`${tab.pendingAlert} program bertarget ${evalYr} belum dievaluasi (${tab.count} sudah dievaluasi)`}
                                                        >
                                                            {tab.pendingAlert}
                                                        </span>
                                                    ) : tab.count !== null && (
                                                        <span
                                                            className={`badge rounded-pill flex-shrink-0 ${isActive ? 'bg-white bg-opacity-25 text-white' : 'bg-secondary-subtle text-dark'}`}
                                                            style={{ fontSize: '0.66rem' }}
                                                        >
                                                            {tab.count}
                                                        </span>
                                                    )}
                                                </button>
                                                {idx < arr.length - 1 && (
                                                    <i
                                                        className="fas fa-chevron-right text-muted d-none d-xl-inline"
                                                        style={{ fontSize: '0.68rem' }}
                                                        aria-hidden="true"
                                                    ></i>
                                                )}
                                            </React.Fragment>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })()}

                    {/* STEP 1: FORMULIR 1 */}
                    {activeStep === 'form1' && (
                        <div>
                            {/* Panduan Khusus Formulir 1 */}
                            <div className="alert alert-light border py-2 px-3 mb-3 small">
                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                    <span className="fw-bold text-dark">
                                        <i className="fas fa-compass text-primary me-1"></i>
                                        Panduan Formulir 1 — Analisis Organisasi (Kepka LAN 604/2025)
                                    </span>
                                    <button
                                        type="button"
                                        className="btn btn-outline-primary btn-sm py-0 px-2"
                                        style={{ fontSize: '0.72rem' }}
                                        onClick={() => setShowForm1Guide((prev) => !prev)}
                                    >
                                        {showForm1Guide ? 'Sembunyikan Penjelasan Kolom' : 'Lihat Penjelasan Kolom Form 1'}
                                    </button>
                                </div>
                                {showForm1Guide && (
                                    <div className="row g-2 mt-2 pt-2 border-top" style={{ fontSize: '0.74rem' }}>
                                        <div className="col-md-4">
                                            <div className="bg-light rounded p-2 border h-100">
                                                <strong className="text-primary d-block">1. Mandat &amp; Tautan IKU Renstra</strong>
                                                Pilih sasaran dari Master IKU Renstra atau ketik manual mandat kelembagaan yang menjadi acuan pengembangan kompetensi 5 tahunan.
                                            </div>
                                        </div>
                                        <div className="col-md-4">
                                            <div className="bg-light rounded p-2 border h-100">
                                                <strong className="text-primary d-block">2. Learning vs Non-Learning Problem</strong>
                                                <strong>Learning Problem</strong> = masalah kompetensi/keterampilan yang diatasi lewat pelatihan/belajar. <strong>Non-Learning Problem</strong> = kendala SOP, sistem IT, atau formasi SDM.
                                            </div>
                                        </div>
                                        <div className="col-md-4">
                                            <div className="bg-light rounded p-2 border h-100">
                                                <strong className="text-primary d-block">3. Cakupan &amp; CoE Nasional</strong>
                                                Pilih <em>Mandat Instansi</em> untuk prioritas internal Setjen DPD RI, atau centang <em>CoE Nasional</em> bila menjadi rujukan praktik baik lintas instansi.
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Kartu Ringkasan Formulir 1 */}
                            <div className="row g-2 mb-3 small">
                                {[
                                    { key: '', label: 'Total Mandat Form 1', count: mandates.length, cls: 'text-dark' },
                                    { key: 'INSTANSI', label: 'Mandat Instansi', count: mandates.filter((m) => m.scope === 'INSTANSI').length, cls: 'text-primary' },
                                    { key: 'NASIONAL', label: 'Mandat Nasional / Keduanya', count: mandates.filter((m) => m.scope !== 'INSTANSI').length, cls: 'text-info' },
                                    { key: 'COE', label: 'Lingkup CoE Nasional', count: mandates.filter((m) => m.is_center_of_excellence).length, cls: 'text-warning' },
                                ].map((card) => {
                                    const isSel = mandateScopeFilter === card.key;
                                    return (
                                        <div key={card.key || 'all'} className="col-6 col-md-3">
                                            <div
                                                className={`p-2 rounded bg-white border shadow-sm h-100 ${isSel ? 'border-primary bg-primary-subtle' : ''}`}
                                                style={{ cursor: 'pointer' }}
                                                onClick={() => {
                                                    setMandatePage(1);
                                                    setMandateScopeFilter((prev) => (prev === card.key ? '' : card.key));
                                                }}
                                            >
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>{card.label}</div>
                                                <div className={`fw-bold fs-6 ${card.cls}`}>{card.count} Mandat</div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            <div className="row g-4">
                                <div className="col-lg-4">
                                    <div className="card border-0 shadow-sm">
                                        <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center">
                                            <span>
                                                <i className={`fas ${editingMandateId ? 'fa-edit text-warning' : 'fa-plus-circle text-primary'} me-2`}></i>
                                                {editingMandateId ? 'Edit Mandat (Formulir 1)' : 'Tambah Mandat / Sasaran Strategis'}
                                            </span>
                                            {editingMandateId && (
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                    style={{ fontSize: '0.72rem' }}
                                                    onClick={() => {
                                                        setEditingMandateId(null);
                                                        setMandateForm({ iku: '', mandate_title: '', scope: 'INSTANSI', responsible_unit: '', learning_problem: '', non_learning_problem: '', is_center_of_excellence: false });
                                                    }}
                                                >
                                                    Batal Edit
                                                </button>
                                            )}
                                        </div>
                                        <div className="card-body small">
                                            {!editingMandateId && (
                                                <div className="mb-3 p-2 rounded bg-light border">
                                                    <div className="text-muted fw-semibold mb-1" style={{ fontSize: '0.71rem' }}>
                                                        Contoh Siap Pakai (Klik untuk memuat ke form):
                                                    </div>
                                                    <div className="d-flex flex-wrap gap-1">
                                                        {MANDATE_TEMPLATES.map((tpl) => (
                                                            <button
                                                                key={tpl.id}
                                                                type="button"
                                                                className="btn btn-outline-primary btn-sm py-0 px-2"
                                                                style={{ fontSize: '0.7rem' }}
                                                                onClick={() => {
                                                                    setMandateForm((prev) => ({
                                                                        ...prev,
                                                                        mandate_title: tpl.mandate_title,
                                                                        scope: tpl.scope,
                                                                        learning_problem: tpl.learning_problem,
                                                                        non_learning_problem: tpl.non_learning_problem,
                                                                        is_center_of_excellence: tpl.is_center_of_excellence,
                                                                    }));
                                                                    Toast().fire({ icon: 'info', title: `${tpl.label} dimuat. Silakan sesuaikan.` });
                                                                }}
                                                            >
                                                                <i className="fas fa-magic me-1"></i>{tpl.label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                            <form onSubmit={handleCreateMandate}>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">1. Tautkan IKU / Renstra (Opsional)</label>
                                                    <SearchableSelect
                                                        options={ikuOptions}
                                                        value={mandateForm.iku}
                                                        onChange={(val) => {
                                                            const selectedIku = ikus.find((i) => String(i.id) === val);
                                                            setMandateForm({
                                                                ...mandateForm,
                                                                iku: val,
                                                                mandate_title: selectedIku ? selectedIku.title : mandateForm.mandate_title,
                                                                responsible_unit: selectedIku?.organization_unit ? String(selectedIku.organization_unit) : mandateForm.responsible_unit,
                                                            });
                                                        }}
                                                        placeholder="-- Input Manual / Pilih IKU Renstra --"
                                                        searchPlaceholder="Cari kode atau judul IKU..."
                                                    />
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">2. Mandat / Tujuan / Sasaran</label>
                                                    <AutoResizeTextarea
                                                        minRows={2}
                                                        placeholder="Misal: Meningkatnya kualitas penyusunan Naskah Akademik dan legislasi RUU..."
                                                        value={mandateForm.mandate_title}
                                                        onChange={(e) => setMandateForm({ ...mandateForm, mandate_title: e.target.value })}
                                                        required
                                                    />
                                                </div>
                                                <div className="row g-2 mb-2">
                                                    <div className="col-6">
                                                        <label className="form-label fw-semibold mb-1">3. Cakupan Mandat</label>
                                                        <select
                                                            className="form-select form-select-sm"
                                                            value={mandateForm.scope}
                                                            onChange={(e) => setMandateForm({ ...mandateForm, scope: e.target.value })}
                                                        >
                                                            {SCOPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                                                        </select>
                                                    </div>
                                                    <div className="col-6">
                                                        <label className="form-label fw-semibold mb-1">4. Unit Penanggungjawab</label>
                                                        <SearchableSelect
                                                            options={orgUnitOptions}
                                                            value={mandateForm.responsible_unit}
                                                            onChange={(val) => setMandateForm({ ...mandateForm, responsible_unit: val })}
                                                            placeholder="Instansi (Setjen)"
                                                            searchPlaceholder="Cari unit kerja..."
                                                        />
                                                    </div>
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">5. Learning Problem (Solusi Pembelajaran)</label>
                                                    <AutoResizeTextarea
                                                        minRows={3}
                                                        placeholder="Masalah kesenjangan kompetensi yang diatasi lewat pelatihan/coaching. Gunakan baris baru (Enter) atau awali tanda - untuk tiap poin."
                                                        value={mandateForm.learning_problem}
                                                        onChange={(e) => setMandateForm({ ...mandateForm, learning_problem: e.target.value })}
                                                        required
                                                    />
                                                    <div className="text-muted mt-1" style={{ fontSize: '0.69rem' }}>
                                                        Tips: Tekan <strong>Enter</strong> atau awali dengan tanda <code>-</code> (strip) untuk membuat daftar poin otomatis.
                                                    </div>
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">6. Non-Learning Problem (Sistem/SOP/SDM)</label>
                                                    <AutoResizeTextarea
                                                        minRows={2}
                                                        placeholder="Opsional: kendala non-pelatihan, mis. - SOP belum standar (Enter untuk poin berikutnya)."
                                                        value={mandateForm.non_learning_problem}
                                                        onChange={(e) => setMandateForm({ ...mandateForm, non_learning_problem: e.target.value })}
                                                    />
                                                </div>
                                                <div className="form-check mb-3">
                                                    <input
                                                        type="checkbox"
                                                        className="form-check-input"
                                                        id="coeCheck"
                                                        checked={mandateForm.is_center_of_excellence}
                                                        onChange={(e) => setMandateForm({ ...mandateForm, is_center_of_excellence: e.target.checked })}
                                                    />
                                                    <label className="form-check-label" htmlFor="coeCheck">
                                                        Lingkup Center of Excellence (CoE) Nasional
                                                    </label>
                                                </div>
                                                <button type="submit" className="btn btn-primary btn-sm w-100 fw-semibold" disabled={submitting}>
                                                    <i className="fas fa-save me-1"></i>
                                                    {editingMandateId ? 'Simpan Perubahan Mandat' : 'Simpan Formulir 1'}
                                                </button>
                                            </form>
                                        </div>
                                    </div>
                                </div>
                                <div className="col-lg-8">
                                    {(() => {
                                        const filteredMandates = mandates.filter((m) => {
                                            if (mandateScopeFilter === 'INSTANSI' && m.scope !== 'INSTANSI') return false;
                                            if (mandateScopeFilter === 'NASIONAL' && m.scope === 'INSTANSI') return false;
                                            if (mandateScopeFilter === 'COE' && !m.is_center_of_excellence) return false;
                                            if (!mandateSearch.trim()) return true;
                                            const q = mandateSearch.trim().toLowerCase();
                                            return (
                                                (m.mandate_title || '').toLowerCase().includes(q) ||
                                                (m.responsible_unit_name || '').toLowerCase().includes(q) ||
                                                (m.learning_problem || '').toLowerCase().includes(q)
                                            );
                                        });
                                        const totalMandatePages = Math.max(1, Math.ceil(filteredMandates.length / hcdpPageSize));
                                        const safeMandatePage = Math.min(mandatePage, totalMandatePages);
                                        const pagedMandates = filteredMandates.slice((safeMandatePage - 1) * hcdpPageSize, safeMandatePage * hcdpPageSize);
                                        return (
                                            <div className="card border-0 shadow-sm">
                                                <div className="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                    <span className="fw-semibold">Tabel Analisis Organisasi (Formulir 1) — {filteredMandates.length} Mandat</span>
                                                    <input
                                                        type="search"
                                                        className="form-control form-control-sm ms-auto"
                                                        style={{ width: '230px', maxWidth: '100%' }}
                                                        placeholder="Cari mandat atau unit..."
                                                        value={mandateSearch}
                                                        onChange={(e) => {
                                                            setMandatePage(1);
                                                            setMandateSearch(e.target.value);
                                                        }}
                                                    />
                                                </div>
                                                <div className="table-responsive">
                                                    <table className="table table-hover align-middle mb-0 small">
                                                        <thead className="table-light">
                                                            <tr>
                                                                <th className="text-center" style={{ width: '46px' }}>No.</th>
                                                                <th>Mandat / Sasaran</th>
                                                                <th>Cakupan &amp; Unit</th>
                                                                <th>Learning Problem</th>
                                                                <th>Non-Learning Problem</th>
                                                                <th className="text-center">Aksi</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody>
                                                            {pagedMandates.length === 0 ? (
                                                                <tr><td colSpan="6" className="text-center py-4 text-muted">Belum ada mandat strategis yang sesuai filter.</td></tr>
                                                            ) : pagedMandates.map((m, idx) => (
                                                                <tr key={m.id} className={editingMandateId === m.id ? 'table-warning' : ''}>
                                                                    <td className="text-muted text-center">{((safeMandatePage - 1) * hcdpPageSize) + idx + 1}</td>
                                                                    <td className="fw-semibold">
                                                                        {m.mandate_title}
                                                                        {m.is_center_of_excellence && <span className="badge bg-warning text-dark ms-1">CoE</span>}
                                                                    </td>
                                                                    <td>
                                                                        <span className="badge bg-light text-dark border">{m.scope_display}</span>
                                                                        <div className="text-muted mt-1">{m.responsible_unit_name}</div>
                                                                    </td>
                                                                    <td>{renderBulletLines(m.learning_problem)}</td>
                                                                    <td>{renderBulletLines(m.non_learning_problem)}</td>
                                                                    <td className="text-end text-nowrap">
                                                                        <button className="btn btn-outline-primary btn-sm me-1" onClick={() => handleStartEditMandate(m)} title="Edit Mandat">
                                                                            <i className="fas fa-edit"></i>
                                                                        </button>
                                                                        <button className="btn btn-outline-danger btn-sm" onClick={() => handleDeleteMandate(m.id)} title="Hapus">
                                                                            <i className="fas fa-trash"></i>
                                                                        </button>
                                                                    </td>
                                                                </tr>
                                                            ))}
                                                        </tbody>
                                                    </table>
                                                </div>
                                                {filteredMandates.length > 10 && (
                                                    <div className="card-footer bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                                        <div className="d-flex flex-wrap align-items-center gap-2">
                                                            <span className="text-muted">Menampilkan halaman <strong>{safeMandatePage}</strong> dari <strong>{totalMandatePages}</strong> ({filteredMandates.length} mandat)</span>
                                                            <div className="d-flex align-items-center gap-1">
                                                                <span className="text-muted">Baris:</span>
                                                                <select
                                                                    className="form-select form-select-sm py-0"
                                                                    style={{ width: 'auto', fontSize: '0.75rem' }}
                                                                    value={hcdpPageSize}
                                                                    onChange={(e) => {
                                                                        setMandatePage(1);
                                                                        setNeedPage(1);
                                                                        setProgramPage(1);
                                                                        setHcdpPageSize(Number(e.target.value));
                                                                    }}
                                                                >
                                                                    {[10, 20, 50, 100].map((sz) => (
                                                                        <option key={sz} value={sz}>{sz}</option>
                                                                    ))}
                                                                </select>
                                                            </div>
                                                        </div>
                                                        <div className="btn-group btn-group-sm">
                                                            <button type="button" className="btn btn-outline-secondary" disabled={safeMandatePage <= 1} onClick={() => setMandatePage((p) => Math.max(1, p - 1))}>Sebelumnya</button>
                                                            <button type="button" className="btn btn-outline-secondary" disabled={safeMandatePage >= totalMandatePages} onClick={() => setMandatePage((p) => p + 1)}>Berikutnya</button>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })()}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* STEP 2: FORMULIR 2-3 */}
                    {activeStep === 'form23' && (
                        <div>
                            <div className="alert alert-light border py-2 px-3 mb-3 small">
                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                    <span className="fw-bold text-dark">
                                        <i className="fas fa-search-plus text-primary me-1"></i>
                                        Panduan Formulir 2–3 — Identifikasi Kebutuhan &amp; Gap Kompetensi
                                    </span>
                                    <button
                                        type="button"
                                        className="btn btn-outline-primary btn-sm py-0 px-2"
                                        style={{ fontSize: '0.72rem' }}
                                        onClick={() => setShowForm23Guide((prev) => !prev)}
                                    >
                                        {showForm23Guide ? 'Sembunyikan Panduan' : 'Lihat Panduan Pengisian'}
                                    </button>
                                </div>
                                {showForm23Guide && (
                                    <div className="row g-2 mt-2 pt-2 border-top" style={{ fontSize: '0.74rem' }}>
                                        <div className="col-md-4">
                                            <div className="bg-light rounded p-2 border h-100">
                                                <strong className="text-primary d-block">1. Keterkaitan Form 1 → Form 2</strong>
                                                Pilih <strong>Mandat Form 1</strong> untuk melihat <em>Learning Problem</em>-nya, lalu petakan ke butir <strong>Kamus SKJ</strong> (30 kompetensi) atau ketik manual kebutuhan spesifik.
                                            </div>
                                        </div>
                                        <div className="col-md-4">
                                            <div className="bg-light rounded p-2 border h-100">
                                                <strong className="text-primary d-block">2. Aspek Pengembangan</strong>
                                                Pilih <strong>Tingkat Pengetahuan</strong> (pemahaman konsep/regulasi) atau <strong>Keterampilan / Perilaku</strong> (praktik kerja, analisis, kepemimpinan).
                                            </div>
                                        </div>
                                        <div className="col-md-4">
                                            <div className="bg-light rounded p-2 border h-100">
                                                <strong className="text-primary d-block">3. Metode 10:20:70 (Form 3)</strong>
                                                <strong>Formal (10%)</strong>: kursus/diklat; <strong>Social (20%)</strong>: coaching/mentoring/CoP; <strong>Experiential (70%)</strong>: squad team/magang/detasering.
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Kartu Ringkasan Formulir 2-3 */}
                            <div className="row g-2 mb-3 small">
                                {[
                                    { key: '', label: 'Total Kebutuhan (Form 2–3)', count: allNeeds.length, cls: 'text-dark' },
                                    { key: 'TEKNIS', label: 'Kompetensi Teknis', count: allNeeds.filter((n) => n.competency_type === 'TEKNIS').length, cls: 'text-primary' },
                                    { key: 'MANAJERIAL_SOSKUL', label: 'Manajerial & Soskul', count: allNeeds.filter((n) => ['MANAJERIAL', 'SOSIO_KULTURAL'].includes(n.competency_type)).length, cls: 'text-info' },
                                    { key: 'CORE_GENERIC', label: 'Core & Generic', count: allNeeds.filter((n) => ['CORE', 'GENERIC'].includes(n.competency_type)).length, cls: 'text-success' },
                                ].map((card) => {
                                    const isSel = needTypeFilter === card.key;
                                    return (
                                        <div key={card.key || 'all'} className="col-6 col-md-3">
                                            <div
                                                className={`p-2 rounded bg-white border shadow-sm h-100 ${isSel ? 'border-primary bg-primary-subtle' : ''}`}
                                                style={{ cursor: 'pointer' }}
                                                onClick={() => {
                                                    setNeedPage(1);
                                                    setNeedTypeFilter((prev) => (prev === card.key ? '' : card.key));
                                                }}
                                            >
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>{card.label}</div>
                                                <div className={`fw-bold fs-6 ${card.cls}`}>{card.count} Kebutuhan</div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            <div className="row g-4">
                                <div className="col-lg-4">
                                    <div className="card border-0 shadow-sm">
                                        <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center">
                                            <span>
                                                <i className={`fas ${editingNeedId ? 'fa-edit text-warning' : 'fa-plus-circle text-primary'} me-2`}></i>
                                                {editingNeedId ? 'Edit Kebutuhan Kompetensi' : 'Identifikasi Kebutuhan & Gap Kompetensi'}
                                            </span>
                                            {editingNeedId && (
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                    style={{ fontSize: '0.72rem' }}
                                                    onClick={() => {
                                                        setEditingNeedId(null);
                                                        setNeedForm({ mandate: '', competency: '', competency_name: '', competency_type: 'TEKNIS', target_participants: '', gap_description: '', development_aspect: 'PENGETAHUAN', recommended_method: 'FORMAL' });
                                                    }}
                                                >
                                                    Batal Edit
                                                </button>
                                            )}
                                        </div>
                                        <div className="card-body small">
                                            {!editingNeedId && (
                                                <div className="mb-3 p-2 rounded bg-light border">
                                                    <div className="text-muted fw-semibold mb-1" style={{ fontSize: '0.71rem' }}>
                                                        Contoh Siap Pakai (Klik untuk memuat ke form):
                                                    </div>
                                                    <div className="d-flex flex-wrap gap-1">
                                                        {NEED_TEMPLATES.map((tpl) => (
                                                            <button
                                                                key={tpl.id}
                                                                type="button"
                                                                className="btn btn-outline-primary btn-sm py-0 px-2"
                                                                style={{ fontSize: '0.7rem' }}
                                                                onClick={() => {
                                                                    setNeedForm((prev) => ({
                                                                        ...prev,
                                                                        competency_name: tpl.competency_name,
                                                                        competency_type: tpl.competency_type,
                                                                        recommended_method: tpl.recommended_method,
                                                                        target_participants: tpl.target_participants,
                                                                        development_aspect: tpl.development_aspect,
                                                                        gap_description: tpl.gap_description,
                                                                    }));
                                                                    Toast().fire({ icon: 'info', title: `${tpl.label} dimuat. Pilih Mandat Form 1 lalu sesuaikan.` });
                                                                }}
                                                            >
                                                                <i className="fas fa-magic me-1"></i>{tpl.label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                            <form onSubmit={handleCreateNeed}>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">1. Mandat Strategis (Form 1)</label>
                                                    <SearchableSelect
                                                        options={mandateOptions}
                                                        value={needForm.mandate}
                                                        onChange={(val) => setNeedForm({ ...needForm, mandate: val })}
                                                        placeholder="-- Pilih Mandat Form 1 --"
                                                        searchPlaceholder="Cari mandat..."
                                                    />
                                                    {(() => {
                                                        const selMandate = mandates.find((m) => String(m.id) === String(needForm.mandate));
                                                        if (!selMandate) return null;
                                                        return (
                                                            <div className="mt-2 p-2 rounded bg-light border" style={{ fontSize: '0.72rem' }}>
                                                                <div className="fw-semibold text-primary mb-1">
                                                                    <i className="fas fa-lightbulb me-1"></i>Learning Problem Mandat Terpilih:
                                                                </div>
                                                                {renderBulletLines(selMandate.learning_problem)}
                                                            </div>
                                                        );
                                                    })()}
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">2. Pilih dari Kamus Kompetensi (Opsional)</label>
                                                    <SearchableSelect
                                                        options={competencyOptions}
                                                        value={needForm.competency}
                                                        onChange={(val) => {
                                                            const c = competencies.find((x) => String(x.id) === val);
                                                            setNeedForm({
                                                                ...needForm,
                                                                competency: val,
                                                                competency_name: c ? c.name : needForm.competency_name,
                                                                competency_type: c ? c.category : needForm.competency_type,
                                                                target_participants: c?.target_position_display || needForm.target_participants,
                                                            });
                                                        }}
                                                        placeholder="-- Input Manual / Pilih Kamus SKJ --"
                                                        searchPlaceholder="Cari kode atau nama kompetensi..."
                                                    />
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">3. Nama Kebutuhan Kompetensi</label>
                                                    <input
                                                        type="text"
                                                        className="form-control form-control-sm"
                                                        placeholder="Misal: Legislative Drafting Berbasis Evidence"
                                                        value={needForm.competency_name}
                                                        onChange={(e) => setNeedForm({ ...needForm, competency_name: e.target.value })}
                                                        required
                                                    />
                                                </div>
                                                <div className="row g-2 mb-2">
                                                    <div className="col-6">
                                                        <label className="form-label fw-semibold mb-1">4. Jenis Kompetensi</label>
                                                        <select
                                                            className="form-select form-select-sm"
                                                            value={needForm.competency_type}
                                                            onChange={(e) => setNeedForm({ ...needForm, competency_type: e.target.value })}
                                                        >
                                                            {COMP_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                                                        </select>
                                                    </div>
                                                    <div className="col-6">
                                                        <label className="form-label fw-semibold mb-1">5. Metode Rekomendasi</label>
                                                        <select
                                                            className="form-select form-select-sm"
                                                            value={needForm.recommended_method}
                                                            onChange={(e) => setNeedForm({ ...needForm, recommended_method: e.target.value })}
                                                        >
                                                            {METHOD_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                                                        </select>
                                                    </div>
                                                </div>
                                                <div className="mb-2">
                                                    <TargetParticipantPicker
                                                        label="6. Sasaran Peserta"
                                                        options={targetParticipantOptions}
                                                        value={needForm.target_participants}
                                                        onChange={(val) => setNeedForm({ ...needForm, target_participants: val })}
                                                        required
                                                    />
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">7. Aspek Pengembangan</label>
                                                    <select
                                                        className="form-select form-select-sm"
                                                        value={needForm.development_aspect}
                                                        onChange={(e) => setNeedForm({ ...needForm, development_aspect: e.target.value })}
                                                    >
                                                        {ASPECT_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                                                    </select>
                                                </div>
                                                <div className="mb-3">
                                                    <label className="form-label fw-semibold mb-1">8. Profil Kesenjangan Kompetensi</label>
                                                    <AutoResizeTextarea
                                                        minRows={2}
                                                        placeholder="Jelaskan selisih kemampuan saat ini dibanding standar SKJ/SIMANTAP. Tekan Enter atau awali dengan - untuk tiap poin."
                                                        value={needForm.gap_description}
                                                        onChange={(e) => setNeedForm({ ...needForm, gap_description: e.target.value })}
                                                    />
                                                    <div className="text-muted mt-1" style={{ fontSize: '0.69rem' }}>
                                                        Tips: Tekan <strong>Enter</strong> atau awali dengan tanda <code>-</code> untuk memisahkan poin kesenjangan.
                                                    </div>
                                                </div>
                                                <button type="submit" className="btn btn-primary btn-sm w-100 fw-semibold" disabled={submitting}>
                                                    <i className="fas fa-save me-1"></i>
                                                    {editingNeedId ? 'Simpan Perubahan Kebutuhan' : 'Simpan Formulir 2–3'}
                                                </button>
                                            </form>
                                        </div>
                                    </div>
                                </div>
                                <div className="col-lg-8">
                                    {(() => {
                                        const filteredNeeds = allNeeds.filter((n) => {
                                            if (needTypeFilter === 'TEKNIS' && n.competency_type !== 'TEKNIS') return false;
                                            if (needTypeFilter === 'MANAJERIAL_SOSKUL' && !['MANAJERIAL', 'SOSIO_KULTURAL'].includes(n.competency_type)) return false;
                                            if (needTypeFilter === 'CORE_GENERIC' && !['CORE', 'GENERIC'].includes(n.competency_type)) return false;
                                            if (['MANAJERIAL', 'SOSIO_KULTURAL', 'CORE', 'GENERIC'].includes(needTypeFilter) && n.competency_type !== needTypeFilter) return false;
                                            if (!needSearch.trim()) return true;
                                            const q = needSearch.trim().toLowerCase();
                                            return (
                                                (n.competency_name || '').toLowerCase().includes(q) ||
                                                (n.mandate_title || '').toLowerCase().includes(q) ||
                                                (n.target_participants || '').toLowerCase().includes(q) ||
                                                (n.gap_description || '').toLowerCase().includes(q)
                                            );
                                        });
                                        const totalNeedPages = Math.max(1, Math.ceil(filteredNeeds.length / hcdpPageSize));
                                        const safeNeedPage = Math.min(needPage, totalNeedPages);
                                        const pagedNeeds = filteredNeeds.slice((safeNeedPage - 1) * hcdpPageSize, safeNeedPage * hcdpPageSize);
                                        return (
                                            <div className="card border-0 shadow-sm">
                                                <div className="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                    <span className="fw-semibold">Daftar Kebutuhan &amp; Gap Kompetensi (Formulir 2–3) — {filteredNeeds.length}</span>
                                                    <div className="d-flex flex-wrap gap-2 ms-auto align-items-center">
                                                        <select
                                                            className="form-select form-select-sm"
                                                            style={{ width: 'auto', maxWidth: '100%' }}
                                                            value={needTypeFilter}
                                                            onChange={(e) => {
                                                                setNeedPage(1);
                                                                setNeedTypeFilter(e.target.value);
                                                            }}
                                                        >
                                                            <option value="">Semua Jenis</option>
                                                            {COMP_TYPE_OPTIONS.map((o) => (
                                                                <option key={o.value} value={o.value}>{o.label}</option>
                                                            ))}
                                                        </select>
                                                        <input
                                                            type="search"
                                                            className="form-control form-control-sm"
                                                            style={{ width: '210px', maxWidth: '100%' }}
                                                            placeholder="Cari kompetensi atau sasaran..."
                                                            value={needSearch}
                                                            onChange={(e) => {
                                                                setNeedPage(1);
                                                                setNeedSearch(e.target.value);
                                                            }}
                                                        />
                                                    </div>
                                                </div>
                                                <div className="table-responsive">
                                                    <table className="table table-hover align-middle mb-0 small">
                                                        <thead className="table-light">
                                                            <tr>
                                                                <th className="text-center" style={{ width: '46px' }}>No.</th>
                                                                <th>Kompetensi &amp; Profil Gap</th>
                                                                <th>Mandat Terkait</th>
                                                                <th>Sasaran Peserta</th>
                                                                <th>Aspek &amp; Metode</th>
                                                                <th className="text-center">Aksi</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody>
                                                            {pagedNeeds.length === 0 ? (
                                                                <tr><td colSpan="6" className="text-center py-4 text-muted">Belum ada kebutuhan kompetensi yang sesuai filter.</td></tr>
                                                            ) : pagedNeeds.map((n, idx) => (
                                                                <tr key={n.id} className={editingNeedId === n.id ? 'table-warning' : ''}>
                                                                    <td className="text-muted text-center">{((safeNeedPage - 1) * hcdpPageSize) + idx + 1}</td>
                                                                    <td>
                                                                        <div className="fw-semibold">{n.competency_name}</div>
                                                                        <span className="badge bg-info-subtle text-info">{n.competency_type_display}</span>
                                                                        {n.gap_description && (
                                                                            <div className="text-muted mt-1">{renderBulletLines(n.gap_description)}</div>
                                                                        )}
                                                                    </td>
                                                                    <td>{n.mandate_title}</td>
                                                                    <td>{n.target_participants}</td>
                                                                    <td>
                                                                        <div>{n.development_aspect_display}</div>
                                                                        <span className="badge bg-primary-subtle text-primary">{n.recommended_method}</span>
                                                                    </td>
                                                                    <td className="text-end text-nowrap">
                                                                        <button className="btn btn-outline-primary btn-sm me-1" onClick={() => handleStartEditNeed(n)} title="Edit Kebutuhan">
                                                                            <i className="fas fa-edit"></i>
                                                                        </button>
                                                                        <button className="btn btn-outline-danger btn-sm" onClick={() => handleDeleteNeed(n.id)} title="Hapus">
                                                                            <i className="fas fa-trash"></i>
                                                                        </button>
                                                                    </td>
                                                                </tr>
                                                            ))}
                                                        </tbody>
                                                    </table>
                                                </div>
                                                {filteredNeeds.length > 10 && (
                                                    <div className="card-footer bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                                        <div className="d-flex flex-wrap align-items-center gap-2">
                                                            <span className="text-muted">Menampilkan halaman <strong>{safeNeedPage}</strong> dari <strong>{totalNeedPages}</strong> ({filteredNeeds.length} kebutuhan)</span>
                                                            <div className="d-flex align-items-center gap-1">
                                                                <span className="text-muted">Baris:</span>
                                                                <select
                                                                    className="form-select form-select-sm py-0"
                                                                    style={{ width: 'auto', fontSize: '0.75rem' }}
                                                                    value={hcdpPageSize}
                                                                    onChange={(e) => {
                                                                        setMandatePage(1);
                                                                        setNeedPage(1);
                                                                        setProgramPage(1);
                                                                        setHcdpPageSize(Number(e.target.value));
                                                                    }}
                                                                >
                                                                    {[10, 20, 50, 100].map((sz) => (
                                                                        <option key={sz} value={sz}>{sz}</option>
                                                                    ))}
                                                                </select>
                                                            </div>
                                                        </div>
                                                        <div className="btn-group btn-group-sm">
                                                            <button type="button" className="btn btn-outline-secondary" disabled={safeNeedPage <= 1} onClick={() => setNeedPage((p) => Math.max(1, p - 1))}>Sebelumnya</button>
                                                            <button type="button" className="btn btn-outline-secondary" disabled={safeNeedPage >= totalNeedPages} onClick={() => setNeedPage((p) => p + 1)}>Berikutnya</button>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })()}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* STEP 3: FORMULIR 4-6 */}
                    {activeStep === 'form46' && (
                        <div>
                            <div className="alert alert-light border py-2 px-3 mb-3 small">
                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                    <span className="fw-bold text-dark">
                                        <i className="fas fa-cogs text-primary me-1"></i>
                                        Panduan Formulir 4–6 — Desain Program Pembelajaran &amp; Pagu Anggaran 5 Tahun
                                    </span>
                                    <button
                                        type="button"
                                        className="btn btn-outline-primary btn-sm py-0 px-2"
                                        style={{ fontSize: '0.72rem' }}
                                        onClick={() => setShowForm46Guide((prev) => !prev)}
                                    >
                                        {showForm46Guide ? 'Sembunyikan Panduan' : 'Lihat Panduan Pengisian'}
                                    </button>
                                </div>
                                {showForm46Guide && (
                                    <div className="row g-2 mt-2 pt-2 border-top" style={{ fontSize: '0.74rem' }}>
                                        <div className="col-md-4">
                                            <div className="bg-light rounded p-2 border h-100">
                                                <strong className="text-primary d-block">Formulir 4: Desain Belajar</strong>
                                                Pilih kebutuhan kompetensi dari Form 2–3, rumuskan tujuan pembelajaran, lalu tentukan Metode (<em>10% Formal, 20% Social, 70% Experiential</em>) dan Jalur Belajar.
                                            </div>
                                        </div>
                                        <div className="col-md-4">
                                            <div className="bg-light rounded p-2 border h-100">
                                                <strong className="text-primary d-block">Formulir 5: Kuota 5 Tahun</strong>
                                                Isi proyeksi jumlah peserta per tahun (2025–2029) sesuai kapasitas unit dan kebutuhan regenerasi kompetensi.
                                            </div>
                                        </div>
                                        <div className="col-md-4">
                                            <div className="bg-light rounded p-2 border h-100">
                                                <strong className="text-primary d-block">Formulir 6: Pagu &amp; Tautan LMS</strong>
                                                Masukkan estimasi pagu 5 tahun (<code>Rp 0</code> untuk jalur internal/kerja), serta tautkan ke <strong>Kursus LMS</strong> atau <strong>Topik Forum</strong>.
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Kartu Ringkasan 10:20:70 Formulir 4-6 */}
                            <div className="row g-2 mb-3 small">
                                {[
                                    { key: '', label: 'Total Program (Form 4–6)', count: allPrograms.length, cls: 'text-dark' },
                                    { key: 'FORMAL', label: 'Formal Learning (10%)', count: allPrograms.filter((p) => p.method === 'FORMAL').length, cls: 'text-primary' },
                                    { key: 'SOCIAL', label: 'Social Learning (20%)', count: allPrograms.filter((p) => p.method === 'SOCIAL').length, cls: 'text-info' },
                                    { key: 'EXPERIENTIAL', label: 'Experiential Learning (70%)', count: allPrograms.filter((p) => p.method === 'EXPERIENTIAL').length, cls: 'text-success' },
                                ].map((card) => {
                                    const isSel = progMethodFilter === card.key;
                                    return (
                                        <div key={card.key || 'all'} className="col-6 col-md-3">
                                            <div
                                                className={`p-2 rounded bg-white border shadow-sm h-100 ${isSel ? 'border-primary bg-primary-subtle' : ''}`}
                                                style={{ cursor: 'pointer' }}
                                                onClick={() => {
                                                    setProgramPage(1);
                                                    setProgMethodFilter((prev) => (prev === card.key ? '' : card.key));
                                                }}
                                            >
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>{card.label}</div>
                                                <div className={`fw-bold fs-6 ${card.cls}`}>{card.count} Program</div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            <div className="row g-4">
                                <div className="col-lg-4">
                                    <div className="card border-0 shadow-sm">
                                        <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center">
                                            <span>
                                                <i className={`fas ${editingProgramId ? 'fa-edit text-warning' : 'fa-plus-circle text-primary'} me-2`}></i>
                                                {editingProgramId ? 'Edit Program Pembelajaran' : 'Desain Pembelajaran & Pagu 5 Tahun'}
                                            </span>
                                            {editingProgramId && (
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                    style={{ fontSize: '0.72rem' }}
                                                    onClick={() => {
                                                        setEditingProgramId(null);
                                                        setProgForm({ competency_need: '', learning_objective: '', target_participants: '', method: 'FORMAL', pathway: 'E_LEARNING', content_provider: 'LMSetjen DPD RI / Internal', linked_course: '', linked_forum_topic: '', execution_level: 'STRATEGIS', estimated_budget: 0, yearly_targets: {} });
                                                    }}
                                                >
                                                    Batal Edit
                                                </button>
                                            )}
                                        </div>
                                        <div className="card-body small">
                                            {!editingProgramId && (
                                                <div className="mb-3 p-2 rounded bg-light border">
                                                    <div className="text-muted fw-semibold mb-1" style={{ fontSize: '0.71rem' }}>
                                                        Contoh Siap Pakai (Klik untuk memuat ke form):
                                                    </div>
                                                    <div className="d-flex flex-wrap gap-1">
                                                        {PROG_TEMPLATES.map((tpl) => (
                                                            <button
                                                                key={tpl.id}
                                                                type="button"
                                                                className="btn btn-outline-primary btn-sm py-0 px-2"
                                                                style={{ fontSize: '0.7rem' }}
                                                                onClick={() => {
                                                                    setProgForm((prev) => ({
                                                                        ...prev,
                                                                        learning_objective: tpl.learning_objective,
                                                                        target_participants: tpl.target_participants,
                                                                        method: tpl.method,
                                                                        execution_level: tpl.execution_level,
                                                                        pathway: tpl.pathway,
                                                                        content_provider: tpl.content_provider,
                                                                        yearly_targets: tpl.yearly_targets,
                                                                        estimated_budget: tpl.estimated_budget,
                                                                    }));
                                                                    Toast().fire({ icon: 'info', title: `${tpl.label} dimuat. Pilih Kebutuhan Form 2–3 lalu sesuaikan.` });
                                                                }}
                                                            >
                                                                <i className="fas fa-magic me-1"></i>{tpl.label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}
                                            <form onSubmit={handleCreateProgram}>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">1. Kebutuhan Kompetensi (Form 2–3)</label>
                                                    <SearchableSelect
                                                        options={needOptions}
                                                        value={progForm.competency_need}
                                                        onChange={(val) => {
                                                            const n = allNeeds.find((x) => String(x.id) === val);
                                                            setProgForm({
                                                                ...progForm,
                                                                competency_need: val,
                                                                target_participants: n?.target_participants || progForm.target_participants,
                                                                method: n?.recommended_method || progForm.method,
                                                            });
                                                        }}
                                                        placeholder="-- Pilih Kebutuhan Kompetensi --"
                                                        searchPlaceholder="Cari kebutuhan kompetensi..."
                                                    />
                                                    {(() => {
                                                        const selNeed = allNeeds.find((n) => String(n.id) === String(progForm.competency_need));
                                                        if (!selNeed) return null;
                                                        return (
                                                            <div className="mt-2 p-2 rounded bg-light border" style={{ fontSize: '0.72rem' }}>
                                                                <div className="fw-semibold text-primary">
                                                                    <i className="fas fa-link me-1"></i>Mandat: {selNeed.mandate_title}
                                                                </div>
                                                                {selNeed.gap_description && (
                                                                    <div className="text-muted mt-1">{renderBulletLines(selNeed.gap_description)}</div>
                                                                )}
                                                            </div>
                                                        );
                                                    })()}
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">2. Tujuan Pembelajaran</label>
                                                    <AutoResizeTextarea
                                                        minRows={2}
                                                        placeholder="Rumuskan kemampuan kerja yang dikuasai peserta setelah mengikuti program..."
                                                        value={progForm.learning_objective}
                                                        onChange={(e) => setProgForm({ ...progForm, learning_objective: e.target.value })}
                                                        required
                                                    />
                                                </div>
                                                <div className="mb-2">
                                                    <TargetParticipantPicker
                                                        label="3. Sasaran Peserta"
                                                        options={targetParticipantOptions}
                                                        value={progForm.target_participants}
                                                        onChange={(val) => setProgForm({ ...progForm, target_participants: val })}
                                                        required
                                                    />
                                                </div>
                                                <div className="row g-2 mb-2">
                                                    <div className="col-6">
                                                        <label className="form-label fw-semibold mb-1">4. Metode Belajar</label>
                                                        <select
                                                            className="form-select form-select-sm"
                                                            value={progForm.method}
                                                            onChange={(e) => setProgForm({ ...progForm, method: e.target.value })}
                                                        >
                                                            {METHOD_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                                                        </select>
                                                    </div>
                                                    <div className="col-6">
                                                        <label className="form-label fw-semibold mb-1">5. Level Pelaksanaan</label>
                                                        <select
                                                            className="form-select form-select-sm"
                                                            value={progForm.execution_level}
                                                            onChange={(e) => setProgForm({ ...progForm, execution_level: e.target.value })}
                                                        >
                                                            {EXEC_LEVEL_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                                                        </select>
                                                    </div>
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">6. Jalur Pembelajaran (Matriks 1)</label>
                                                    <SearchableSelect
                                                        options={PATHWAY_OPTIONS}
                                                        value={progForm.pathway}
                                                        onChange={(val) => setProgForm({ ...progForm, pathway: val })}
                                                        placeholder="-- Pilih Jalur Pembelajaran --"
                                                        searchPlaceholder="Cari jalur pembelajaran..."
                                                    />
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">7. Tautkan Kursus LMS (Opsional)</label>
                                                    <SearchableSelect
                                                        options={courseOptions}
                                                        value={progForm.linked_course}
                                                        onChange={(val) => setProgForm({ ...progForm, linked_course: val })}
                                                        placeholder="-- Penyelenggara Eksternal / Non-Kursus --"
                                                        searchPlaceholder="Cari judul kursus LMS..."
                                                    />
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">8. Tautkan Topik Forum (Opsional)</label>
                                                    <SearchableSelect
                                                        options={forumTopicOptions}
                                                        value={progForm.linked_forum_topic}
                                                        onChange={(val) => setProgForm({ ...progForm, linked_forum_topic: val })}
                                                        placeholder="-- Tanpa Tautan Topik Forum --"
                                                        searchPlaceholder="Cari topik forum komunitas belajar..."
                                                    />
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">9. Konten / Penyelenggara</label>
                                                    <input
                                                        type="text"
                                                        className="form-control form-control-sm"
                                                        placeholder="Misal: LAN RI, Kemenkum, atau Unit TI Internal"
                                                        value={progForm.content_provider}
                                                        onChange={(e) => setProgForm({ ...progForm, content_provider: e.target.value })}
                                                    />
                                                </div>
                                                <div className="mb-2 p-2 rounded bg-info-subtle bg-opacity-50 border border-info-subtle">
                                                    <div className="d-flex justify-content-between align-items-center gap-1">
                                                        <span className="fw-semibold text-dark" style={{ fontSize: '0.73rem' }}>
                                                            <i className="fas fa-users text-info me-1"></i>
                                                            Rekomendasi Sistem (Data Pegawai Real)
                                                        </span>
                                                        <button
                                                            type="button"
                                                            className="btn btn-outline-info btn-sm py-0 px-2 text-dark fw-semibold"
                                                            style={{ fontSize: '0.69rem' }}
                                                            disabled={estimatingProg}
                                                            onClick={() => handleFetchProgramEstimate(true)}
                                                        >
                                                            <i className={`fas ${estimatingProg ? 'fa-spinner fa-spin' : 'fa-magic'} me-1`}></i>
                                                            Terapkan ke Form
                                                        </button>
                                                    </div>
                                                    {progEstimate ? (
                                                        <div className="mt-1 pt-1 border-top border-info-subtle" style={{ fontSize: '0.7rem' }}>
                                                            <div>
                                                                <strong>Pegawai Sasaran Real:</strong> {progEstimate.match_basis}
                                                                {progEstimate.idp_demand_count > 0 && ` • Usulan IDP: ${progEstimate.idp_demand_count} butir`}
                                                            </div>
                                                            <div>
                                                                <strong>Saran Biaya / 1 Orang:</strong> {formatRupiah(progEstimate.unit_cost)}
                                                                {' '}({progEstimate.recommended_total_participants} Org = <strong>{formatRupiah(progEstimate.recommended_budget)}</strong>)
                                                            </div>
                                                            <div className="text-muted" style={{ fontSize: '0.67rem' }}>
                                                                Sumber satuan biaya: {progEstimate.cost_source}
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="text-muted mt-1" style={{ fontSize: '0.68rem' }}>
                                                            Menghitung jumlah pegawai sesuai sasaran &amp; standar biaya per orang...
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="mb-2">
                                                    <div className="d-flex justify-content-between align-items-center mb-1">
                                                        <label className="form-label fw-semibold mb-0">10. Target Peserta per Tahun</label>
                                                        <span className="badge bg-light text-primary border" style={{ fontSize: '0.68rem' }}>
                                                            Total 5 Thn: {years.reduce((sum, y) => sum + Number(progForm.yearly_targets?.[String(y)] || 0), 0)} Org
                                                        </span>
                                                    </div>
                                                    <div className="row g-1">
                                                        {years.map((y) => (
                                                            <div className="col" key={y}>
                                                                <input
                                                                    type="number"
                                                                    min="0"
                                                                    className="form-control form-control-sm text-center"
                                                                    placeholder="0"
                                                                    title={`Target ${y}`}
                                                                    value={progForm.yearly_targets[String(y)] ?? ''}
                                                                    onChange={(e) => setProgForm({
                                                                        ...progForm,
                                                                        yearly_targets: {
                                                                            ...progForm.yearly_targets,
                                                                            [String(y)]: Number(e.target.value || 0),
                                                                        },
                                                                    })}
                                                                />
                                                                <div className="text-center text-muted" style={{ fontSize: '0.68rem' }}>{y}</div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                                <div className="mb-2">
                                                    <div className="d-flex justify-content-between align-items-center mb-1">
                                                        <label className="form-label fw-semibold mb-0">11. Rekomendasi Biaya / 1 Orang (IDR)</label>
                                                        {progEstimate && Number(unitCostPerPerson) !== Number(progEstimate.unit_cost) && (
                                                            <button
                                                                type="button"
                                                                className="btn btn-link btn-sm p-0 text-decoration-none"
                                                                style={{ fontSize: '0.68rem' }}
                                                                onClick={() => {
                                                                    setAutoBudgetCalc(true);
                                                                    setUnitCostPerPerson(Number(progEstimate.unit_cost || 0));
                                                                }}
                                                            >
                                                                Pakai Saran ({formatRupiah(progEstimate.unit_cost)})
                                                            </button>
                                                        )}
                                                    </div>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        className="form-control form-control-sm"
                                                        placeholder="Biaya per 1 peserta (otomatis × total peserta)"
                                                        value={unitCostPerPerson}
                                                        onChange={(e) => {
                                                            setAutoBudgetCalc(true);
                                                            setUnitCostPerPerson(Number(e.target.value || 0));
                                                        }}
                                                    />
                                                </div>
                                                <div className="mb-3 p-2 rounded bg-light border">
                                                    <div className="d-flex justify-content-between align-items-center mb-1">
                                                        <label className="form-label fw-semibold mb-0">12. Output Estimasi Anggaran 5 Tahun</label>
                                                        <button
                                                            type="button"
                                                            className="btn btn-link btn-sm p-0 text-decoration-none"
                                                            style={{ fontSize: '0.68rem' }}
                                                            onClick={() => setAutoBudgetCalc((prev) => !prev)}
                                                        >
                                                            {autoBudgetCalc ? 'Edit Manual' : 'Hitung Otomatis'}
                                                        </button>
                                                    </div>
                                                    {autoBudgetCalc ? (
                                                        <div className="d-flex justify-content-between align-items-center">
                                                            <span className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                                {years.reduce((sum, y) => sum + Number(progForm.yearly_targets?.[String(y)] || 0), 0)} Org × {formatRupiah(unitCostPerPerson)}
                                                            </span>
                                                            <span className="fw-bold text-success fs-6">
                                                                {formatRupiah(progForm.estimated_budget)}
                                                            </span>
                                                        </div>
                                                    ) : (
                                                        <input
                                                            type="number"
                                                            min="0"
                                                            className="form-control form-control-sm mt-1"
                                                            value={progForm.estimated_budget}
                                                            onChange={(e) => setProgForm({ ...progForm, estimated_budget: e.target.value })}
                                                        />
                                                    )}
                                                    <div className="text-muted mt-1" style={{ fontSize: '0.67rem' }}>
                                                        Otomatis dihitung dari <strong>Total Peserta 5 Tahun × Biaya per 1 Orang</strong> (<code>0</code> untuk jalur internal/Squad Team).
                                                    </div>
                                                </div>
                                                <button type="submit" className="btn btn-primary btn-sm w-100 fw-semibold" disabled={submitting}>
                                                    <i className="fas fa-save me-1"></i>
                                                    {editingProgramId ? 'Simpan Perubahan Program' : 'Simpan Formulir 4–6'}
                                                </button>
                                            </form>
                                        </div>
                                    </div>
                                </div>

                                <div className="col-lg-8">
                                    {(() => {
                                        const filteredPrograms = allPrograms.filter((p) => {
                                            if (progMethodFilter && p.method !== progMethodFilter) return false;
                                            if (showUnlinkedOnly && (p.linked_course || p.linked_forum_topic)) return false;
                                            if (!programSearch.trim()) return true;
                                            const q = programSearch.trim().toLowerCase();
                                            return (
                                                (p.competency_name || '').toLowerCase().includes(q) ||
                                                (p.learning_objective || '').toLowerCase().includes(q) ||
                                                (p.pathway_display || '').toLowerCase().includes(q)
                                            );
                                        });
                                        const totalProgPages = Math.max(1, Math.ceil(filteredPrograms.length / hcdpPageSize));
                                        const safeProgPage = Math.min(programPage, totalProgPages);
                                        const pagedPrograms = filteredPrograms.slice((safeProgPage - 1) * hcdpPageSize, safeProgPage * hcdpPageSize);
                                        return (
                                            <div className="card border-0 shadow-sm">
                                                <div className="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                    <div>
                                                        <span className="fw-semibold">Matriks Program Pembelajaran HCDP (Formulir 4–6) — {filteredPrograms.length}</span>
                                                        <div className="d-flex flex-wrap gap-1 mt-1 align-items-center">
                                                            <span className="badge bg-success-subtle text-success">
                                                                Tertaut Kursus LMS: {allPrograms.filter((p) => p.linked_course).length} / {allPrograms.length}
                                                            </span>
                                                            <span className="badge bg-info-subtle text-info">
                                                                Tertaut Topik Forum: {allPrograms.filter((p) => p.linked_forum_topic).length} / {allPrograms.length}
                                                            </span>
                                                            {allPrograms.some((p) => !p.linked_course && p.method === 'FORMAL') && (
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-outline-warning btn-sm py-0 px-2 text-dark"
                                                                    style={{ fontSize: '0.7rem' }}
                                                                    onClick={() => setShowCourseBacklog((prev) => !prev)}
                                                                >
                                                                    <i className="fas fa-lightbulb me-1 text-warning"></i>
                                                                    Rekomendasi Kursus LMS ({allPrograms.filter((p) => !p.linked_course && p.method === 'FORMAL').length})
                                                                </button>
                                                            )}
                                                            {allPrograms.some((p) => !p.linked_forum_topic) && (
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-outline-primary btn-sm py-0 px-2"
                                                                    style={{ fontSize: '0.7rem' }}
                                                                    disabled={submitting}
                                                                    onClick={handleGenerateForumTopics}
                                                                >
                                                                    <i className="fas fa-comments me-1"></i>
                                                                    Generate Topik Forum ({allPrograms.filter((p) => !p.linked_forum_topic).length})
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="d-flex flex-wrap align-items-center gap-2 ms-auto justify-content-end">
                                                        <select
                                                            className="form-select form-select-sm"
                                                            style={{ width: 'auto', maxWidth: '100%' }}
                                                            value={progMethodFilter}
                                                            onChange={(e) => {
                                                                setProgramPage(1);
                                                                setProgMethodFilter(e.target.value);
                                                            }}
                                                        >
                                                            <option value="">Semua Metode</option>
                                                            {METHOD_OPTIONS.map((o) => (
                                                                <option key={o.value} value={o.value}>{o.label}</option>
                                                            ))}
                                                        </select>
                                                        <div className="form-check form-switch mb-0 small">
                                                            <input
                                                                className="form-check-input"
                                                                type="checkbox"
                                                                id="filterUnlinked"
                                                                checked={showUnlinkedOnly}
                                                                onChange={(e) => {
                                                                    setProgramPage(1);
                                                                    setShowUnlinkedOnly(e.target.checked);
                                                                }}
                                                            />
                                                            <label className="form-check-label" htmlFor="filterUnlinked">
                                                                Belum Tertaut Saja
                                                            </label>
                                                        </div>
                                                        <input
                                                            type="search"
                                                            className="form-control form-control-sm"
                                                            style={{ width: '210px', maxWidth: '100%' }}
                                                            placeholder="Cari program atau jalur..."
                                                            value={programSearch}
                                                            onChange={(e) => {
                                                                setProgramPage(1);
                                                                setProgramSearch(e.target.value);
                                                            }}
                                                        />
                                                    </div>
                                                </div>
                                                {showCourseBacklog && (
                                                    <div className="p-3 bg-warning-subtle bg-opacity-25 border-bottom small">
                                                        <div className="d-flex justify-content-between align-items-center mb-2">
                                                            <strong className="text-dark">
                                                                <i className="fas fa-graduation-cap text-warning me-1"></i>
                                                                Rekomendasi Pengembangan Kursus LMS Baru (Program Formal Belum Tertaut)
                                                            </strong>
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                                style={{ fontSize: '0.7rem' }}
                                                                onClick={() => setShowCourseBacklog(false)}
                                                            >
                                                                Tutup
                                                            </button>
                                                        </div>
                                                        <div className="row g-2" style={{ maxHeight: '220px', overflowY: 'auto' }}>
                                                            {allPrograms.filter((p) => !p.linked_course && p.method === 'FORMAL').map((p, i) => (
                                                                <div key={p.id} className="col-md-6">
                                                                    <div className="bg-white rounded border p-2 h-100 d-flex flex-column justify-content-between gap-1">
                                                                        <div>
                                                                            <div className="fw-semibold text-dark" style={{ fontSize: '0.75rem' }}>
                                                                                {i + 1}. [HCDP] {p.competency_name} — {p.pathway_display}
                                                                            </div>
                                                                            <div className="text-muted" style={{ fontSize: '0.7rem' }}>
                                                                                Sasaran: {p.target_participants || '-'} • {p.execution_level}
                                                                            </div>
                                                                        </div>
                                                                        <div className="d-flex justify-content-between align-items-center gap-2 pt-1 border-top">
                                                                            <span className="text-muted" style={{ fontSize: '0.68rem' }}>
                                                                                Tujuan: {(p.learning_objective || '').slice(0, 65)}...
                                                                            </span>
                                                                            {canCreateCourse ? (
                                                                                <a
                                                                                    href="/instructor/create-course/"
                                                                                    target="_blank"
                                                                                    rel="noreferrer"
                                                                                    className="btn btn-outline-primary btn-sm d-inline-flex align-items-center justify-content-center py-1 px-2 flex-shrink-0"
                                                                                    style={{ fontSize: '0.69rem', lineHeight: 1.2 }}
                                                                                >
                                                                                    Buat Kursus
                                                                                </a>
                                                                            ) : (
                                                                                <span className="badge bg-light text-secondary border flex-shrink-0" style={{ fontSize: '0.66rem' }}>
                                                                                    Perlu Tim Instruktur / Admin LMS
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                                <div className="table-responsive">
                                                    <table className="table table-hover align-middle mb-0 small">
                                                        <thead className="table-light">
                                                            <tr>
                                                                <th className="text-center" style={{ width: '46px' }}>No.</th>
                                                                <th>Kompetensi &amp; Tujuan</th>
                                                                <th>Metode &amp; Jalur</th>
                                                                <th>Level &amp; Konten</th>
                                                                <th>Target 5 Thn</th>
                                                                <th>Anggaran</th>
                                                                <th>Status</th>
                                                                <th className="text-center">Aksi</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody>
                                                            {pagedPrograms.length === 0 ? (
                                                                <tr><td colSpan="8" className="text-center py-4 text-muted">Belum ada program pembelajaran HCDP yang sesuai filter.</td></tr>
                                                            ) : pagedPrograms.map((p, idx) => (
                                                                <tr key={p.id}>
                                                                    <td className="text-muted text-center">{((safeProgPage - 1) * hcdpPageSize) + idx + 1}</td>
                                                                    <td>
                                                                        <div className="fw-semibold">{p.competency_name}</div>
                                                                        <div className="text-muted" style={{ fontSize: '0.75rem' }}>{p.learning_objective}</div>
                                                                    </td>
                                                                    <td>
                                                                        <span className="badge bg-primary-subtle text-primary">{p.method}</span>
                                                                        <div className="mt-1">{p.pathway_display}</div>
                                                                    </td>
                                                                    <td>
                                                                        <span className="badge bg-light text-dark border">{p.execution_level}</span>
                                                                        <div className="text-muted mt-1" style={{ fontSize: '0.75rem' }}>
                                                                            {p.content_provider}
                                                                        </div>
                                                                        <select
                                                                            className="form-select form-select-sm mt-1"
                                                                            style={{ fontSize: '0.72rem', minWidth: '170px' }}
                                                                            value={p.linked_course || ''}
                                                                            onChange={(e) => handleLinkCourseToProgram(p.id, e.target.value)}
                                                                            title="Tautkan ke Kursus LMS untuk sinkronisasi peserta & Kirkpatrick L1"
                                                                        >
                                                                            <option value="">-- Tautkan Kursus LMS --</option>
                                                                            {p.linked_course && !courses.some((c) => String(c.id) === String(p.linked_course)) && (
                                                                                <option value={p.linked_course}>{p.linked_course_title || `Kursus #${p.linked_course}`}</option>
                                                                            )}
                                                                            {courses.map((c) => (
                                                                                <option key={c.id} value={c.id}>{c.title}</option>
                                                                            ))}
                                                                        </select>
                                                                        {!p.linked_course && p.method === 'FORMAL' && (
                                                                            <div className="mt-1 px-2 py-1 rounded bg-warning-subtle border border-warning-subtle text-dark" style={{ fontSize: '0.68rem' }}>
                                                                                <div className="fw-semibold">
                                                                                    <i className="fas fa-lightbulb text-warning me-1"></i>Rekomendasi Kursus LMS:
                                                                                </div>
                                                                                <div className="text-muted">
                                                                                    [HCDP] {p.competency_name} ({p.pathway_display})
                                                                                </div>
                                                                                {canCreateCourse ? (
                                                                                    <a
                                                                                        href="/instructor/create-course/"
                                                                                        target="_blank"
                                                                                        rel="noreferrer"
                                                                                        className="text-primary fw-semibold text-decoration-none"
                                                                                    >
                                                                                        + Buat Kursus di LMS
                                                                                    </a>
                                                                                ) : (
                                                                                    <span className="text-muted fst-italic">
                                                                                        Hubungi Instruktur / Admin LMS untuk pembuatan kursus
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        )}
                                                                        <select
                                                                            className="form-select form-select-sm mt-1"
                                                                            style={{ fontSize: '0.72rem', minWidth: '170px' }}
                                                                            value={p.linked_forum_topic || ''}
                                                                            onChange={(e) => handleLinkForumToProgram(p.id, e.target.value)}
                                                                            title="Tautkan ke Topik Forum Komunitas Belajar (Social/Experiential)"
                                                                        >
                                                                            <option value="">-- Tautkan Topik Forum --</option>
                                                                            {forumTopics.map((ft) => (
                                                                                <option key={ft.id} value={ft.id}>{ft.title}</option>
                                                                            ))}
                                                                        </select>
                                                                    </td>
                                                                    <td>
                                                                        <div className="d-flex flex-wrap gap-1">
                                                                            {years.map((y) => (
                                                                                <span key={y} className="badge bg-secondary-subtle text-dark">
                                                                                    {y}: {p.yearly_targets?.[String(y)] || 0}
                                                                                </span>
                                                                            ))}
                                                                        </div>
                                                                        {(() => {
                                                                            const progReal = workspace?.program_realizations?.[String(p.id)];
                                                                            if (!progReal || (progReal.idp_participants === 0 && progReal.lms_enrolled === 0)) return null;
                                                                            return (
                                                                                <div className="mt-1 d-flex flex-wrap gap-1">
                                                                                    <span className="badge bg-info-subtle text-dark border border-info-subtle" style={{ fontSize: '0.67rem' }}>
                                                                                        IDP: {progReal.idp_participants} Org ({progReal.idp_realized_jp} JP)
                                                                                    </span>
                                                                                    {progReal.lms_enrolled > 0 && (
                                                                                        <span className="badge bg-success-subtle text-success border border-success-subtle" style={{ fontSize: '0.67rem' }}>
                                                                                            LMS: {progReal.lms_enrolled} Org
                                                                                        </span>
                                                                                    )}
                                                                                </div>
                                                                            );
                                                                        })()}
                                                                    </td>
                                                                    <td className="fw-semibold">{formatRupiah(p.estimated_budget)}</td>
                                                                    <td>
                                                                        {p.is_approved_ppk ? (
                                                                            <span className="badge bg-success">Ditetapkan PPK</span>
                                                                        ) : p.is_verified_clo ? (
                                                                            <span className="badge bg-info text-dark">Verifikasi CLO</span>
                                                                        ) : (
                                                                            <span className="badge bg-secondary">Draf</span>
                                                                        )}
                                                                    </td>
                                                                    <td className="text-end text-nowrap">
                                                                        <button className="btn btn-outline-primary btn-sm me-1" onClick={() => handleStartEditProgram(p)} title="Edit Program">
                                                                            <i className="fas fa-edit"></i>
                                                                        </button>
                                                                        <button className="btn btn-outline-danger btn-sm" onClick={() => handleDeleteProgram(p.id)} title="Hapus">
                                                                            <i className="fas fa-trash"></i>
                                                                        </button>
                                                                    </td>
                                                                </tr>
                                                            ))}
                                                        </tbody>
                                                    </table>
                                                </div>
                                                {filteredPrograms.length > 10 && (
                                                    <div className="card-footer bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                                        <div className="d-flex flex-wrap align-items-center gap-2">
                                                            <span className="text-muted">Menampilkan halaman <strong>{safeProgPage}</strong> dari <strong>{totalProgPages}</strong> ({filteredPrograms.length} program)</span>
                                                            <div className="d-flex align-items-center gap-1">
                                                                <span className="text-muted">Baris:</span>
                                                                <select
                                                                    className="form-select form-select-sm py-0"
                                                                    style={{ width: 'auto', fontSize: '0.75rem' }}
                                                                    value={hcdpPageSize}
                                                                    onChange={(e) => {
                                                                        setMandatePage(1);
                                                                        setNeedPage(1);
                                                                        setProgramPage(1);
                                                                        setHcdpPageSize(Number(e.target.value));
                                                                    }}
                                                                >
                                                                    {[10, 20, 50, 100].map((sz) => (
                                                                        <option key={sz} value={sz}>{sz}</option>
                                                                    ))}
                                                                </select>
                                                            </div>
                                                        </div>
                                                        <div className="btn-group btn-group-sm">
                                                            <button type="button" className="btn btn-outline-secondary" disabled={safeProgPage <= 1} onClick={() => setProgramPage((p) => Math.max(1, p - 1))}>Sebelumnya</button>
                                                            <button type="button" className="btn btn-outline-secondary" disabled={safeProgPage >= totalProgPages} onClick={() => setProgramPage((p) => p + 1)}>Berikutnya</button>
                                                        </div>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })()}
                                </div>
                            </div>
                        </div>
                    )}

                    {/* STEP 4: FORMULIR 7-9 EVALUASI HCDP */}
                    {activeStep === 'form79' && (() => {
                        const selectedProgram = allPrograms.find((p) => String(p.id) === String(evalForm.hcdp_program));
                        const matchedLms = lmsMetrics.find((m) => String(m.hcdp_program_id) === String(evalForm.hcdp_program));
                        const selectedPlan = getProgramAnnualPlan(selectedProgram, evalForm.evaluation_year);
                        const plannedParticipantsYear = selectedProgram && selectedPlan.hasYearKey ? selectedPlan.plannedParticipants : null;
                        const plannedParticipantsTotal = selectedPlan.totalParticipants5Yr;
                        const plannedBudgetYear = selectedPlan.plannedBudget;

                        const totalRealizedParticipants = evaluations.reduce((acc, ev) => acc + Number(ev.realized_participants || 0), 0);
                        const avgScore = (key) => {
                            const vals = evaluations.map((ev) => Number(ev[key])).filter((v) => !Number.isNaN(v) && v > 0);
                            if (vals.length === 0) return '-';
                            return (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2);
                        };
                        const avgL1 = avgScore('kirkpatrick_l1_score');
                        const avgL2 = avgScore('kirkpatrick_l2_score');
                        const avgL3 = avgScore('kirkpatrick_l3_behavior_score');
                        const avgL4 = avgScore('kirkpatrick_l4_result_score');

                        const qEval = evalSearch.trim().toLowerCase();
                        const filteredEvaluations = evaluations.filter((ev) => {
                            if (!qEval) return true;
                            return (
                                (ev.program_title || '').toLowerCase().includes(qEval) ||
                                String(ev.evaluation_year || '').includes(qEval) ||
                                (ev.roti_or_cippo_notes || '').toLowerCase().includes(qEval) ||
                                (ev.follow_up_plan || '').toLowerCase().includes(qEval)
                            );
                        });
                        const totalEvalPages = Math.max(1, Math.ceil(filteredEvaluations.length / hcdpPageSize));
                        const safeEvalPage = Math.min(evalPage, totalEvalPages);
                        const pagedEvaluations = filteredEvaluations.slice((safeEvalPage - 1) * hcdpPageSize, safeEvalPage * hcdpPageSize);

                        const evalYearNum = Number(evalForm.evaluation_year || new Date().getFullYear());
                        const evaluatedProgramIdsForYear = new Set(
                            evaluations
                                .filter((ev) => Number(ev.evaluation_year) === evalYearNum)
                                .map((ev) => String(ev.hcdp_program)),
                        );
                        const pendingPriorityPrograms = allPrograms
                            .filter((p) => !evaluatedProgramIdsForYear.has(String(p.id)))
                            .map((p) => {
                                const m = lmsMetrics.find((x) => String(x.hcdp_program_id) === String(p.id));
                                const hasRealization = Boolean(m && (Number(m.enrolled_count || 0) > 0 || Number(m.idp_participants || 0) > 0));
                                const { plannedParticipants: yearTarget } = getProgramAnnualPlan(p, evalYearNum);
                                return { prog: p, metric: m, hasRealization, yearTarget };
                            })
                            .sort((a, b) => {
                                if (a.hasRealization !== b.hasRealization) return a.hasRealization ? -1 : 1;
                                if ((a.yearTarget > 0) !== (b.yearTarget > 0)) return a.yearTarget > 0 ? -1 : 1;
                                return b.yearTarget - a.yearTarget;
                            });
                        const realizedPendingCount = pendingPriorityPrograms.filter((x) => x.hasRealization).length;
                        const filteredPendingPrograms = pendingEvalFilter === 'REALIZED'
                            ? pendingPriorityPrograms.filter((x) => x.hasRealization)
                            : pendingPriorityPrograms;
                        const visiblePendingPrograms = showAllPendingEval
                            ? filteredPendingPrograms
                            : filteredPendingPrograms.slice(0, 6);

                        return (
                            <div>
                                <div className="alert alert-light border py-2 px-3 mb-3 small">
                                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                        <span className="fw-bold text-dark">
                                            <i className="fas fa-chart-line text-primary me-1"></i>
                                            Panduan Formulir 7–9 — Evaluasi Penyelenggaraan, Desain, &amp; Dampak Kirkpatrick L1–L4
                                        </span>
                                        <div className="d-flex flex-wrap gap-1">
                                            <button
                                                type="button"
                                                className="btn btn-outline-info btn-sm py-0 px-2 text-dark"
                                                style={{ fontSize: '0.72rem' }}
                                                onClick={() => setShowForm79Glossary((prev) => !prev)}
                                            >
                                                <i className="fas fa-book-open me-1"></i>
                                                {showForm79Glossary ? 'Sembunyikan Kamus Istilah' : 'Kamus Singkatan & Istilah (12)'}
                                            </button>
                                            <button
                                                type="button"
                                                className="btn btn-outline-primary btn-sm py-0 px-2"
                                                style={{ fontSize: '0.72rem' }}
                                                onClick={() => setShowForm79Guide((prev) => !prev)}
                                            >
                                                {showForm79Guide ? 'Sembunyikan Panduan' : 'Lihat Panduan Evaluasi'}
                                            </button>
                                        </div>
                                    </div>
                                    {showForm79Glossary && (
                                        <div className="mt-2 pt-2 border-top">
                                            <div className="fw-semibold text-primary mb-1" style={{ fontSize: '0.73rem' }}>
                                                Kamus Singkatan &amp; Istilah Evaluasi HCDP (Kepanjangan, Arti Indonesia, &amp; Penjelasan):
                                            </div>
                                            <div className="row g-1" style={{ fontSize: '0.72rem' }}>
                                                {FORM79_GLOSSARY.map((item) => (
                                                    <div key={item.term} className="col-md-6 col-xl-4">
                                                        <div className="p-2 rounded bg-white border h-100">
                                                            <div>
                                                                <span className="fw-bold text-primary">{item.term}</span>{' '}
                                                                <span className="text-dark fw-semibold">({item.full})</span>
                                                            </div>
                                                            <div className="text-success fw-semibold" style={{ fontSize: '0.7rem' }}>{item.idLabel}</div>
                                                            <div className="text-muted mt-1">{item.desc}</div>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                    {showForm79Guide && (
                                        <div className="mt-2 pt-2 border-top">
                                            <div className="row g-2 mb-2" style={{ fontSize: '0.74rem' }}>
                                                <div className="col-md-4">
                                                    <div className="p-2 rounded bg-white border h-100">
                                                        <div className="fw-bold text-primary mb-1">1. Formulir 7 — Penyelenggaraan</div>
                                                        <div className="text-muted">Memastikan kesesuaian <strong>Jalur Belajar</strong>, <strong>Jadwal &amp; Kuota</strong>, serta <strong>Realisasi Anggaran &amp; Peserta</strong> terhadap pagu tahun berjalan.</div>
                                                    </div>
                                                </div>
                                                <div className="col-md-4">
                                                    <div className="p-2 rounded bg-white border h-100">
                                                        <div className="fw-bold text-success mb-1">2. Formulir 8 — Desain Pembelajaran</div>
                                                        <div className="text-muted">Menilai ketepatan 4 aspek desain: <strong>Tujuan</strong>, <strong>Sasaran Peserta</strong>, <strong>Metode</strong>, dan <strong>Konten / Kurikulum</strong> program.</div>
                                                    </div>
                                                </div>
                                                <div className="col-md-4">
                                                    <div className="p-2 rounded bg-white border h-100">
                                                        <div className="fw-bold text-info mb-1">3. Formulir 9 — Dampak &amp; Kirkpatrick L1–L4</div>
                                                        <div className="text-muted">Mengukur <strong>L1 Reaction</strong> (1–5), <strong>L2 Learning</strong> (0–100%), <strong>L3 Behavior</strong> (perubahan perilaku), <strong>L4 Result</strong> (dampak IKU), serta <strong>RoTI / CIPPO</strong>.</div>
                                                    </div>
                                                </div>
                                            </div>
                                            <div className="text-muted" style={{ fontSize: '0.73rem' }}>
                                                <strong>Istilah:</strong> <em>RoTI (Return on Training Investment)</em> = perbandingan manfaat kinerja terhadap biaya pelatihan; <em>CIPPO (Context, Input, Process, Product, Outcome)</em> = evaluasi menyeluruh penyelenggaraan program.
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <div className="row g-2 mb-3">
                                    <div className="col-6 col-md-3">
                                        <div className="card border-0 shadow-sm h-100">
                                            <div className="card-body py-2 px-3">
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Total Catatan Evaluasi</div>
                                                <div className="fw-bold fs-5 text-primary">{evaluations.length} <span className="fs-6 fw-normal text-muted">Program</span></div>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="col-6 col-md-3">
                                        <div className="card border-0 shadow-sm h-100">
                                            <div className="card-body py-2 px-3">
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Total Realisasi Peserta</div>
                                                <div className="fw-bold fs-5 text-success">{totalRealizedParticipants} <span className="fs-6 fw-normal text-muted">Pegawai</span></div>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="col-6 col-md-3">
                                        <div className="card border-0 shadow-sm h-100">
                                            <div className="card-body py-2 px-3">
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Rata-rata L1 / L2</div>
                                                <div className="fw-bold fs-6 text-info">{avgL1} <span className="text-muted fw-normal">/ 5</span> &bull; {avgL2 === '-' ? '-' : `${avgL2}%`}</div>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="col-6 col-md-3">
                                        <div className="card border-0 shadow-sm h-100">
                                            <div className="card-body py-2 px-3">
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Rata-rata L3 / L4</div>
                                                <div className="fw-bold fs-6 text-dark">{avgL3} <span className="text-muted fw-normal">/ 5</span> &bull; {avgL4} <span className="text-muted fw-normal">/ 5</span></div>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div className="row g-4">
                                    <div className="col-lg-5">
                                        <div className="card border-0 shadow-sm mb-3">
                                            <div className="card-header bg-white d-flex justify-content-between align-items-center">
                                                <span className="fw-semibold">
                                                    {editingEvalId ? 'Edit Evaluasi (Form 7–9)' : 'Input Evaluasi Penyelenggaraan & Pasca-Program (Form 7–9)'}
                                                </span>
                                                {editingEvalId && (
                                                    <button type="button" className="btn btn-outline-secondary btn-sm py-0 px-2" onClick={handleCancelEditEvaluation}>
                                                        Batal Edit
                                                    </button>
                                                )}
                                            </div>
                                            <div className="card-body small">
                                                <div className="mb-3 p-2 rounded bg-light border">
                                                    <div className="text-muted fw-semibold mb-1" style={{ fontSize: '0.72rem' }}>
                                                        <i className="fas fa-magic text-primary me-1"></i>
                                                        Contoh Siap Pakai (klik untuk mengisi draf contoh ke form):
                                                    </div>
                                                    <div className="d-flex flex-wrap gap-1">
                                                        {EVAL_TEMPLATES.map((tpl) => (
                                                            <button
                                                                key={tpl.id}
                                                                type="button"
                                                                className="btn btn-outline-primary btn-sm py-0 px-2"
                                                                style={{ fontSize: '0.72rem' }}
                                                                onClick={() => setEvalForm((prev) => ({
                                                                    ...prev,
                                                                    pathway_aligned: tpl.pathway_aligned,
                                                                    schedule_and_quota_aligned: tpl.schedule_and_quota_aligned,
                                                                    budget_aligned: tpl.budget_aligned,
                                                                    realized_participants: tpl.realized_participants,
                                                                    realized_budget: tpl.realized_budget,
                                                                    objective_aligned: tpl.objective_aligned,
                                                                    participant_aligned: tpl.participant_aligned,
                                                                    method_aligned: tpl.method_aligned,
                                                                    content_aligned: tpl.content_aligned,
                                                                    org_target_description: tpl.org_target_description,
                                                                    org_realization_description: tpl.org_realization_description,
                                                                    roti_or_cippo_notes: tpl.roti_or_cippo_notes,
                                                                    follow_up_plan: tpl.follow_up_plan,
                                                                    kirkpatrick_l1_score: tpl.kirkpatrick_l1_score,
                                                                    kirkpatrick_l2_score: tpl.kirkpatrick_l2_score,
                                                                    kirkpatrick_l3_behavior_score: tpl.kirkpatrick_l3_behavior_score,
                                                                    kirkpatrick_l3_behavior_notes: tpl.kirkpatrick_l3_behavior_notes,
                                                                    kirkpatrick_l4_result_score: tpl.kirkpatrick_l4_result_score,
                                                                    kirkpatrick_l4_result_notes: tpl.kirkpatrick_l4_result_notes,
                                                                }))}
                                                            >
                                                                {tpl.label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>

                                                <form onSubmit={handleCreateEvaluation}>
                                                    <div className="row g-2 mb-2">
                                                        <div className="col-8">
                                                            <label className="form-label fw-semibold mb-1">1. Program Pembelajaran HCDP</label>
                                                            <SearchableSelect
                                                                options={programOptions}
                                                                value={evalForm.hcdp_program}
                                                                onChange={handleSelectEvalProgram}
                                                                placeholder="-- Pilih Program HCDP --"
                                                                searchPlaceholder="Cari program pembelajaran..."
                                                            />
                                                        </div>
                                                        <div className="col-4">
                                                            <label className="form-label fw-semibold mb-1">2. Tahun Evaluasi</label>
                                                            <input type="number" className="form-control form-control-sm" value={evalForm.evaluation_year} onChange={(e) => handleChangeEvalYear(e.target.value)} required />
                                                        </div>
                                                    </div>

                                                    {selectedProgram && (
                                                        <div className="p-2 mb-2 rounded border bg-primary-subtle bg-opacity-10" style={{ fontSize: '0.74rem' }}>
                                                            <div className="d-flex flex-wrap justify-content-between align-items-center gap-1 mb-1">
                                                                <span className="fw-semibold text-primary">
                                                                    <i className="fas fa-balance-scale me-1"></i>
                                                                    Rujukan Desain Program (Form 4–6) &amp; Metrik LMS/IDP
                                                                </span>
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-primary btn-sm py-0 px-2"
                                                                    style={{ fontSize: '0.71rem' }}
                                                                    onClick={handlePullLmsToEval}
                                                                >
                                                                    <i className="fas fa-sync-alt me-1"></i>
                                                                    Sinkronkan Ulang Form 4–6 &amp; LMS
                                                                </button>
                                                            </div>
                                                            <div className="text-dark mb-1">
                                                                <div><strong>Mandat/IKU:</strong> {selectedProgram.mandate_title || '-'}</div>
                                                                <div><strong>Metode/Jalur:</strong> {selectedProgram.method_display || selectedProgram.method} &bull; {selectedProgram.pathway_display || selectedProgram.pathway}{selectedProgram.content_provider ? ` (${selectedProgram.content_provider})` : ''}</div>
                                                                <div><strong>Sasaran Peserta:</strong> {selectedProgram.target_participants || '-'}</div>
                                                            </div>
                                                            <div className="d-flex flex-wrap gap-3 text-dark">
                                                                <span>
                                                                    Target {evalForm.evaluation_year}: <strong>{plannedParticipantsYear !== null ? `${plannedParticipantsYear} org` : `${plannedParticipantsTotal} org (5 thn)`}</strong>
                                                                </span>
                                                                <span>
                                                                    Est. Pagu {evalForm.evaluation_year}: <strong>{formatRupiah(plannedBudgetYear)}</strong>
                                                                </span>
                                                            </div>
                                                            {matchedLms ? (
                                                                <div className="mt-1 pt-1 border-top d-flex flex-wrap gap-2 text-dark">
                                                                    <span>
                                                                        LMS: <strong>{matchedLms.enrolled_count} org</strong>
                                                                        {Number(matchedLms.completion_avg) > 0 ? ` (${matchedLms.completion_avg}% selesai)` : ''}
                                                                    </span>
                                                                    {matchedLms.idp_participants > 0 && (
                                                                        <span>&bull; IDP: <strong>{matchedLms.idp_participants} org ({matchedLms.idp_realized_jp} JP)</strong></span>
                                                                    )}
                                                                    <span>&bull; L1: <strong>{Number(matchedLms.kirkpatrick_avg) > 0 ? `${matchedLms.kirkpatrick_avg}/5` : '-'}</strong></span>
                                                                    <span>&bull; L2: <strong>{Number(matchedLms.l2_learning_avg) > 0 ? `${matchedLms.l2_learning_avg}%` : '-'}</strong></span>
                                                                    {Number(matchedLms.n_gain_count) > 0 && (
                                                                        <span>
                                                                            &bull; Pre/Post: <strong>{matchedLms.pre_test_avg}% &rarr; {matchedLms.post_test_avg}%</strong> (N-Gain <strong>{matchedLms.n_gain_avg}%</strong>)
                                                                        </span>
                                                                    )}
                                                                    {matchedLms.l3l4_count > 0 && (
                                                                        <span>&bull; L3/L4: <strong>{matchedLms.avg_l3_behavior}/{matchedLms.avg_l4_result}</strong></span>
                                                                    )}
                                                                </div>
                                                            ) : (
                                                                <div className="text-muted mt-1 pt-1 border-top">
                                                                    Belum ada tautan LMS atau realisasi IDP; nilai awal diturunkan dari target &amp; pagu Form 4–6.
                                                                </div>
                                                            )}
                                                        </div>
                                                    )}

                                                    <div className="row g-2 mb-2">
                                                        <div className="col-6">
                                                            <label className="form-label fw-semibold mb-1">3. Realisasi Peserta</label>
                                                            <input type="number" min="0" className="form-control form-control-sm" value={evalForm.realized_participants} onChange={(e) => setEvalForm({ ...evalForm, realized_participants: e.target.value })} />
                                                        </div>
                                                        <div className="col-6">
                                                            <label className="form-label fw-semibold mb-1">4. Realisasi Anggaran (IDR)</label>
                                                            <input type="number" min="0" className="form-control form-control-sm" value={evalForm.realized_budget} onChange={(e) => setEvalForm({ ...evalForm, realized_budget: e.target.value })} />
                                                        </div>
                                                    </div>

                                                    {(() => {
                                                        const f7Items = [
                                                            { id: 'evPath', key: 'pathway_aligned', label: 'Jalur Belajar' },
                                                            { id: 'evSched', key: 'schedule_and_quota_aligned', label: 'Jadwal & Kuota' },
                                                            { id: 'evBud', key: 'budget_aligned', label: 'Anggaran' },
                                                        ];
                                                        const f8Items = [
                                                            { id: 'evObj', key: 'objective_aligned', label: 'Tujuan' },
                                                            { id: 'evPart', key: 'participant_aligned', label: 'Sasaran' },
                                                            { id: 'evMet', key: 'method_aligned', label: 'Metode' },
                                                            { id: 'evCont', key: 'content_aligned', label: 'Konten / Kurikulum' },
                                                        ];
                                                        const f7OkCount = f7Items.filter((x) => Boolean(evalForm[x.key])).length;
                                                        const f8OkCount = f8Items.filter((x) => Boolean(evalForm[x.key])).length;
                                                        const allF7 = f7OkCount === f7Items.length;
                                                        const allF8 = f8OkCount === f8Items.length;

                                                        return (
                                                            <div className="row g-2 mb-2">
                                                                <div className="col-md-6">
                                                                    <div className="p-2 rounded border bg-white shadow-sm h-100 border-start border-3 border-primary">
                                                                        <div className="d-flex justify-content-between align-items-center gap-1 mb-2">
                                                                            <span className="fw-semibold text-dark" style={{ fontSize: '0.78rem' }}>
                                                                                5. Kesesuaian Penyelenggaraan <span className="text-muted fw-normal">(Form 7)</span>
                                                                            </span>
                                                                            <div className="d-flex align-items-center gap-1">
                                                                                <span className={`badge ${allF7 ? 'bg-success-subtle text-success' : 'bg-warning-subtle text-dark'}`} style={{ fontSize: '0.67rem' }}>
                                                                                    {f7OkCount}/{f7Items.length}
                                                                                </span>
                                                                                <button
                                                                                    type="button"
                                                                                    className="btn btn-link p-0 text-primary"
                                                                                    style={{ fontSize: '0.69rem', textDecoration: 'none' }}
                                                                                    onClick={() => setEvalForm((prev) => ({
                                                                                        ...prev,
                                                                                        pathway_aligned: !allF7,
                                                                                        schedule_and_quota_aligned: !allF7,
                                                                                        budget_aligned: !allF7,
                                                                                    }))}
                                                                                >
                                                                                    {allF7 ? 'Reset' : 'Semua'}
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                        <div className="d-flex flex-wrap gap-1">
                                                                            {f7Items.map((item) => {
                                                                                const checked = Boolean(evalForm[item.key]);
                                                                                return (
                                                                                    <button
                                                                                        key={item.id}
                                                                                        type="button"
                                                                                        aria-pressed={checked}
                                                                                        onClick={() => setEvalForm((prev) => ({ ...prev, [item.key]: !checked }))}
                                                                                        className={`btn btn-sm py-1 px-2 d-inline-flex align-items-center gap-1 ${checked ? 'btn-primary-subtle text-primary border border-primary-subtle fw-semibold' : 'btn-light text-muted border'}`}
                                                                                        style={{ fontSize: '0.73rem', borderRadius: '6px' }}
                                                                                    >
                                                                                        <i className={`fas ${checked ? 'fa-check-circle text-primary' : 'fa-circle text-secondary opacity-50'}`} style={{ fontSize: '0.72rem' }} />
                                                                                        <span>{item.label}</span>
                                                                                    </button>
                                                                                );
                                                                            })}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                                <div className="col-md-6">
                                                                    <div className="p-2 rounded border bg-white shadow-sm h-100 border-start border-3 border-info">
                                                                        <div className="d-flex justify-content-between align-items-center gap-1 mb-2">
                                                                            <span className="fw-semibold text-dark" style={{ fontSize: '0.78rem' }}>
                                                                                6. Desain Pembelajaran <span className="text-muted fw-normal">(Form 8)</span>
                                                                            </span>
                                                                            <div className="d-flex align-items-center gap-1">
                                                                                <span className={`badge ${allF8 ? 'bg-success-subtle text-success' : 'bg-warning-subtle text-dark'}`} style={{ fontSize: '0.67rem' }}>
                                                                                    {f8OkCount}/{f8Items.length}
                                                                                </span>
                                                                                <button
                                                                                    type="button"
                                                                                    className="btn btn-link p-0 text-primary"
                                                                                    style={{ fontSize: '0.69rem', textDecoration: 'none' }}
                                                                                    onClick={() => setEvalForm((prev) => ({
                                                                                        ...prev,
                                                                                        objective_aligned: !allF8,
                                                                                        participant_aligned: !allF8,
                                                                                        method_aligned: !allF8,
                                                                                        content_aligned: !allF8,
                                                                                    }))}
                                                                                >
                                                                                    {allF8 ? 'Reset' : 'Semua'}
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                        <div className="d-flex flex-wrap gap-1">
                                                                            {f8Items.map((item) => {
                                                                                const checked = Boolean(evalForm[item.key]);
                                                                                return (
                                                                                    <button
                                                                                        key={item.id}
                                                                                        type="button"
                                                                                        aria-pressed={checked}
                                                                                        onClick={() => setEvalForm((prev) => ({ ...prev, [item.key]: !checked }))}
                                                                                        className={`btn btn-sm py-1 px-2 d-inline-flex align-items-center gap-1 ${checked ? 'btn-info-subtle text-dark border border-info-subtle fw-semibold' : 'btn-light text-muted border'}`}
                                                                                        style={{ fontSize: '0.73rem', borderRadius: '6px' }}
                                                                                    >
                                                                                        <i className={`fas ${checked ? 'fa-check-circle text-info' : 'fa-circle text-secondary opacity-50'}`} style={{ fontSize: '0.72rem' }} />
                                                                                        <span>{item.label}</span>
                                                                                    </button>
                                                                                );
                                                                            })}
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            </div>
                                                        );
                                                    })()}

                                                    <div className="mb-2">
                                                        <label className="form-label fw-semibold mb-1">7. Target &amp; Realisasi Dampak Tujuan Organisasi (Formulir 9)</label>
                                                        <div className="text-muted mb-1" style={{ fontSize: '0.71rem' }}>
                                                            <strong>IKU</strong> = Indikator Kinerja Utama unit; <strong>RoTI</strong> = Imbal Hasil Investasi Pelatihan; <strong>CIPPO</strong> = Evaluasi Konteks, Masukan, Proses, Hasil, &amp; Dampak.
                                                        </div>
                                                        <AutoResizeTextarea minRows={2} className="form-control form-control-sm mb-2" placeholder="Target dampak organisasi / IKU yang diharapkan dari program ini..." value={evalForm.org_target_description} onChange={(e) => setEvalForm({ ...evalForm, org_target_description: e.target.value })} />
                                                        <AutoResizeTextarea minRows={2} className="form-control form-control-sm mb-2" placeholder="Realisasi dampak nyata program terhadap kinerja unit / IKU..." value={evalForm.org_realization_description} onChange={(e) => setEvalForm({ ...evalForm, org_realization_description: e.target.value })} />
                                                        <input type="text" className="form-control form-control-sm" placeholder="Catatan RoTI / CIPPO (misal: RoTI positif, efisiensi kajian naik 25%)" value={evalForm.roti_or_cippo_notes} onChange={(e) => setEvalForm({ ...evalForm, roti_or_cippo_notes: e.target.value })} />
                                                    </div>

                                                    <div className="mb-2">
                                                        <label className="form-label fw-semibold mb-1">8. Evaluasi Kirkpatrick Berlapis (L1–L4)</label>
                                                        <div className="text-muted mb-1" style={{ fontSize: '0.71rem' }}>
                                                            <strong>L1 (Reaction)</strong> = kepuasan peserta; <strong>L2 (Learning)</strong> = nilai tes/pemahaman; <strong>L3 (Behavior)</strong> = penerapan di kerja; <strong>L4 (Result)</strong> = dampak ke IKU unit.
                                                        </div>
                                                        <div className="row g-2 mb-2">
                                                            <div className="col-6">
                                                                <label className="form-label text-muted mb-0" style={{ fontSize: '0.72rem' }}>L1 Reaction (Skala 1–5)</label>
                                                                <input type="number" step="0.01" min="1" max="5" className="form-control form-control-sm" placeholder="Misal: 4.50" value={evalForm.kirkpatrick_l1_score} onChange={(e) => setEvalForm({ ...evalForm, kirkpatrick_l1_score: e.target.value })} />
                                                            </div>
                                                            <div className="col-6">
                                                                <label className="form-label text-muted mb-0" style={{ fontSize: '0.72rem' }}>L2 Learning (0–100%)</label>
                                                                <input type="number" step="0.1" min="0" max="100" className="form-control form-control-sm" placeholder="Misal: 85.0" value={evalForm.kirkpatrick_l2_score} onChange={(e) => setEvalForm({ ...evalForm, kirkpatrick_l2_score: e.target.value })} />
                                                            </div>
                                                            <div className="col-6">
                                                                <label className="form-label text-muted mb-0" style={{ fontSize: '0.72rem' }}>L3 Behavior (Skala 1–5)</label>
                                                                <input type="number" min="1" max="5" className="form-control form-control-sm" placeholder="Misal: 4" value={evalForm.kirkpatrick_l3_behavior_score} onChange={(e) => setEvalForm({ ...evalForm, kirkpatrick_l3_behavior_score: e.target.value })} />
                                                            </div>
                                                            <div className="col-6">
                                                                <label className="form-label text-muted mb-0" style={{ fontSize: '0.72rem' }}>L4 Result / IKU (Skala 1–5)</label>
                                                                <input type="number" min="1" max="5" className="form-control form-control-sm" placeholder="Misal: 4" value={evalForm.kirkpatrick_l4_result_score} onChange={(e) => setEvalForm({ ...evalForm, kirkpatrick_l4_result_score: e.target.value })} />
                                                            </div>
                                                        </div>
                                                        <AutoResizeTextarea minRows={1} className="form-control form-control-sm mb-1" placeholder="Catatan L3 (perubahan perilaku kerja peserta di unit)" value={evalForm.kirkpatrick_l3_behavior_notes} onChange={(e) => setEvalForm({ ...evalForm, kirkpatrick_l3_behavior_notes: e.target.value })} />
                                                        <AutoResizeTextarea minRows={1} className="form-control form-control-sm" placeholder="Catatan L4 (dampak nyata ke IKU / legislasi / pengawasan)" value={evalForm.kirkpatrick_l4_result_notes} onChange={(e) => setEvalForm({ ...evalForm, kirkpatrick_l4_result_notes: e.target.value })} />
                                                    </div>
                                                    <div className="mb-3">
                                                        <label className="form-label fw-semibold mb-1">Rencana Tindak Lanjut</label>
                                                        <AutoResizeTextarea minRows={2} placeholder="Misal: Replikasi modul ke biro lain atau pendampingan lanjutan triwulan depan..." value={evalForm.follow_up_plan} onChange={(e) => setEvalForm({ ...evalForm, follow_up_plan: e.target.value })} />
                                                    </div>
                                                    <div className="d-flex gap-2">
                                                        <button type="submit" className="btn btn-primary btn-sm flex-grow-1" disabled={submitting}>
                                                            {editingEvalId ? 'Simpan Perubahan Evaluasi' : 'Simpan Evaluasi Formulir 7–9'}
                                                        </button>
                                                        {editingEvalId && (
                                                            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={handleCancelEditEvaluation}>
                                                                Batal
                                                            </button>
                                                        )}
                                                    </div>
                                                </form>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="col-lg-7">
                                        {pendingPriorityPrograms.length > 0 && (
                                            <div className="card border-0 shadow-sm mb-3 border-start border-4 border-warning">
                                                <div className="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                    <div>
                                                        <span className="fw-semibold text-dark">
                                                            <i className="fas fa-clipboard-list text-warning me-2"></i>
                                                            Program Prioritas Belum Dievaluasi ({evalYearNum})
                                                        </span>
                                                        <span className="badge bg-warning-subtle text-dark ms-2">
                                                            {pendingPriorityPrograms.length} Program
                                                        </span>
                                                        {realizedPendingCount > 0 && (
                                                            <span className="badge bg-danger-subtle text-danger ms-1">
                                                                {realizedPendingCount} Sudah Ada Realisasi
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="btn-group btn-group-sm">
                                                        <button
                                                            type="button"
                                                            className={`btn ${pendingEvalFilter === 'ALL' ? 'btn-primary' : 'btn-outline-secondary'} py-0 px-2`}
                                                            style={{ fontSize: '0.72rem' }}
                                                            onClick={() => setPendingEvalFilter('ALL')}
                                                        >
                                                            Semua ({pendingPriorityPrograms.length})
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className={`btn ${pendingEvalFilter === 'REALIZED' ? 'btn-primary' : 'btn-outline-secondary'} py-0 px-2`}
                                                            style={{ fontSize: '0.72rem' }}
                                                            onClick={() => setPendingEvalFilter('REALIZED')}
                                                        >
                                                            Ada Realisasi ({realizedPendingCount})
                                                        </button>
                                                    </div>
                                                </div>
                                                <div className="card-body py-2 px-3 small">
                                                    {visiblePendingPrograms.length === 0 ? (
                                                        <div className="text-muted py-1">Tidak ada program dengan realisasi LMS/IDP yang belum dievaluasi pada tahun {evalYearNum}.</div>
                                                    ) : (
                                                        <div className="d-flex flex-column gap-2">
                                                            {visiblePendingPrograms.map(({ prog, metric, hasRealization, yearTarget }) => (
                                                                <div
                                                                    key={prog.id}
                                                                    className={`p-2 rounded border d-flex flex-wrap justify-content-between align-items-center gap-2 ${String(evalForm.hcdp_program) === String(prog.id) ? 'bg-primary-subtle border-primary' : 'bg-light'}`}
                                                                >
                                                                    <div style={{ minWidth: '220px', flex: '1 1 260px' }}>
                                                                        <div className="fw-semibold text-dark">{prog.competency_name}</div>
                                                                        <div className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                                            {prog.method_display || prog.method} &bull; Target {evalYearNum}: <strong>{yearTarget} org</strong>
                                                                            {hasRealization && metric && (
                                                                                <span className="text-primary fw-semibold ms-2">
                                                                                    | Realisasi: {Math.max(Number(metric.enrolled_count || 0), Number(metric.idp_participants || 0))} org
                                                                                    {Number(metric.kirkpatrick_avg || 0) > 0 ? ` • L1: ${metric.kirkpatrick_avg}` : ''}
                                                                                    {Number(metric.l2_learning_avg || 0) > 0 ? ` • L2: ${metric.l2_learning_avg}%` : ''}
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                    </div>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-primary btn-sm py-0 px-2 flex-shrink-0"
                                                                        style={{ fontSize: '0.72rem' }}
                                                                        onClick={() => {
                                                                            setEditingEvalId(null);
                                                                            setEvalForm(buildSyncedEvalDraft(prog.id, evalYearNum, EMPTY_EVAL_FORM));
                                                                            Toast().fire({
                                                                                icon: 'info',
                                                                                title: `"${prog.competency_name}" dimuat otomatis ke Form 7–9.`,
                                                                            });
                                                                        }}
                                                                    >
                                                                        Evaluasi Sekarang &rarr;
                                                                    </button>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    )}
                                                    {filteredPendingPrograms.length > 6 && (
                                                        <div className="text-end mt-2">
                                                            <button
                                                                type="button"
                                                                className="btn btn-link btn-sm p-0 text-decoration-none"
                                                                style={{ fontSize: '0.74rem' }}
                                                                onClick={() => setShowAllPendingEval((v) => !v)}
                                                            >
                                                                {showAllPendingEval
                                                                    ? 'Tampilkan Lebih Sedikit'
                                                                    : `Lihat Semua (${filteredPendingPrograms.length} Program)`}
                                                            </button>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        )}

                                        {lmsMetrics.length > 0 && (
                                            <div className="card border-0 shadow-sm mb-3">
                                                <div className="card-header bg-white fw-semibold d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                    <span>
                                                        <i className="fas fa-chart-bar text-info me-2"></i>
                                                        Agregat Realisasi &amp; Evaluasi Kirkpatrick L1–L2 (LMS) + L3–L4 (IDP Atasan)
                                                    </span>
                                                    <span className="text-muted fw-normal" style={{ fontSize: '0.72rem' }}>
                                                        Klik &quot;+ Tarik ke Form&quot; untuk mengisi otomatis Form 7–9
                                                    </span>
                                                </div>
                                                <div className="table-responsive">
                                                    <table className="table table-sm mb-0 small align-middle">
                                                        <thead className="table-light">
                                                            <tr>
                                                                <th className="text-center" style={{ width: '46px' }}>No.</th>
                                                                <th>Program / Kursus LMS</th>
                                                                <th>Realisasi (LMS &amp; IDP)</th>
                                                                <th>Skor L1–L2 (LMS) &amp; L3–L4 (Atasan)</th>
                                                                <th className="text-center">Aksi</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody>
                                                            {lmsMetrics.map((m, idx) => (
                                                                <tr key={m.hcdp_program_id}>
                                                                    <td className="text-muted text-center">{idx + 1}</td>
                                                                    <td><strong>{m.program_name}</strong><div className="text-muted">{m.course_title}</div></td>
                                                                    <td>
                                                                        <div>
                                                                            {m.enrolled_count} LMS
                                                                            {Number(m.completion_avg) > 0 && (
                                                                                <span className="text-muted ms-1">({m.completion_avg}%)</span>
                                                                            )}
                                                                        </div>
                                                                        {(m.idp_participants > 0 || m.idp_realized_jp > 0) && (
                                                                            <div className="text-primary fw-semibold" style={{ fontSize: '0.72rem' }}>
                                                                                IDP: {m.idp_participants} Pegawai ({m.idp_realized_jp} JP)
                                                                            </div>
                                                                        )}
                                                                    </td>
                                                                    <td>
                                                                        <div className="d-flex flex-wrap gap-1 align-items-center">
                                                                            <span>L1:</span>
                                                                            {Number(m.kirkpatrick_avg) > 0 ? (
                                                                                <span className="badge bg-success">{m.kirkpatrick_avg}/5</span>
                                                                            ) : (
                                                                                <span className="badge bg-secondary-subtle text-secondary">-</span>
                                                                            )}
                                                                            <span className="text-muted">({m.kirkpatrick_count})</span>
                                                                            <span className="ms-1">L2:</span>
                                                                            {Number(m.l2_learning_avg) > 0 ? (
                                                                                <span className="badge bg-primary">{m.l2_learning_avg}%</span>
                                                                            ) : (
                                                                                <span className="badge bg-secondary-subtle text-secondary">-</span>
                                                                            )}
                                                                        </div>
                                                                        {(Number(m.pre_test_avg) > 0 || Number(m.post_test_avg) > 0 || Number(m.n_gain_count) > 0) && (
                                                                            <div className="mt-1 d-flex flex-wrap gap-1 align-items-center" style={{ fontSize: '0.7rem' }}>
                                                                                <span className="badge bg-light text-dark border">
                                                                                    Pre {m.pre_test_avg}% &rarr; Post {m.post_test_avg}%
                                                                                </span>
                                                                                {Number(m.n_gain_count) > 0 && (
                                                                                    <span className={`badge ${Number(m.n_gain_avg) >= 70 ? 'bg-success-subtle text-success' : Number(m.n_gain_avg) >= 30 ? 'bg-info-subtle text-info' : 'bg-secondary-subtle text-secondary'}`}>
                                                                                        N-Gain {m.n_gain_avg}% ({m.n_gain_count})
                                                                                    </span>
                                                                                )}
                                                                            </div>
                                                                        )}
                                                                        {m.l3l4_count > 0 && (
                                                                            <div className="mt-1 d-flex flex-wrap gap-1">
                                                                                <span className="badge bg-warning-subtle text-dark">L3: {m.avg_l3_behavior}/5</span>
                                                                                <span className="badge bg-info-subtle text-dark">L4: {m.avg_l4_result}/5</span>
                                                                                <span className="text-muted">({m.l3l4_count} nilai)</span>
                                                                            </div>
                                                                        )}
                                                                    </td>
                                                                    <td className="text-end">
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-outline-primary btn-sm py-0 px-2"
                                                                            style={{ fontSize: '0.71rem' }}
                                                                            onClick={() => {
                                                                                setEditingEvalId(null);
                                                                                setEvalForm(buildSyncedEvalDraft(m.hcdp_program_id, evalForm.evaluation_year, EMPTY_EVAL_FORM));
                                                                                Toast().fire({ icon: 'info', title: `Form 4–6 & Metrik "${m.program_name}" dimuat ke Form 7–9.` });
                                                                            }}
                                                                        >
                                                                            + Tarik ke Form
                                                                        </button>
                                                                    </td>
                                                                </tr>
                                                            ))}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            </div>
                                        )}

                                        <div className="card border-0 shadow-sm">
                                            <div className="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                <span className="fw-semibold">Rekap Evaluasi HCDP (Formulir 7–9) — {filteredEvaluations.length}</span>
                                                <input
                                                    type="text"
                                                    className="form-control form-control-sm"
                                                    style={{ width: '220px' }}
                                                    placeholder="Cari program, tahun, RoTI..."
                                                    value={evalSearch}
                                                    onChange={(e) => { setEvalSearch(e.target.value); setEvalPage(1); }}
                                                />
                                            </div>
                                            <div className="table-responsive">
                                                <table className="table table-hover align-middle mb-0 small">
                                                    <thead className="table-light">
                                                        <tr>
                                                            <th className="text-center" style={{ width: '46px' }}>No.</th>
                                                            <th>Tahun &amp; Program</th>
                                                            <th>Realisasi</th>
                                                            <th>Kesesuaian</th>
                                                            <th>Tindak Lanjut &amp; RoTI</th>
                                                            <th className="text-center" style={{ width: '110px' }}>Aksi</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {pagedEvaluations.length === 0 ? (
                                                            <tr><td colSpan="6" className="text-center py-4 text-muted">Belum ada catatan evaluasi tahunan HCDP.</td></tr>
                                                        ) : pagedEvaluations.map((ev, idx) => {
                                                            const form7Ok = ev.pathway_aligned && ev.schedule_and_quota_aligned && ev.budget_aligned;
                                                            const form8Ok = ev.objective_aligned && ev.participant_aligned && ev.method_aligned && ev.content_aligned;
                                                            const evProg = allPrograms.find((p) => String(p.id) === String(ev.hcdp_program));
                                                            const evPlan = getProgramAnnualPlan(evProg, ev.evaluation_year);
                                                            const partPct = evPlan.plannedParticipants > 0
                                                                ? Math.round((Number(ev.realized_participants || 0) / evPlan.plannedParticipants) * 100)
                                                                : null;
                                                            const budPct = evPlan.plannedBudget > 0
                                                                ? Math.round((Number(ev.realized_budget || 0) / evPlan.plannedBudget) * 100)
                                                                : null;
                                                            return (
                                                                <tr key={ev.id}>
                                                                    <td className="text-muted text-center">{(safeEvalPage - 1) * hcdpPageSize + idx + 1}</td>
                                                                    <td>
                                                                        <span className="badge bg-primary">{ev.evaluation_year}</span>
                                                                        <div className="fw-semibold mt-1">{ev.program_title}</div>
                                                                    </td>
                                                                    <td>
                                                                        <div>
                                                                            {ev.realized_participants} Peserta
                                                                            {partPct !== null && (
                                                                                <span
                                                                                    className={`badge ms-1 ${partPct >= 100 ? 'bg-success-subtle text-success' : partPct >= 50 ? 'bg-warning-subtle text-dark' : 'bg-danger-subtle text-danger'}`}
                                                                                    style={{ fontSize: '0.67rem' }}
                                                                                >
                                                                                    Target {evPlan.plannedParticipants} ({partPct}%)
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        <div className="text-muted">
                                                                            {formatRupiah(ev.realized_budget)}
                                                                            {budPct !== null && (
                                                                                <span
                                                                                    className={`badge ms-1 ${budPct <= 100 ? 'bg-info-subtle text-dark' : 'bg-danger-subtle text-danger'}`}
                                                                                    style={{ fontSize: '0.67rem' }}
                                                                                >
                                                                                    Pagu {formatRupiah(evPlan.plannedBudget)} ({budPct}%)
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        {Number(ev.realized_participants) > 0 && Number(ev.realized_budget) > 0 && (
                                                                            <div className="text-muted" style={{ fontSize: '0.7rem' }}>
                                                                                Biaya/Peserta: <strong>{formatRupiah(Math.round(Number(ev.realized_budget) / Number(ev.realized_participants)))}</strong>
                                                                            </div>
                                                                        )}
                                                                    </td>
                                                                    <td>
                                                                        <div className="d-flex flex-column gap-1">
                                                                            <span className={`badge ${form7Ok ? 'bg-success-subtle text-success' : 'bg-warning-subtle text-dark'}`}>
                                                                                Form 7: {form7Ok ? 'Sesuai' : 'Penyesuaian'}
                                                                            </span>
                                                                            <span className={`badge ${form8Ok ? 'bg-info-subtle text-info' : 'bg-warning-subtle text-dark'}`}>
                                                                                Form 8: {form8Ok ? 'Sesuai' : 'Penyesuaian'}
                                                                            </span>
                                                                        </div>
                                                                    </td>
                                                                    <td>
                                                                        <div>{ev.follow_up_plan || '-'}</div>
                                                                        {ev.roti_or_cippo_notes && <div className="text-muted">{ev.roti_or_cippo_notes}</div>}
                                                                        {(ev.kirkpatrick_l1_score || ev.kirkpatrick_l2_score || ev.kirkpatrick_l3_behavior_score || ev.kirkpatrick_l4_result_score) && (
                                                                            <div className="d-flex flex-wrap gap-1 mt-1">
                                                                                {ev.kirkpatrick_l1_score && <span className="badge bg-primary-subtle text-primary">L1: {ev.kirkpatrick_l1_score}</span>}
                                                                                {ev.kirkpatrick_l2_score && <span className="badge bg-info-subtle text-info">L2: {ev.kirkpatrick_l2_score}%</span>}
                                                                                {ev.kirkpatrick_l3_behavior_score && <span className="badge bg-warning-subtle text-dark">L3: {ev.kirkpatrick_l3_behavior_score}/5</span>}
                                                                                {ev.kirkpatrick_l4_result_score && <span className="badge bg-success-subtle text-success">L4: {ev.kirkpatrick_l4_result_score}/5</span>}
                                                                            </div>
                                                                        )}
                                                                    </td>
                                                                    <td className="text-end">
                                                                        <div className="btn-group btn-group-sm">
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-outline-primary"
                                                                                title="Edit Evaluasi"
                                                                                onClick={() => handleStartEditEvaluation(ev)}
                                                                            >
                                                                                <i className="fas fa-edit"></i>
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-outline-danger"
                                                                                title="Hapus Evaluasi"
                                                                                onClick={() => handleDeleteEvaluation(ev)}
                                                                            >
                                                                                <i className="fas fa-trash"></i>
                                                                            </button>
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                            </div>
                                            {filteredEvaluations.length > 0 && (
                                                <div className="card-footer bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                                    <div className="d-flex flex-wrap align-items-center gap-2">
                                                        <span className="text-muted">Menampilkan halaman {safeEvalPage} dari {totalEvalPages} ({filteredEvaluations.length} evaluasi)</span>
                                                        <div className="d-flex align-items-center gap-1">
                                                            <span className="text-muted">Baris:</span>
                                                            <select
                                                                className="form-select form-select-sm"
                                                                style={{ width: 'auto' }}
                                                                value={hcdpPageSize}
                                                                onChange={(e) => {
                                                                    setMandatePage(1);
                                                                    setNeedPage(1);
                                                                    setProgramPage(1);
                                                                    setEvalPage(1);
                                                                    setHcdpPageSize(Number(e.target.value));
                                                                }}
                                                            >
                                                                {[10, 20, 50, 100].map((sz) => (
                                                                    <option key={sz} value={sz}>{sz}</option>
                                                                ))}
                                                            </select>
                                                        </div>
                                                    </div>
                                                    <div className="btn-group btn-group-sm">
                                                        <button type="button" className="btn btn-outline-secondary" disabled={safeEvalPage <= 1} onClick={() => setEvalPage((p) => Math.max(1, p - 1))}>Sebelumnya</button>
                                                        <button type="button" className="btn btn-outline-secondary" disabled={safeEvalPage >= totalEvalPages} onClick={() => setEvalPage((p) => p + 1)}>Berikutnya</button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })()}

                    {/* STEP 5: RAP UNIT KERJA (PASAL 5 PERSESJEN) */}
                    {activeStep === 'rap' && (() => {
                        const unitsAll = rapData.units_summary || [];
                        const itemsAll = rapData.items || [];
                        const totalIdps = unitsAll.reduce((acc, u) => acc + Number(u.employee_idp_count || 0), 0);
                        const totalVerified = itemsAll.filter((it) => it.is_verified).length;
                        const totalTargetJp = itemsAll.reduce((acc, it) => acc + Number(it.target_jp || 0), 0);
                        const totalRealizedJp = itemsAll.reduce((acc, it) => acc + Number(it.realized_jp || 0), 0);

                        const qUnit = rapUnitSearch.trim().toLowerCase();
                        const filteredUnits = unitsAll.filter((u) => !qUnit || (u.unit_name || '').toLowerCase().includes(qUnit));
                        const totalUnitPages = Math.max(1, Math.ceil(filteredUnits.length / hcdpPageSize));
                        const safeUnitPage = Math.min(rapUnitPage, totalUnitPages);
                        const pagedUnits = filteredUnits.slice((safeUnitPage - 1) * hcdpPageSize, safeUnitPage * hcdpPageSize);

                        const qItem = rapItemSearch.trim().toLowerCase();
                        const filteredRapItems = itemsAll.filter((it) => {
                            if (rapItemStatusFilter === 'VERIFIED' && !it.is_verified) return false;
                            if (rapItemStatusFilter === 'PENDING' && it.is_verified) return false;
                            if (rapItemMethodFilter && it.method !== rapItemMethodFilter) return false;
                            if (rapItemPriorityFilter && it.priority !== rapItemPriorityFilter) return false;
                            if (rapSkjFilter && !(it.competency_title || '').toUpperCase().includes(rapSkjFilter.toUpperCase())) return false;
                            if (!qItem) return true;
                            return (
                                (it.employee_name || '').toLowerCase().includes(qItem) ||
                                (it.unit_name || '').toLowerCase().includes(qItem) ||
                                (it.competency_title || '').toLowerCase().includes(qItem) ||
                                (it.learning_source || '').toLowerCase().includes(qItem) ||
                                (it.pathway_display || '').toLowerCase().includes(qItem)
                            );
                        });
                        const totalRapItemPages = Math.max(1, Math.ceil(filteredRapItems.length / hcdpPageSize));
                        const safeRapItemPage = Math.min(rapItemPage, totalRapItemPages);
                        const pagedRapItems = filteredRapItems.slice((safeRapItemPage - 1) * hcdpPageSize, safeRapItemPage * hcdpPageSize);

                        const unorIndukList = rapData.unor_induk_summary || [];
                        const sotkHierarchyList = rapData.sotk_hierarchy_summary || [];
                        const incompleteUnorInduk = unorIndukList.filter((u) => u.completed_idp_count < u.total_employees);
                        const filteredUnorInduk = incompleteUnorInduk.filter((u) => !rapUnorIndukFilter || u.unor_induk_nama === rapUnorIndukFilter);
                        const scopeShortLabel = rapScope === 'IN_REVIEW' ? 'Resmi + Proses Review' : 'Resmi (CLO/SKP)';

                        return (
                            <div>
                                <div className="alert alert-light border py-2 px-3 mb-3 small">
                                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                        <div>
                                            <span className="fw-bold text-dark">
                                                <i className="fas fa-sitemap text-primary me-1"></i>
                                                Konsolidasi Otomatis RAP Unit Kerja — Pasal 5 Persesjen
                                            </span>
                                            <span className="badge bg-info-subtle text-dark ms-2">Otomatis dari IDP Pegawai (Tanpa Input Manual)</span>
                                        </div>
                                        <div className="d-flex flex-wrap gap-1">
                                            <button
                                                type="button"
                                                className="btn btn-outline-info btn-sm py-0 px-2 text-dark"
                                                style={{ fontSize: '0.72rem' }}
                                                onClick={() => setShowRapGlossary((prev) => !prev)}
                                            >
                                                <i className="fas fa-book-open me-1"></i>
                                                {showRapGlossary ? 'Sembunyikan Kamus Istilah' : 'Kamus Singkatan & Istilah RAP (6)'}
                                            </button>
                                            <button
                                                type="button"
                                                className="btn btn-outline-primary btn-sm py-0 px-2"
                                                style={{ fontSize: '0.72rem' }}
                                                onClick={() => setShowRapGuide((prev) => !prev)}
                                            >
                                                {showRapGuide ? 'Sembunyikan Panduan' : 'Lihat Panduan RAP Unit'}
                                            </button>
                                        </div>
                                    </div>
                                    {showRapGlossary && (
                                        <div className="mt-2 pt-2 border-top">
                                            <div className="fw-semibold text-primary mb-1" style={{ fontSize: '0.73rem' }}>
                                                Kamus Singkatan &amp; Arti Kolom RAP Unit Kerja:
                                            </div>
                                            <div className="row g-1" style={{ fontSize: '0.72rem' }}>
                                                {RAP_GLOSSARY.map((item) => (
                                                    <div key={item.term} className="col-md-6 col-xl-4">
                                                        <div className="p-2 rounded bg-white border h-100">
                                                            <div><span className="fw-bold text-primary">{item.term}</span> <span className="text-dark fw-semibold">({item.full})</span></div>
                                                            <div className="text-success fw-semibold" style={{ fontSize: '0.7rem' }}>{item.idLabel}</div>
                                                            <div className="text-muted mt-1">{item.desc}</div>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                    {showRapGuide && (
                                        <div className="mt-2 pt-2 border-top">
                                            <div className="row g-2" style={{ fontSize: '0.74rem' }}>
                                                <div className="col-md-4">
                                                    <div className="p-2 rounded bg-white border h-100">
                                                        <div className="fw-bold text-primary mb-1">1. Sumber Data Otomatis (Bukan Form Input)</div>
                                                        <div className="text-muted">Seluruh data di tab ini ditarik otomatis dari usulan <strong>IDP Pegawai</strong> pada tahun berjalan. Anda tidak perlu mengetik ulang rencana belajar di sini.</div>
                                                    </div>
                                                </div>
                                                <div className="col-md-4">
                                                    <div className="p-2 rounded bg-white border h-100">
                                                        <div className="fw-bold text-success mb-1">2. Cara Membaca &amp; Menyaring Data</div>
                                                        <div className="text-muted">Klik kartu <strong>Rumpun SKJ (T.01–T.06)</strong> atau klik salah satu baris <strong>Unit Kerja</strong> untuk langsung menyaring daftar butir rencana di sebelah kanan.</div>
                                                    </div>
                                                </div>
                                                <div className="col-md-4">
                                                    <div className="p-2 rounded bg-white border h-100">
                                                        <div className="fw-bold text-info mb-1">3. Tindak Lanjut &amp; Ekspor (.xlsx)</div>
                                                        <div className="text-muted">Pantau unit yang masih <strong>belum ada IDP</strong>, lalu klik <strong>Ekspor RAP (.xlsx)</strong> sebagai bahan rapat penyusunan program HCDP (Form 2–6).</div>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <div className="row g-2 mb-3">
                                    <div className="col-6 col-md-3">
                                        <div className="card border-0 shadow-sm h-100">
                                            <div className="card-body py-2 px-3">
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Cakupan Unit Kerja ({rapYear})</div>
                                                <div className="fw-bold fs-5 text-primary">{unitsAll.length} <span className="fs-6 fw-normal text-muted">/ {orgUnits.length} Unit</span></div>
                                                <div className="text-muted" style={{ fontSize: '0.67rem' }}>Filter: {scopeShortLabel}</div>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="col-6 col-md-3">
                                        <div className="card border-0 shadow-sm h-100">
                                            <div className="card-body py-2 px-3">
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Total Dokumen IDP</div>
                                                <div className="fw-bold fs-5 text-dark">{totalIdps} <span className="fs-6 fw-normal text-muted">Pegawai</span></div>
                                                <div className="text-muted" style={{ fontSize: '0.67rem' }}>Filter: {scopeShortLabel}</div>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="col-6 col-md-3">
                                        <div className="card border-0 shadow-sm h-100">
                                            <div className="card-body py-2 px-3">
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Butir Terverifikasi KK/CLO</div>
                                                <div className="fw-bold fs-5 text-success">{totalVerified} <span className="fs-6 fw-normal text-muted">/ {itemsAll.length} Butir</span></div>
                                                <div className="text-muted" style={{ fontSize: '0.67rem' }}>Filter: {scopeShortLabel}</div>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="col-6 col-md-3">
                                        <div className="card border-0 shadow-sm h-100">
                                            <div className="card-body py-2 px-3">
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Realisasi / Target JP</div>
                                                <div className="fw-bold fs-6 text-info">{totalRealizedJp} <span className="text-muted fw-normal">/ {totalTargetJp} JP</span></div>
                                                <div className="text-muted" style={{ fontSize: '0.67rem' }}>Filter: {scopeShortLabel}</div>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div className="card border-0 shadow-sm mb-3">
                                    <div className="card-body">
                                        {Number(rapYear) <= 2026 && (
                                            <div className="alert alert-info border-info-subtle small py-2 px-3 mb-3">
                                                <i className="fas fa-info-circle me-2"></i>
                                                <strong>Catatan Siklus {rapYear} (Manual / Luring):</strong>{' '}
                                                Sebagian besar dokumen IDP Tahun {rapYear} disusun secara manual oleh pegawai di luar sistem dan telah digunakan sebagai referensi penyusunan RAP Unit Kerja serta HCDP Instansi 2025–2029. Konsolidasi digital penuh dari IDP Pegawai ke RAP Unit Kerja berjalan mulai siklus <strong>2027</strong>.
                                            </div>
                                        )}
                                        <div className="d-flex flex-wrap justify-content-between align-items-end gap-2">
                                            <div className="d-flex flex-wrap gap-2 align-items-end w-100">
                                                <div>
                                                    <label className="form-label fw-semibold small mb-1">1. Tahun Siklus IDP</label>
                                                    <input type="number" className="form-control form-control-sm" style={{ width: '100px' }} value={rapYear} onChange={(e) => { setRapUnitPage(1); setRapItemPage(1); setRapYear(Number(e.target.value || new Date().getFullYear())); }} />
                                                </div>
                                                <div>
                                                    <label className="form-label fw-semibold small mb-1">2. Filter Unit Organisasi</label>
                                                    <select className="form-select form-select-sm" style={{ width: 'auto', minWidth: '240px' }} value={rapUnitId} onChange={(e) => { setRapUnitPage(1); setRapItemPage(1); setRapUnitId(e.target.value); }}>
                                                        <option value="">-- Semua Unit Kerja --</option>
                                                        {orgUnits.map((u) => (
                                                            <option key={u.id} value={u.id}>{u.name}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                                {(rapUnitId || rapSkjFilter) && (
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-secondary btn-sm"
                                                        onClick={() => { setRapUnitId(''); setRapSkjFilter(''); setRapItemPage(1); }}
                                                    >
                                                        <i className="fas fa-times me-1"></i>Reset Filter
                                                    </button>
                                                )}
                                                <div className="ms-auto">
                                                    <label className="form-label fw-semibold small mb-1 d-block text-end">3. Cakupan Status IDP</label>
                                                    <select className="form-select form-select-sm" style={{ width: 'auto', minWidth: '250px' }} value={rapScope} onChange={(e) => { setRapUnitPage(1); setRapItemPage(1); setRapScope(e.target.value); }}>
                                                        <option value="APPROVED">Resmi (Disetujui CLO / Aktif SKP)</option>
                                                        <option value="IN_REVIEW">Termasuk Proses Review (Atasan / KK)</option>
                                                    </select>
                                                </div>
                                            </div>
                                            <div className="d-flex flex-wrap gap-2 ms-auto justify-content-end">
                                                {incompleteUnorInduk.length > 0 && (
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-warning text-dark btn-sm"
                                                        onClick={() => setShowRapMissingUnits((prev) => !prev)}
                                                    >
                                                        <i className="fas fa-exclamation-triangle me-1"></i>
                                                        Unit Induk Belum Selesai IDP ({incompleteUnorInduk.length})
                                                    </button>
                                                )}
                                                <button className="btn btn-outline-success btn-sm" onClick={handleExportRap}>
                                                    <i className="fas fa-file-excel me-1"></i>Ekspor RAP (.xlsx)
                                                </button>
                                            </div>
                                        </div>
                                        {showRapMissingUnits && (incompleteUnorInduk.length > 0 || sotkHierarchyList.length > 0) && (() => {
                                            const selectedSotkNode = sotkHierarchyList.find((n) => n.id === selectedSotkUnitId) || null;
                                            const chartSource = rapUnitViewMode === 'sotk'
                                                ? (selectedSotkNode ? [selectedSotkNode] : sotkHierarchyList.filter((n) => n.depth === 0))
                                                : (rapUnorIndukFilter ? filteredUnorInduk : unorIndukList);
                                            const sumCompleted = chartSource.reduce((acc, u) => acc + Number(u.completed_idp_count || 0), 0);
                                            const sumInReview = chartSource.reduce((acc, u) => acc + Number(u.in_review_idp_count || 0), 0);
                                            const sumNotStarted = chartSource.reduce((acc, u) => acc + Number(u.not_started_count || 0), 0);
                                            const sumTotal = sumCompleted + sumInReview + sumNotStarted;
                                            const pieData = [
                                                { name: 'Selesai IDP', value: sumCompleted, color: '#198754' },
                                                { name: 'Proses Review', value: sumInReview, color: '#0dcaf0' },
                                                { name: 'Belum Mulai / Draf', value: sumNotStarted, color: '#ffc107' },
                                            ].filter((d) => d.value > 0);

                                            const sotkChildrenMap = {};
                                            sotkHierarchyList.forEach((n) => {
                                                const key = n.parent_id || 'root';
                                                if (!sotkChildrenMap[key]) sotkChildrenMap[key] = [];
                                                sotkChildrenMap[key].push(n);
                                            });
                                            const visibleSotkNodes = [];
                                            const walkSotk = (parentKey) => {
                                                const children = sotkChildrenMap[parentKey] || [];
                                                children.forEach((node) => {
                                                    visibleSotkNodes.push(node);
                                                    if (node.has_children && expandedSotkIds[node.id]) {
                                                        walkSotk(node.id);
                                                    }
                                                });
                                            };
                                            walkSotk('root');

                                            return (
                                                <div className="mt-2 pt-2 border-top small">
                                                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                                                        <div className="d-flex flex-wrap align-items-center gap-2">
                                                            <span className="fw-semibold text-warning-emphasis">
                                                                Progres Penyelesaian IDP ({rapYear}):
                                                            </span>
                                                            {sotkHierarchyList.length > 0 && (
                                                                <div className="btn-group btn-group-sm" role="group">
                                                                    <button
                                                                        type="button"
                                                                        className={`btn ${rapUnitViewMode === 'induk' ? 'btn-primary' : 'btn-outline-secondary'}`}
                                                                        style={{ fontSize: '0.72rem' }}
                                                                        onClick={() => { setRapUnitViewMode('induk'); setSelectedSotkUnitId(null); }}
                                                                    >
                                                                        Per Unit Induk
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className={`btn ${rapUnitViewMode === 'sotk' ? 'btn-primary' : 'btn-outline-secondary'}`}
                                                                        style={{ fontSize: '0.72rem' }}
                                                                        onClick={() => { setRapUnitViewMode('sotk'); setRapUnorIndukFilter(''); }}
                                                                    >
                                                                        Hierarki SOTK (Roll-up)
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>
                                                        {rapUnitViewMode === 'induk' ? (
                                                            <div className="d-flex flex-wrap align-items-center gap-2">
                                                                {rapUnorIndukFilter && (
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                                        style={{ fontSize: '0.72rem' }}
                                                                        onClick={() => setRapUnorIndukFilter('')}
                                                                    >
                                                                        Tampilkan Semua Unit
                                                                    </button>
                                                                )}
                                                                <select
                                                                    className="form-select form-select-sm"
                                                                    style={{ width: 'auto', minWidth: '250px' }}
                                                                    value={rapUnorIndukFilter}
                                                                    onChange={(e) => setRapUnorIndukFilter(e.target.value)}
                                                                >
                                                                    <option value="">-- Semua Unit Organisasi Induk ({incompleteUnorInduk.length}) --</option>
                                                                    {incompleteUnorInduk.map((u) => (
                                                                        <option key={u.unor_induk_nama} value={u.unor_induk_nama}>
                                                                            {u.unor_induk_nama} ({u.completed_idp_count}/{u.total_employees})
                                                                        </option>
                                                                    ))}
                                                                </select>
                                                            </div>
                                                        ) : (
                                                            <div className="d-flex flex-wrap align-items-center gap-2">
                                                                {selectedSotkUnitId && (
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                                        style={{ fontSize: '0.72rem' }}
                                                                        onClick={() => setSelectedSotkUnitId(null)}
                                                                    >
                                                                        Reset Pilihan Unit
                                                                    </button>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                    <div className="row g-3 align-items-stretch">
                                                        <div className="col-lg-4">
                                                            <div className="p-2 rounded border bg-light h-100 d-flex flex-column justify-content-between">
                                                                <div className="text-center fw-semibold text-dark" style={{ fontSize: '0.76rem' }}>
                                                                    {rapUnitViewMode === 'sotk'
                                                                        ? (selectedSotkNode ? selectedSotkNode.name : `Seluruh Unit SOTK (${sumTotal} Pegawai)`)
                                                                        : (rapUnorIndukFilter || `Seluruh Unit Induk (${sumTotal} Pegawai)`)}
                                                                </div>
                                                                <div style={{ width: '100%', height: 220 }}>
                                                                    {pieData.length === 0 ? (
                                                                        <div className="h-100 d-flex align-items-center justify-content-center text-muted">Belum ada data pegawai.</div>
                                                                    ) : (
                                                                        <ResponsiveContainer width="100%" height="100%">
                                                                            <PieChart>
                                                                                <Pie
                                                                                    data={pieData}
                                                                                    dataKey="value"
                                                                                    nameKey="name"
                                                                                    cx="50%"
                                                                                    cy="45%"
                                                                                    innerRadius={38}
                                                                                    outerRadius={68}
                                                                                    paddingAngle={2}
                                                                                >
                                                                                    {pieData.map((entry) => (
                                                                                        <Cell key={entry.name} fill={entry.color} />
                                                                                    ))}
                                                                                </Pie>
                                                                                <Tooltip formatter={(val) => [`${val} Pegawai`, 'Jumlah']} />
                                                                                <Legend verticalAlign="bottom" height={36} wrapperStyle={{ fontSize: '0.72rem' }} />
                                                                            </PieChart>
                                                                        </ResponsiveContainer>
                                                                    )}
                                                                </div>
                                                                <div className="d-flex flex-wrap justify-content-center gap-1 mt-1" style={{ fontSize: '0.7rem' }}>
                                                                    <span className="badge bg-success-subtle text-success">Selesai: {sumCompleted}</span>
                                                                    <span className="badge bg-info-subtle text-dark">Review: {sumInReview}</span>
                                                                    <span className="badge bg-warning-subtle text-dark">Belum: {sumNotStarted}</span>
                                                                </div>
                                                            </div>
                                                        </div>
                                                        <div className="col-lg-8">
                                                            <div className="border rounded bg-white" style={{ maxHeight: '300px', overflowY: 'auto' }}>
                                                                <div className="list-group list-group-flush">
                                                                    {rapUnitViewMode === 'sotk' ? (
                                                                        visibleSotkNodes.map((node) => {
                                                                            const pct = node.total_employees > 0 ? Math.round((node.completed_idp_count / node.total_employees) * 100) : 0;
                                                                            const isActive = selectedSotkUnitId === node.id;
                                                                            const isExpanded = !!expandedSotkIds[node.id];
                                                                            return (
                                                                                <div
                                                                                    key={node.id}
                                                                                    className={`list-group-item py-2 px-3 ${isActive ? 'bg-primary text-white' : ''}`}
                                                                                    style={{ paddingLeft: `${12 + node.depth * 18}px`, cursor: 'pointer' }}
                                                                                    onClick={() => setSelectedSotkUnitId(isActive ? null : node.id)}
                                                                                >
                                                                                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-1">
                                                                                        <div className="fw-semibold d-flex align-items-center gap-1">
                                                                                            {node.has_children ? (
                                                                                                <button
                                                                                                    type="button"
                                                                                                    className={`btn btn-sm p-0 border-0 ${isActive ? 'text-white' : 'text-primary'}`}
                                                                                                    style={{ width: '18px', fontSize: '0.75rem' }}
                                                                                                    onClick={(e) => {
                                                                                                        e.stopPropagation();
                                                                                                        setExpandedSotkIds((prev) => ({ ...prev, [node.id]: !prev[node.id] }));
                                                                                                    }}
                                                                                                    title={isExpanded ? 'Tutup sub-unit' : 'Lihat sub-unit'}
                                                                                                >
                                                                                                    <i className={`fas fa-chevron-${isExpanded ? 'down' : 'right'}`}></i>
                                                                                                </button>
                                                                                            ) : (
                                                                                                <span style={{ width: '18px', display: 'inline-block' }} className="text-center opacity-50">•</span>
                                                                                            )}
                                                                                            <span>{node.name}</span>
                                                                                        </div>
                                                                                        <span className={`badge ${isActive ? 'bg-light text-dark' : node.completed_idp_count > 0 ? 'bg-success-subtle text-success' : 'bg-secondary-subtle text-dark'}`}>
                                                                                            Selesai IDP: {node.completed_idp_count} / {node.total_employees} Pegawai ({pct}%)
                                                                                        </span>
                                                                                    </div>
                                                                                    <div className="progress mt-1" style={{ height: '4px' }}>
                                                                                        <div className="progress-bar bg-success" style={{ width: `${pct}%` }} />
                                                                                    </div>
                                                                                    <div className="d-flex flex-wrap gap-2 mt-1" style={{ fontSize: '0.71rem' }}>
                                                                                        <span className={isActive ? 'opacity-75' : 'text-muted'}>
                                                                                            Proses Review: <strong>{node.in_review_idp_count}</strong>
                                                                                        </span>
                                                                                        <span className={isActive ? 'opacity-75' : 'text-muted'}>
                                                                                            Belum Mulai / Draf: <strong>{node.not_started_count}</strong>
                                                                                        </span>
                                                                                    </div>
                                                                                </div>
                                                                            );
                                                                        })
                                                                    ) : (
                                                                        filteredUnorInduk.map((u, idx) => {
                                                                            const pct = u.total_employees > 0 ? Math.round((u.completed_idp_count / u.total_employees) * 100) : 0;
                                                                            const isActive = rapUnorIndukFilter === u.unor_induk_nama;
                                                                            return (
                                                                                <button
                                                                                    key={u.unor_induk_nama}
                                                                                    type="button"
                                                                                    className={`list-group-item list-group-item-action text-start py-2 px-3 ${isActive ? 'active' : ''}`}
                                                                                    onClick={() => setRapUnorIndukFilter(isActive ? '' : u.unor_induk_nama)}
                                                                                >
                                                                                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-1">
                                                                                        <div className="fw-semibold">
                                                                                            <span className={`me-1 ${isActive ? 'opacity-75' : 'text-muted'}`}>{idx + 1}.</span>
                                                                                            {u.unor_induk_nama}
                                                                                        </div>
                                                                                        <span className={`badge ${isActive ? 'bg-light text-dark' : u.completed_idp_count > 0 ? 'bg-success-subtle text-success' : 'bg-secondary-subtle text-dark'}`}>
                                                                                            Selesai IDP: {u.completed_idp_count} / {u.total_employees} Pegawai ({pct}%)
                                                                                        </span>
                                                                                    </div>
                                                                                    <div className="progress mt-1" style={{ height: '5px' }}>
                                                                                        <div
                                                                                            className="progress-bar bg-success"
                                                                                            style={{ width: `${pct}%` }}
                                                                                        />
                                                                                    </div>
                                                                                    <div className="d-flex flex-wrap gap-2 mt-1" style={{ fontSize: '0.71rem' }}>
                                                                                        <span className={isActive ? 'opacity-75' : 'text-muted'}>
                                                                                            Proses Review: <strong>{u.in_review_idp_count}</strong>
                                                                                        </span>
                                                                                        <span className={isActive ? 'opacity-75' : 'text-muted'}>
                                                                                            Belum Mulai / Draf: <strong>{u.not_started_count}</strong>
                                                                                        </span>
                                                                                    </div>
                                                                                </button>
                                                                            );
                                                                        })
                                                                    )}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>
                                            );
                                        })()}
                                    </div>
                                </div>

                                {rapLoading ? (
                                    <div className="card border-0 shadow-sm p-4 text-center">Memuat konsolidasi RAP Unit Kerja...</div>
                                ) : (
                                    <>
                                        {(rapData.skj_domain_summary || []).length > 0 && (
                                            <div className="card border-0 shadow-sm mb-3">
                                                <div className="card-header bg-white fw-semibold small d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                    <span>
                                                        <i className="fas fa-book text-primary me-2"></i>
                                                        Peta Rumpun Kompetensi Teknis SKJ (Persesjen 5/2023 — T.01 s.d. T.06)
                                                    </span>
                                                    <span className="text-muted fw-normal">Klik kartu rumpun untuk menyaring daftar butir RAP {rapSkjFilter ? `(Aktif: ${rapSkjFilter})` : ''}</span>
                                                </div>
                                                <div className="card-body py-2">
                                                    <div className="row g-2">
                                                        {rapData.skj_domain_summary.map((dom) => {
                                                            const isSelected = rapSkjFilter === dom.code;
                                                            return (
                                                                <div key={dom.code} className="col-md-6 col-xl-4">
                                                                    <div
                                                                        role="button"
                                                                        tabIndex={0}
                                                                        onClick={() => { setRapSkjFilter(isSelected ? '' : dom.code); setRapItemPage(1); }}
                                                                        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setRapSkjFilter(isSelected ? '' : dom.code); setRapItemPage(1); } }}
                                                                        className={`p-2 rounded border h-100 small ${isSelected ? 'border-primary bg-primary-subtle' : 'bg-light'}`}
                                                                        style={{ cursor: 'pointer' }}
                                                                    >
                                                                        <div className="d-flex justify-content-between align-items-center mb-1">
                                                                            <span className="badge bg-primary">{dom.code}</span>
                                                                            <span className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                                                {dom.idp_items_count} Butir IDP • {dom.target_jp} JP • {dom.hcdp_needs_count} Gap HCDP
                                                                            </span>
                                                                        </div>
                                                                        <div className="fw-semibold text-dark" style={{ fontSize: '0.76rem' }}>{dom.name}</div>
                                                                    </div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                        <div className="row g-4">
                                            <div className="col-lg-5">
                                                <div className="card border-0 shadow-sm h-100">
                                                    <div className="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                        <div>
                                                            <span className="fw-semibold">Rekapitulasi RAP per Unit ({filteredUnits.length})</span>
                                                            <div className="text-muted" style={{ fontSize: '0.7rem' }}>Klik baris unit untuk menyaring daftar butir di kanan</div>
                                                        </div>
                                                        <input
                                                            type="text"
                                                            className="form-control form-control-sm"
                                                            style={{ width: '160px' }}
                                                            placeholder="Cari unit kerja..."
                                                            value={rapUnitSearch}
                                                            onChange={(e) => { setRapUnitSearch(e.target.value); setRapUnitPage(1); }}
                                                        />
                                                    </div>
                                                    <div className="table-responsive">
                                                        <table className="table table-sm table-hover align-middle mb-0 small">
                                                            <thead className="table-light">
                                                                <tr>
                                                                    <th className="text-center" style={{ width: '44px' }}>No.</th>
                                                                    <th>Unit Kerja</th>
                                                                    <th className="text-center">IDP</th>
                                                                    <th className="text-center">Verif.</th>
                                                                    <th className="text-center">JP (Real/Tgt)</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody>
                                                                {pagedUnits.length === 0 ? (
                                                                    <tr><td colSpan="5" className="text-center py-4 text-muted">Belum ada usulan IDP pada tahun {rapYear}.</td></tr>
                                                                ) : pagedUnits.map((u, idx) => {
                                                                    const isUnitSelected = u.unit_id && String(rapUnitId) === String(u.unit_id);
                                                                    return (
                                                                        <tr
                                                                            key={u.unit_name}
                                                                            className={isUnitSelected ? 'table-primary' : ''}
                                                                            style={{ cursor: u.unit_id ? 'pointer' : 'default' }}
                                                                            onClick={() => {
                                                                                if (!u.unit_id) return;
                                                                                setRapUnitId(isUnitSelected ? '' : String(u.unit_id));
                                                                                setRapItemPage(1);
                                                                            }}
                                                                        >
                                                                            <td className="text-muted text-center">{(safeUnitPage - 1) * hcdpPageSize + idx + 1}</td>
                                                                            <td>
                                                                                <div className="fw-semibold">{u.unit_name}</div>
                                                                                <div className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                                                    Formal: {u.by_method?.FORMAL || 0} • Social: {u.by_method?.SOCIAL || 0} • Exp: {u.by_method?.EXPERIENTIAL || 0}
                                                                                </div>
                                                                            </td>
                                                                            <td className="text-center">{u.employee_idp_count}</td>
                                                                            <td className="text-center">
                                                                                <span className={`badge ${u.verified_count === u.items_count && u.items_count > 0 ? 'bg-success-subtle text-success' : 'bg-warning-subtle text-dark'}`}>
                                                                                    {u.verified_count}/{u.items_count}
                                                                                </span>
                                                                            </td>
                                                                            <td className="text-center">{u.total_realized_jp}/{u.total_target_jp}</td>
                                                                        </tr>
                                                                    );
                                                                })}
                                                            </tbody>
                                                        </table>
                                                    </div>
                                                    {filteredUnits.length > 0 && (
                                                        <div className="card-footer bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                                            <div className="d-flex flex-wrap align-items-center gap-2">
                                                                <span className="text-muted">Hal. {safeUnitPage}/{totalUnitPages} ({filteredUnits.length})</span>
                                                                <div className="d-flex align-items-center gap-1">
                                                                    <span className="text-muted">Baris:</span>
                                                                    <select
                                                                        className="form-select form-select-sm"
                                                                        style={{ width: 'auto' }}
                                                                        value={hcdpPageSize}
                                                                        onChange={(e) => {
                                                                            setMandatePage(1); setNeedPage(1); setProgramPage(1); setEvalPage(1); setRapUnitPage(1); setRapItemPage(1); setReentryPage(1);
                                                                            setHcdpPageSize(Number(e.target.value));
                                                                        }}
                                                                    >
                                                                        {[10, 20, 50, 100].map((sz) => (
                                                                            <option key={sz} value={sz}>{sz}</option>
                                                                        ))}
                                                                    </select>
                                                                </div>
                                                            </div>
                                                            <div className="btn-group btn-group-sm">
                                                                <button type="button" className="btn btn-outline-secondary" disabled={safeUnitPage <= 1} onClick={() => setRapUnitPage((p) => Math.max(1, p - 1))}>Sebelumnya</button>
                                                                <button type="button" className="btn btn-outline-secondary" disabled={safeUnitPage >= totalUnitPages} onClick={() => setRapUnitPage((p) => p + 1)}>Berikutnya</button>
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="col-lg-7">
                                                <div className="card border-0 shadow-sm h-100">
                                                    <div className="card-header bg-white">
                                                        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                                                            <span className="fw-semibold">Daftar Butir Rencana Aksi Pembelajaran ({filteredRapItems.length})</span>
                                                        </div>
                                                        <div className="d-flex flex-wrap gap-2">
                                                            <select
                                                                className="form-select form-select-sm"
                                                                style={{ width: 'auto', minWidth: '145px' }}
                                                                value={rapItemMethodFilter}
                                                                onChange={(e) => { setRapItemMethodFilter(e.target.value); setRapItemPage(1); }}
                                                            >
                                                                <option value="">Semua Metode</option>
                                                                <option value="FORMAL">Formal</option>
                                                                <option value="SOCIAL">Social</option>
                                                                <option value="EXPERIENTIAL">Experiential</option>
                                                            </select>
                                                            <select
                                                                className="form-select form-select-sm"
                                                                style={{ width: 'auto', minWidth: '155px' }}
                                                                value={rapItemPriorityFilter}
                                                                onChange={(e) => { setRapItemPriorityFilter(e.target.value); setRapItemPage(1); }}
                                                            >
                                                                <option value="">Semua Prioritas</option>
                                                                <option value="TINGGI">Tinggi</option>
                                                                <option value="SEDANG">Sedang</option>
                                                                <option value="RENDAH">Rendah</option>
                                                            </select>
                                                            <select
                                                                className="form-select form-select-sm"
                                                                style={{ width: 'auto', minWidth: '150px' }}
                                                                value={rapItemStatusFilter}
                                                                onChange={(e) => { setRapItemStatusFilter(e.target.value); setRapItemPage(1); }}
                                                            >
                                                                <option value="">Semua Status</option>
                                                                <option value="VERIFIED">Terverifikasi</option>
                                                                <option value="PENDING">Menunggu</option>
                                                            </select>
                                                            <input
                                                                type="text"
                                                                className="form-control form-control-sm"
                                                                style={{ flex: '1 1 220px', minWidth: '220px' }}
                                                                placeholder="Cari pegawai atau kompetensi..."
                                                                value={rapItemSearch}
                                                                onChange={(e) => { setRapItemSearch(e.target.value); setRapItemPage(1); }}
                                                            />
                                                        </div>
                                                    </div>
                                                    <div className="table-responsive">
                                                        <table className="table table-sm table-hover align-middle mb-0 small">
                                                            <thead className="table-light">
                                                                <tr>
                                                                    <th className="text-center" style={{ width: '44px' }}>No.</th>
                                                                    <th>Pegawai &amp; Unit</th>
                                                                    <th>Kompetensi, Jalur &amp; Sumber</th>
                                                                    <th>Jadwal &amp; JP</th>
                                                                    <th>Prioritas &amp; Status</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody>
                                                                {pagedRapItems.length === 0 ? (
                                                                    <tr><td colSpan="5" className="text-center py-4 text-muted">Belum ada butir RAP yang sesuai filter.</td></tr>
                                                                ) : pagedRapItems.map((it, idx) => (
                                                                    <tr key={it.id}>
                                                                        <td className="text-muted text-center">{(safeRapItemPage - 1) * hcdpPageSize + idx + 1}</td>
                                                                        <td>
                                                                            <div className="fw-semibold">{it.employee_name}</div>
                                                                            <div className="text-muted" style={{ fontSize: '0.72rem' }}>{it.unit_name}</div>
                                                                        </td>
                                                                        <td>
                                                                            <div className="fw-semibold">{it.competency_title}</div>
                                                                            <div className="text-muted" style={{ fontSize: '0.72rem' }}>{it.method} • {it.pathway_display}</div>
                                                                            {it.learning_source && (
                                                                                <div className="text-muted" style={{ fontSize: '0.71rem' }}>
                                                                                    <i className="fas fa-book-reader me-1"></i>{it.learning_source}
                                                                                </div>
                                                                            )}
                                                                        </td>
                                                                        <td>
                                                                            <div>{it.planned_timeframe}</div>
                                                                            <div className="text-muted">{it.realized_jp}/{it.target_jp} JP</div>
                                                                        </td>
                                                                        <td>
                                                                            <div className="d-flex flex-column gap-1 align-items-start">
                                                                                {it.priority && (
                                                                                    <span className={`badge ${it.priority === 'TINGGI' ? 'bg-danger-subtle text-danger' : it.priority === 'SEDANG' ? 'bg-info-subtle text-info' : 'bg-secondary-subtle text-secondary'}`}>
                                                                                        {it.priority}
                                                                                    </span>
                                                                                )}
                                                                                <span className={`badge ${it.is_verified ? 'bg-success-subtle text-success' : 'bg-warning-subtle text-dark'}`}>
                                                                                    {it.is_verified ? 'Terverifikasi KK/CLO' : 'Menunggu Verifikasi'}
                                                                                </span>
                                                                            </div>
                                                                        </td>
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                        </table>
                                                    </div>
                                                    {filteredRapItems.length > 0 && (
                                                        <div className="card-footer bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                                            <div className="d-flex flex-wrap align-items-center gap-2">
                                                                <span className="text-muted">Menampilkan halaman {safeRapItemPage} dari {totalRapItemPages} ({filteredRapItems.length} butir)</span>
                                                                <div className="d-flex align-items-center gap-1">
                                                                    <span className="text-muted">Baris:</span>
                                                                    <select
                                                                        className="form-select form-select-sm"
                                                                        style={{ width: 'auto' }}
                                                                        value={hcdpPageSize}
                                                                        onChange={(e) => {
                                                                            setMandatePage(1); setNeedPage(1); setProgramPage(1); setEvalPage(1); setRapUnitPage(1); setRapItemPage(1); setReentryPage(1);
                                                                            setHcdpPageSize(Number(e.target.value));
                                                                        }}
                                                                    >
                                                                        {[10, 20, 50, 100].map((sz) => (
                                                                            <option key={sz} value={sz}>{sz}</option>
                                                                        ))}
                                                                    </select>
                                                                </div>
                                                            </div>
                                                            <div className="btn-group btn-group-sm">
                                                                <button type="button" className="btn btn-outline-secondary" disabled={safeRapItemPage <= 1} onClick={() => setRapItemPage((p) => Math.max(1, p - 1))}>Sebelumnya</button>
                                                                <button type="button" className="btn btn-outline-secondary" disabled={safeRapItemPage >= totalRapItemPages} onClick={() => setRapItemPage((p) => p + 1)}>Berikutnya</button>
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </>
                                )}
                            </div>
                        );
                    })()}

                    {/* STEP 6: RE-ENTRY & DISEMINASI ALUMNI S2/S3 (PASAL 7 PERSESJEN) */}
                    {activeStep === 'reentry' && (() => {
                        const plannedCount = reentryPlans.filter((r) => r.dissemination_status === 'PLANNED').length;
                        const inProgressCount = reentryPlans.filter((r) => r.dissemination_status === 'IN_PROGRESS').length;
                        const completedCount = reentryPlans.filter((r) => r.dissemination_status === 'COMPLETED').length;

                        const qRe = reentrySearch.trim().toLowerCase();
                        const filteredReentry = reentryPlans.filter((rp) => {
                            if (reentryStatusFilter && rp.dissemination_status !== reentryStatusFilter) return false;
                            if (reentryProgramFilter && rp.program_type !== reentryProgramFilter) return false;
                            if (!qRe) return true;
                            return (
                                (rp.user_name || '').toLowerCase().includes(qRe) ||
                                (rp.institution_and_major || '').toLowerCase().includes(qRe) ||
                                (rp.target_placement_unit_name || '').toLowerCase().includes(qRe) ||
                                (rp.dissemination_topic || '').toLowerCase().includes(qRe)
                            );
                        });
                        const totalReentryPages = Math.max(1, Math.ceil(filteredReentry.length / hcdpPageSize));
                        const safeReentryPage = Math.min(reentryPage, totalReentryPages);
                        const pagedReentry = filteredReentry.slice((safeReentryPage - 1) * hcdpPageSize, safeReentryPage * hcdpPageSize);

                        const selectedAlumni = internalUsers.find((u) => String(u.id) === String(reentryForm.user));
                        const matchedOriginUnit = selectedAlumni?.unor_nama
                            ? orgUnits.find((ou) => ou.name === selectedAlumni.unor_nama)
                            : null;

                        const PROGRAM_TYPE_HINTS = {
                            TUGAS_BELAJAR_S2: 'Pendidikan formal jenjang Magister (S2) di dalam/luar negeri.',
                            TUGAS_BELAJAR_S3: 'Pendidikan formal jenjang Doktor (S3) berbasis riset mendalam.',
                            PELATIHAN_STRATEGIS: 'Diklat kepemimpinan (PKN), eksekutif, atau sertifikasi profesi strategis.',
                        };
                        const DISSEMINATION_HINTS = {
                            NARASUMBER_INTERNAL: 'Luaran: Slide paparan, daftar hadir, & dokumentasi forum seminar/Rabuan internal.',
                            COACHING_MENTORING: 'Luaran: Log pendampingan berkala kepada pegawai/mentee di unit kerja.',
                            FORUM_KOMUNITAS: 'Luaran: Utas diskusi aktif & unggahan bahan kajian pada Forum Komunitas LMS.',
                            POLICY_BRIEF: 'Luaran: Dokumen risalah kebijakan ringkas (2–4 hlm) berbasis hasil riset studi.',
                        };

                        return (
                            <div>
                                <div className="alert alert-light border py-2 px-3 mb-3 small">
                                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                        <span className="fw-bold text-dark">
                                            <i className="fas fa-user-graduate text-primary me-1"></i>
                                            Panduan Re-entry &amp; Diseminasi Alumni Tugas Belajar S2/S3 — Pasal 7 Persesjen
                                        </span>
                                        <div className="d-flex flex-wrap gap-1">
                                            <button
                                                type="button"
                                                className="btn btn-outline-info btn-sm py-0 px-2 text-dark"
                                                style={{ fontSize: '0.72rem' }}
                                                onClick={() => setShowReentryGlossary((prev) => !prev)}
                                            >
                                                <i className="fas fa-book-open me-1"></i>
                                                {showReentryGlossary ? 'Sembunyikan Kamus Istilah' : 'Kamus Singkatan & Istilah (8)'}
                                            </button>
                                            <button
                                                type="button"
                                                className="btn btn-outline-primary btn-sm py-0 px-2"
                                                style={{ fontSize: '0.72rem' }}
                                                onClick={() => setShowReentryGuide((prev) => !prev)}
                                            >
                                                {showReentryGuide ? 'Sembunyikan Panduan' : 'Lihat Panduan Re-entry'}
                                            </button>
                                        </div>
                                    </div>
                                    {showReentryGlossary && (
                                        <div className="mt-2 pt-2 border-top">
                                            <div className="fw-semibold text-primary mb-1" style={{ fontSize: '0.73rem' }}>
                                                Kamus Istilah Re-entry &amp; Diseminasi Alumni (Kepanjangan, Arti, &amp; Penjelasan):
                                            </div>
                                            <div className="row g-1" style={{ fontSize: '0.72rem' }}>
                                                {REENTRY_GLOSSARY.map((item) => (
                                                    <div key={item.term} className="col-md-6 col-xl-3">
                                                        <div className="p-2 rounded bg-white border h-100">
                                                            <div><span className="fw-bold text-primary">{item.term}</span> <span className="text-dark fw-semibold">({item.full})</span></div>
                                                            <div className="text-success fw-semibold" style={{ fontSize: '0.7rem' }}>{item.idLabel}</div>
                                                            <div className="text-muted mt-1">{item.desc}</div>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                    {showReentryGuide && (
                                        <div className="mt-2 pt-2 border-top">
                                            <div className="row g-2" style={{ fontSize: '0.74rem' }}>
                                                <div className="col-md-4">
                                                    <div className="p-2 rounded bg-white border h-100">
                                                        <div className="fw-bold text-primary mb-1">1. Penempatan Kembali (Re-entry)</div>
                                                        <div className="text-muted">Memastikan alumni Tugas Belajar S2/S3 maupun Pelatihan Strategis ditempatkan pada unit &amp; jabatan yang sesuai dengan bidang keilmuannya.</div>
                                                    </div>
                                                </div>
                                                <div className="col-md-4">
                                                    <div className="p-2 rounded bg-white border h-100">
                                                        <div className="fw-bold text-success mb-1">2. Kewajiban Diseminasi</div>
                                                        <div className="text-muted">Setiap alumni wajib menyebarluaskan ilmunya melalui <strong>Narasumber Internal</strong>, <strong>Coaching/Mentoring</strong>, <strong>Forum Komunitas LMS</strong>, atau <strong>Policy Brief</strong>.</div>
                                                    </div>
                                                </div>
                                                <div className="col-md-4">
                                                    <div className="p-2 rounded bg-white border h-100">
                                                        <div className="fw-bold text-info mb-1">3. Pemantauan &amp; Bukti Realisasi</div>
                                                        <div className="text-muted">Admin memantau progres status (<em>Direncanakan → Sedang Berjalan → Selesai</em>) serta mencatat bukti/tindak lanjut pada tabel di sebelah kanan.</div>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <div className="row g-2 mb-3">
                                    <div className="col-6 col-md-3">
                                        <div className="card border-0 shadow-sm h-100">
                                            <div className="card-body py-2 px-3">
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Total Alumni Terdata</div>
                                                <div className="fw-bold fs-5 text-primary">{reentryPlans.length} <span className="fs-6 fw-normal text-muted">Pegawai</span></div>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="col-6 col-md-3">
                                        <div className="card border-0 shadow-sm h-100">
                                            <div className="card-body py-2 px-3">
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Direncanakan</div>
                                                <div className="fw-bold fs-5 text-secondary">{plannedCount} <span className="fs-6 fw-normal text-muted">Alumni</span></div>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="col-6 col-md-3">
                                        <div className="card border-0 shadow-sm h-100">
                                            <div className="card-body py-2 px-3">
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Sedang Berjalan</div>
                                                <div className="fw-bold fs-5 text-warning">{inProgressCount} <span className="fs-6 fw-normal text-muted">Alumni</span></div>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="col-6 col-md-3">
                                        <div className="card border-0 shadow-sm h-100">
                                            <div className="card-body py-2 px-3">
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>Selesai Diseminasi</div>
                                                <div className="fw-bold fs-5 text-success">{completedCount} <span className="fs-6 fw-normal text-muted">Alumni</span></div>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                <div className="row g-4">
                                    <div className="col-lg-4">
                                        <div className="card border-0 shadow-sm">
                                            <div className="card-header bg-white d-flex justify-content-between align-items-center">
                                                <span className="fw-semibold">{editingReentryId ? 'Edit Re-entry Alumni' : 'Catat Re-entry & Diseminasi Alumni'}</span>
                                                {editingReentryId && (
                                                    <button type="button" className="btn btn-outline-secondary btn-sm py-0 px-2" onClick={handleCancelEditReentry}>
                                                        Batal Edit
                                                    </button>
                                                )}
                                            </div>
                                            <div className="card-body small">
                                                <div className="mb-3 p-2 rounded bg-light border">
                                                    <div className="text-muted fw-semibold mb-1" style={{ fontSize: '0.72rem' }}>
                                                        <i className="fas fa-magic text-primary me-1"></i>
                                                        Contoh Siap Pakai (klik untuk mengisi draf contoh):
                                                    </div>
                                                    <div className="d-flex flex-wrap gap-1">
                                                        {REENTRY_TEMPLATES.map((tpl) => (
                                                            <button
                                                                key={tpl.id}
                                                                type="button"
                                                                className="btn btn-outline-primary btn-sm py-0 px-2"
                                                                style={{ fontSize: '0.72rem' }}
                                                                onClick={() => setReentryForm((prev) => ({
                                                                    ...prev,
                                                                    program_type: tpl.program_type,
                                                                    institution_and_major: tpl.institution_and_major,
                                                                    target_role_or_position: tpl.target_role_or_position,
                                                                    dissemination_type: tpl.dissemination_type,
                                                                    dissemination_topic: tpl.dissemination_topic,
                                                                    evidence_notes: tpl.evidence_notes,
                                                                }))}
                                                            >
                                                                {tpl.label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>

                                                <form onSubmit={handleCreateReentry}>
                                                    <div className="p-2 rounded border bg-light bg-opacity-50 mb-2">
                                                        <div className="fw-bold text-primary mb-2" style={{ fontSize: '0.75rem' }}>
                                                            <i className="fas fa-user-graduate me-1"></i>
                                                            A. Identitas Alumni &amp; Riwayat Studi
                                                        </div>
                                                        <div className="mb-2">
                                                            <label className="form-label fw-semibold mb-1">1. Pegawai Alumni</label>
                                                            <SearchableSelect
                                                                options={userOptions}
                                                                value={reentryForm.user}
                                                                onChange={(val) => setReentryForm({ ...reentryForm, user: val })}
                                                                placeholder="-- Pilih Pegawai Alumni --"
                                                                searchPlaceholder="Cari nama atau NIP pegawai..."
                                                            />
                                                            {selectedAlumni && (
                                                                <div className="mt-1 p-2 rounded bg-white border" style={{ fontSize: '0.71rem' }}>
                                                                    <div className="d-flex justify-content-between align-items-start gap-1">
                                                                        <div>
                                                                            <div><strong>NIP:</strong> {selectedAlumni.nip || '-'} {selectedAlumni.golongan ? `(${selectedAlumni.golongan})` : ''}</div>
                                                                            <div><strong>Jabatan Saat Ini:</strong> {selectedAlumni.jabatan || '-'}</div>
                                                                            <div><strong>Unit Asal:</strong> {selectedAlumni.unor_nama || '-'}</div>
                                                                        </div>
                                                                        {matchedOriginUnit && (
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-outline-primary btn-sm py-0 px-2 flex-shrink-0"
                                                                                style={{ fontSize: '0.68rem' }}
                                                                                onClick={() => setReentryForm((prev) => ({ ...prev, target_placement_unit: String(matchedOriginUnit.id) }))}
                                                                            >
                                                                                Gunakan Unit Asal
                                                                            </button>
                                                                        )}
                                                                    </div>
                                                                </div>
                                                            )}
                                                        </div>
                                                        <div className="row g-2 mb-1">
                                                            <div className="col-7">
                                                                <label className="form-label fw-semibold mb-1">2. Jenis Program</label>
                                                                <select className="form-select form-select-sm" value={reentryForm.program_type} onChange={(e) => setReentryForm({ ...reentryForm, program_type: e.target.value })}>
                                                                    <option value="TUGAS_BELAJAR_S2">Tugas Belajar S2</option>
                                                                    <option value="TUGAS_BELAJAR_S3">Tugas Belajar S3</option>
                                                                    <option value="PELATIHAN_STRATEGIS">Pelatihan Strategis</option>
                                                                </select>
                                                            </div>
                                                            <div className="col-5">
                                                                <label className="form-label fw-semibold mb-1">3. Tahun Lulus</label>
                                                                <input type="number" className="form-control form-control-sm" value={reentryForm.completion_year} onChange={(e) => setReentryForm({ ...reentryForm, completion_year: e.target.value })} required />
                                                            </div>
                                                        </div>
                                                        <div className="text-muted mb-2" style={{ fontSize: '0.7rem' }}>
                                                            {PROGRAM_TYPE_HINTS[reentryForm.program_type]}
                                                        </div>
                                                        <div>
                                                            <label className="form-label fw-semibold mb-1">4. Perguruan Tinggi &amp; Program Studi</label>
                                                            <input type="text" className="form-control form-control-sm" placeholder="Misal: Universitas Indonesia — Magister Kebijakan Publik" value={reentryForm.institution_and_major} onChange={(e) => setReentryForm({ ...reentryForm, institution_and_major: e.target.value })} required />
                                                        </div>
                                                    </div>

                                                    <div className="p-2 rounded border bg-light bg-opacity-50 mb-2">
                                                        <div className="fw-bold text-success mb-2" style={{ fontSize: '0.75rem' }}>
                                                            <i className="fas fa-building me-1"></i>
                                                            B. Penempatan Kembali (Re-entry)
                                                        </div>
                                                        <div className="mb-2">
                                                            <label className="form-label fw-semibold mb-1">5. Rencana Unit Penempatan Kembali</label>
                                                            <SearchableSelect
                                                                options={orgUnitOptions}
                                                                value={reentryForm.target_placement_unit}
                                                                onChange={(val) => setReentryForm({ ...reentryForm, target_placement_unit: val })}
                                                                placeholder="-- Pilih Unit Penempatan --"
                                                                searchPlaceholder="Cari unit kerja..."
                                                            />
                                                        </div>
                                                        <div>
                                                            <label className="form-label fw-semibold mb-1">6. Jabatan / Peran Target (Opsional)</label>
                                                            <input
                                                                type="text"
                                                                list="reentry-job-titles"
                                                                className="form-control form-control-sm"
                                                                placeholder="Pilih saran jabatan SKJ atau ketik peran target..."
                                                                value={reentryForm.target_role_or_position}
                                                                onChange={(e) => setReentryForm({ ...reentryForm, target_role_or_position: e.target.value })}
                                                            />
                                                            <datalist id="reentry-job-titles">
                                                                {jobTitles.map((jt) => (
                                                                    <option key={jt} value={jt} />
                                                                ))}
                                                            </datalist>
                                                            <div className="text-muted mt-1" style={{ fontSize: '0.69rem' }}>
                                                                Proyeksi jabatan fungsional/struktural atau peran keahlian internal pasca-studi.
                                                            </div>
                                                        </div>
                                                    </div>

                                                    <div className="p-2 rounded border bg-light bg-opacity-50 mb-3">
                                                        <div className="fw-bold text-info mb-2" style={{ fontSize: '0.75rem' }}>
                                                            <i className="fas fa-chalkboard-teacher me-1"></i>
                                                            C. Kewajiban Diseminasi &amp; Bukti Realisasi
                                                        </div>
                                                        <div className="mb-2">
                                                            <label className="form-label fw-semibold mb-1">7. Bentuk Kewajiban Diseminasi</label>
                                                            <select className="form-select form-select-sm" value={reentryForm.dissemination_type} onChange={(e) => setReentryForm({ ...reentryForm, dissemination_type: e.target.value })}>
                                                                <option value="NARASUMBER_INTERNAL">Narasumber Internal</option>
                                                                <option value="COACHING_MENTORING">Coaching / Mentoring</option>
                                                                <option value="FORUM_KOMUNITAS">Forum Komunitas Belajar LMS</option>
                                                                <option value="POLICY_BRIEF">Policy Brief / Kajian Strategis</option>
                                                            </select>
                                                            <div className="mt-1 px-2 py-1 rounded bg-white border text-muted" style={{ fontSize: '0.7rem' }}>
                                                                <i className="fas fa-info-circle text-info me-1"></i>
                                                                {DISSEMINATION_HINTS[reentryForm.dissemination_type]}
                                                            </div>
                                                        </div>
                                                        <div className="mb-2">
                                                            <label className="form-label fw-semibold mb-1">8. Topik Diseminasi Pengetahuan</label>
                                                            <AutoResizeTextarea minRows={2} placeholder="Misal: Penerapan Evidence-Based RIA pada Naskah Akademik RUU..." value={reentryForm.dissemination_topic} onChange={(e) => setReentryForm({ ...reentryForm, dissemination_topic: e.target.value })} required />
                                                        </div>
                                                        <div className="mb-2">
                                                            <label className="form-label fw-semibold mb-1">9. Target Tanggal Diseminasi</label>
                                                            <input type="date" className="form-control form-control-sm" value={reentryForm.dissemination_target_date} onChange={(e) => setReentryForm({ ...reentryForm, dissemination_target_date: e.target.value })} />
                                                        </div>
                                                        <div>
                                                            <label className="form-label fw-semibold mb-1">10. Catatan Bukti / Tindak Lanjut (Opsional)</label>
                                                            <AutoResizeTextarea minRows={2} placeholder="Misal: Tautan policy brief, jumlah peserta sharing session, atau nomor surat tugas..." value={reentryForm.evidence_notes} onChange={(e) => setReentryForm({ ...reentryForm, evidence_notes: e.target.value })} />
                                                        </div>
                                                    </div>
                                                    <div className="d-flex gap-2">
                                                        <button type="submit" className="btn btn-primary btn-sm flex-grow-1" disabled={submitting}>
                                                            {editingReentryId ? 'Simpan Perubahan Re-entry' : 'Simpan Tracker Re-entry'}
                                                        </button>
                                                        {editingReentryId && (
                                                            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={handleCancelEditReentry}>
                                                                Batal
                                                            </button>
                                                        )}
                                                    </div>
                                                </form>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="col-lg-8">
                                        <div className="card border-0 shadow-sm">
                                            <div className="card-header bg-white">
                                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                                                    <span className="fw-semibold">Daftar Alumni Tugas Belajar &amp; Kewajiban Diseminasi ({filteredReentry.length})</span>
                                                </div>
                                                <div className="d-flex flex-wrap gap-2">
                                                    <select
                                                        className="form-select form-select-sm"
                                                        style={{ width: 'auto', minWidth: '165px' }}
                                                        value={reentryProgramFilter}
                                                        onChange={(e) => { setReentryProgramFilter(e.target.value); setReentryPage(1); }}
                                                    >
                                                        <option value="">Semua Program</option>
                                                        <option value="TUGAS_BELAJAR_S2">Tugas Belajar S2</option>
                                                        <option value="TUGAS_BELAJAR_S3">Tugas Belajar S3</option>
                                                        <option value="PELATIHAN_STRATEGIS">Pelatihan Strategis</option>
                                                    </select>
                                                    <select
                                                        className="form-select form-select-sm"
                                                        style={{ width: 'auto', minWidth: '150px' }}
                                                        value={reentryStatusFilter}
                                                        onChange={(e) => { setReentryStatusFilter(e.target.value); setReentryPage(1); }}
                                                    >
                                                        <option value="">Semua Status</option>
                                                        <option value="PLANNED">Direncanakan</option>
                                                        <option value="IN_PROGRESS">Sedang Berjalan</option>
                                                        <option value="COMPLETED">Selesai</option>
                                                    </select>
                                                    <input
                                                        type="text"
                                                        className="form-control form-control-sm"
                                                        style={{ flex: '1 1 210px', minWidth: '210px' }}
                                                        placeholder="Cari nama, kampus, atau topik..."
                                                        value={reentrySearch}
                                                        onChange={(e) => { setReentrySearch(e.target.value); setReentryPage(1); }}
                                                    />
                                                </div>
                                            </div>
                                            <div className="table-responsive">
                                                <table className="table table-hover align-middle mb-0 small">
                                                    <thead className="table-light">
                                                        <tr>
                                                            <th className="text-center" style={{ width: '46px' }}>No.</th>
                                                            <th>Alumni &amp; Studi</th>
                                                            <th>Penempatan Kembali</th>
                                                            <th>Kewajiban Diseminasi</th>
                                                            <th>Status</th>
                                                            <th className="text-center" style={{ width: '100px' }}>Aksi</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {pagedReentry.length === 0 ? (
                                                            <tr>
                                                                <td colSpan="6" className="text-center py-4">
                                                                    <div className="text-muted fw-semibold mb-1">Belum ada data re-entry alumni pada filter ini.</div>
                                                                    <div className="text-muted" style={{ fontSize: '0.75rem' }}>
                                                                        1. Pilih <strong>Pegawai Alumni</strong> atau klik <strong>Contoh Siap Pakai</strong> di form sebelah kiri → 2. Isi penempatan &amp; kewajiban diseminasi lalu klik <strong>Simpan Tracker Re-entry</strong> → 3. Pantau progresnya di sini.
                                                                    </div>
                                                                </td>
                                                            </tr>
                                                        ) : pagedReentry.map((rp, idx) => {
                                                            const isOverdue = rp.dissemination_target_date && rp.dissemination_status !== 'COMPLETED' && new Date(rp.dissemination_target_date) < new Date(new Date().toDateString());
                                                            return (
                                                                <tr key={rp.id}>
                                                                    <td className="text-muted text-center">{(safeReentryPage - 1) * hcdpPageSize + idx + 1}</td>
                                                                    <td>
                                                                        <div className="fw-semibold">{rp.user_name}</div>
                                                                        <div className="text-muted">{rp.program_type_display} ({rp.completion_year})</div>
                                                                        <div className="text-muted" style={{ fontSize: '0.72rem' }}>{rp.institution_and_major}</div>
                                                                    </td>
                                                                    <td>
                                                                        <div>{rp.target_placement_unit_name || '-'}</div>
                                                                        {rp.target_role_or_position && <div className="text-muted" style={{ fontSize: '0.72rem' }}>{rp.target_role_or_position}</div>}
                                                                    </td>
                                                                    <td>
                                                                        <div className="fw-semibold">{rp.dissemination_topic}</div>
                                                                        <div className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                                            {rp.dissemination_type_display}
                                                                            {rp.dissemination_target_date ? ` • Target: ${rp.dissemination_target_date}` : ''}
                                                                        </div>
                                                                        {isOverdue && (
                                                                            <span className="badge bg-danger-subtle text-danger mt-1" style={{ fontSize: '0.68rem' }}>Melewati Target</span>
                                                                        )}
                                                                        {rp.evidence_notes && <div className="text-muted mt-1" style={{ fontSize: '0.71rem' }}>{rp.evidence_notes}</div>}
                                                                    </td>
                                                                    <td>
                                                                        <select
                                                                            className="form-select form-select-sm"
                                                                            value={rp.dissemination_status}
                                                                            onChange={(e) => handleUpdateReentryStatus(rp.id, e.target.value)}
                                                                        >
                                                                            <option value="PLANNED">Direncanakan</option>
                                                                            <option value="IN_PROGRESS">Sedang Berjalan</option>
                                                                            <option value="COMPLETED">Selesai</option>
                                                                        </select>
                                                                    </td>
                                                                    <td className="text-end">
                                                                        <div className="btn-group btn-group-sm">
                                                                            <button type="button" className="btn btn-outline-primary" title="Edit Re-entry" onClick={() => handleStartEditReentry(rp)}>
                                                                                <i className="fas fa-edit"></i>
                                                                            </button>
                                                                            <button type="button" className="btn btn-outline-danger" title="Hapus Re-entry" onClick={() => handleDeleteReentry(rp)}>
                                                                                <i className="fas fa-trash"></i>
                                                                            </button>
                                                                        </div>
                                                                    </td>
                                                                </tr>
                                                            );
                                                        })}
                                                    </tbody>
                                                </table>
                                            </div>
                                            {filteredReentry.length > 0 && (
                                                <div className="card-footer bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                                    <div className="d-flex flex-wrap align-items-center gap-2">
                                                        <span className="text-muted">Menampilkan halaman {safeReentryPage} dari {totalReentryPages} ({filteredReentry.length} alumni)</span>
                                                        <div className="d-flex align-items-center gap-1">
                                                            <span className="text-muted">Baris:</span>
                                                            <select
                                                                className="form-select form-select-sm"
                                                                style={{ width: 'auto' }}
                                                                value={hcdpPageSize}
                                                                onChange={(e) => {
                                                                    setMandatePage(1); setNeedPage(1); setProgramPage(1); setEvalPage(1); setRapUnitPage(1); setRapItemPage(1); setReentryPage(1);
                                                                    setHcdpPageSize(Number(e.target.value));
                                                                }}
                                                            >
                                                                {[10, 20, 50, 100].map((sz) => (
                                                                    <option key={sz} value={sz}>{sz}</option>
                                                                ))}
                                                            </select>
                                                        </div>
                                                    </div>
                                                    <div className="btn-group btn-group-sm">
                                                        <button type="button" className="btn btn-outline-secondary" disabled={safeReentryPage <= 1} onClick={() => setReentryPage((p) => Math.max(1, p - 1))}>Sebelumnya</button>
                                                        <button type="button" className="btn btn-outline-secondary" disabled={safeReentryPage >= totalReentryPages} onClick={() => setReentryPage((p) => p + 1)}>Berikutnya</button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        );
                    })()}
                </>
            )}
        </div>
    );
}

function HCDPAdmin() {
    return (
        <div className="admin-page-wrapper">
            <AdminHeader />
            <main className="admin-dashboard-container">
                <div className="container-fluid px-3 px-xl-4 footer-container">
                    <HCDPWorkspacePanel />
                </div>
            </main>
            <Footer />
        </div>
    );
}

export default React.memo(HCDPAdmin);
