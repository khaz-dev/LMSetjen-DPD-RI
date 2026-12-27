import React, { useState, useEffect, useCallback, useMemo } from 'react';
import AdminHeader from '../partials/AdminHeader';
import Footer from '../partials/Footer';
import api from '../../utils/useAxios';
import Toast from '../plugin/Toast';
import { confirmAction } from '../../utils/confirmDialog';
import SearchableSelect from '../../components/Common/SearchableSelect';
import { RUMPUN_JABATAN_EXAMPLES } from '../../data/idpRumpunExamples';

const ROLE_OPTIONS = [
    {
        value: 'DEWAN_PENGARAH',
        label: 'Dewan Pengarah Pembelajaran',
        scopeHint: 'Lingkup Instansi',
        minCount: 1,
        maxCountLabel: '3–5 orang (disarankan)',
        recommendedOfficials: 'Sekretaris Jenderal, para Deputi (Administrasi & Persidangan), Inspektur, atau Kepala Biro terkait kebijakan strategis.',
        desc: 'Menetapkan arah kebijakan strategis pengembangan kompetensi ASN Setjen DPD RI, menyetujui dokumen HCDP, serta memantau dashboard analitik eksekutif.',
    },
    {
        value: 'PPK',
        label: 'Pejabat Pembina Kepegawaian (PPK)',
        scopeHint: 'Lingkup Instansi',
        minCount: 1,
        maxCountLabel: '1 orang (jabatan tunggal)',
        recommendedOfficials: 'Sekretaris Jenderal DPD RI (selaku PPK instansi sesuai UU ASN) atau pejabat penerima delegasi wewenang PPK.',
        desc: 'Berwenang mengesahkan kebijakan & perencanaan HCDP tingkat instansi serta memantau laporan kepatuhan 20 JP ASN.',
    },
    {
        value: 'CLO',
        label: 'Koordinator Pembelajaran (CLO)',
        scopeHint: 'Lingkup Instansi / PKSDM',
        minCount: 1,
        maxCountLabel: '1–2 orang',
        recommendedOfficials: 'Kepala Biro Organisasi, Keanggotaan, dan Kepegawaian (OKK) dan/atau Pejabat Pengelola PKSDM (Pengembangan Kapasitas SDM).',
        desc: 'Mengelola operasional HCDP & Formulir 2, memverifikasi akhir IDP pegawai (setelah Kelompok Keahlian), dan mengesahkan realisasi JP/RPL untuk Cascading SKP.',
    },
    {
        value: 'KELOMPOK_KEAHLIAN',
        label: 'Kelompok Keahlian (Group Skills)',
        scopeHint: 'Unit / Rumpun Kepakaran',
        minCount: 1,
        maxCountLabel: '3–10+ orang (sesuai rumpun)',
        recommendedOfficials: 'Pejabat Fungsional Ahli Madya/Muda per rumpun (Perancang PUU, Analis Kebijakan, Analis SDM Aparatur, Pranata Komputer/TI, Analis APBN, Pranata Humas) & pembina teknis unit.',
        desc: 'Menelaah kesesuaian substansi teknis usulan belajar pada IDP pegawai, memvalidasi Level Pelaksanaan & Prioritas, serta memeriksa bukti pembelajaran eksternal/RPL.',
    },
];

const COMPETENCY_CATEGORIES = [
    { value: 'TEKNIS', label: 'Kompetensi Teknis' },
    { value: 'MANAJERIAL', label: 'Kompetensi Manajerial' },
    { value: 'SOSIO_KULTURAL', label: 'Kompetensi Sosial Kultural' },
    { value: 'CORE', label: 'Core Competency Instansi' },
    { value: 'GENERIC', label: 'Generic Competency' },
];

const IKU_LEVELS = [
    { value: 'STRATEGIS', label: 'Sasaran Strategis Instansi (Renstra)' },
    { value: 'PROGRAM', label: 'Sasaran Program' },
    { value: 'KEGIATAN', label: 'Sasaran Kegiatan / IKU Unit Kerja' },
];

const EMPTY_ROLE_FORM = {
    user: '',
    role_type: 'KELOMPOK_KEAHLIAN',
    organization_unit: '',
    expertise_field: '',
    is_chief: false,
    sk_number: '',
    notes: '',
};

const EMPTY_COMP_FORM = {
    code: '',
    name: '',
    category: 'TEKNIS',
    target_position_name: '',
    organization_unit: '',
    min_level: 2,
    max_level: 5,
    is_critical_col: false,
    description: '',
    indicators: '',
};

const LEVEL_SCALE_OPTIONS = [
    { value: 1, label: 'Level 1 — Paham / Dasar' },
    { value: 2, label: 'Level 2 — Mampu / Terampil' },
    { value: 3, label: 'Level 3 — Mahir / Mandiri' },
    { value: 4, label: 'Level 4 — Ahli / Pembimbing' },
    { value: 5, label: 'Level 5 — Pakar / Strategis' },
];

const COMP_TEMPLATES = [
    {
        id: 'teknis',
        label: 'Contoh Teknis',
        code: 'TEK-LEG-02',
        category: 'TEKNIS',
        name: 'Penyusunan Naskah Akademik & Harmonisasi RUU',
        target_position_name: 'Perancang Peraturan Perundang-undangan Ahli Muda',
        min_level: 3,
        max_level: 5,
        is_critical_col: true,
        description: 'Kemampuan merumuskan naskah akademik, menelaah implikasi hukum daerah, dan menyusun draf regulasi sesuai kaidah UU PPP.',
        indicators: 'Level 3: Mampu menyusun draf RUU lintas unit.\nLevel 4: Mampu memfasilitasi harmonisasi dengan DPD/DPR/Pemerintah.',
    },
    {
        id: 'generic',
        label: 'Contoh Generic Digital',
        code: 'GEN-DAT-01',
        category: 'GENERIC',
        name: 'Pengelolaan & Analitika Data Parlemen',
        target_position_name: 'Seluruh ASN Setjen DPD RI',
        min_level: 2,
        max_level: 4,
        is_critical_col: true,
        description: 'Kemampuan mengolah, memvisualisasikan, dan menjaga keamanan data kelembagaan untuk mendukung pengambilan keputusan berbasis bukti.',
        indicators: 'Level 2: Mampu mengolah data tabular & menjaga privasi.\nLevel 3: Mampu menyusun dasbor analitik unit kerja.',
    },
    {
        id: 'manajerial',
        label: 'Contoh Manajerial',
        code: 'MAN-KIN-01',
        category: 'MANAJERIAL',
        name: 'Pembinaan Kinerja & Dialog Pengembangan Tim',
        target_position_name: 'Pejabat Administrator & Pengawas',
        min_level: 3,
        max_level: 5,
        is_critical_col: false,
        description: 'Kemampuan melaksanakan Dialog Kinerja, coaching bawahan, dan menyelaraskan pengembangan kompetensi dengan target IKU unit.',
        indicators: 'Level 3: Rutin melakukan dialog kinerja & umpan balik.\nLevel 4: Mampu menyusun rencana suksesi & pembinaan tim.',
    },
];

const IKU_TEMPLATES = [
    {
        id: 'strategis',
        label: 'Contoh Strategis',
        code: 'SS-01',
        level: 'STRATEGIS',
        title: 'Meningkatnya Kualitas Dukungan Legislasi, Pengawasan, dan Representasi DPD RI',
        indicator_name: 'Indeks Kepuasan Pimpinan & Anggota DPD RI terhadap Layanan Keahlian',
        target_value: '90%',
    },
    {
        id: 'program',
        label: 'Contoh Program',
        code: 'SP-SDM-01',
        level: 'PROGRAM',
        title: 'Terwujudnya Tata Kelola ASN Corporate University & Manajemen Talenta Berbasis Kompetensi',
        indicator_name: 'Persentase ASN Memenuhi Standar Minimal 20 JP & Peta Talenta',
        target_value: '85%',
    },
    {
        id: 'kegiatan',
        label: 'Contoh Kegiatan Unit',
        code: 'IKK-TI-01',
        level: 'KEGIATAN',
        title: 'Tersedianya Layanan Sistem Informasi & Transformasi Digital Parlemen yang Andal',
        indicator_name: 'Persentase Ketersediaan Sistem Informasi & Penyelesaian Layanan TI Sesuai SLA',
        target_value: '95%',
    },
];

const EMPTY_JOB_FORM = {
    job_title: '',
    job_group: '',
    job_code: '',
    source_regulation: 'Persesjen DPD RI No. 5 Tahun 2023',
    summary: '',
    competency_levels: [],
    required_trainings: { manajerial: '', teknis: '', fungsional: '' },
    is_active: true,
};

const BASE_SKJ_INDICATORS = [
    { code: 'M.01', category: 'MANAJERIAL', name: 'Integritas' },
    { code: 'M.02', category: 'MANAJERIAL', name: 'Kerjasama' },
    { code: 'M.03', category: 'MANAJERIAL', name: 'Komunikasi' },
    { code: 'M.04', category: 'MANAJERIAL', name: 'Orientasi pada Hasil' },
    { code: 'M.05', category: 'MANAJERIAL', name: 'Pelayanan Publik' },
    { code: 'M.06', category: 'MANAJERIAL', name: 'Pengembangan Diri dan Orang Lain' },
    { code: 'M.07', category: 'MANAJERIAL', name: 'Mengelola Perubahan' },
    { code: 'M.08', category: 'MANAJERIAL', name: 'Pengambilan Keputusan' },
    { code: 'SK.01', category: 'SOSIO_KULTURAL', name: 'Perekat Bangsa' },
    { code: 'T.01', category: 'TEKNIS', name: 'Analisis Kebijakan, Legislasi, & Aspirasi Daerah' },
    { code: 'T.02', category: 'TEKNIS', name: 'Pengelolaan Persidangan & Risalah Legislatif' },
    { code: 'T.03', category: 'TEKNIS', name: 'Perancangan Peraturan & Layanan Hukum' },
    { code: 'T.04', category: 'TEKNIS', name: 'Pengelolaan Data, Sistem Informasi, Humas & Protokol' },
    { code: 'T.05', category: 'TEKNIS', name: 'Pengelolaan SDM, Arsip, Layanan Umum & Kesehatan' },
    { code: 'T.06', category: 'TEKNIS', name: 'Perencanaan, Anggaran, PBJ & Pengawasan Internal' },
];

function buildDefaultSkjIndicators(jobTitle = '', jobGroup = '') {
    const t = jobTitle.toLowerCase();
    let baseLvl = 2;
    if (t.includes('sekretaris jenderal') || t.includes('deputi') || t.includes('utama')) baseLvl = 5;
    else if (t.includes('kepala biro') || t.includes('kepala pusat') || t.includes('inspektur') || t.includes('madya')) baseLvl = 4;
    else if (t.includes('kepala bagian') || t.includes('kepala bidang') || t.includes('kepala kantor') || t.includes('muda') || t.includes('penyelia')) baseLvl = 3;
    else if (t.includes('kepala subbagian') || t.includes('pertama') || t.includes('mahir')) baseLvl = 2;
    else baseLvl = 1;

    let primaryT = 'T.05';
    for (const code of ['T.01', 'T.02', 'T.03', 'T.04', 'T.05', 'T.06']) {
        if ((jobGroup || '').includes(code)) {
            primaryT = code;
            break;
        }
    }
    return BASE_SKJ_INDICATORS.map((item) => ({
        ...item,
        level: item.category === 'TEKNIS'
            ? (item.code === primaryT ? Math.min(5, baseLvl + 1) : Math.max(1, baseLvl - 1))
            : baseLvl,
    }));
}

const JOB_TEMPLATES = [
    {
        id: 'fungsional',
        label: 'Contoh Fungsional',
        job_title: 'Analis Kebijakan Ahli Muda',
        job_group: RUMPUN_JABATAN_EXAMPLES[0].label,
        job_code: 'JF-AK-02',
        summary: 'Melaksanakan kajian dan analisis kebijakan strategis terkait fungsi legislasi, pengawasan, dan representasi daerah DPD RI.',
        required_trainings: {
            manajerial: 'Diklat Kepemimpinan / Manajemen Kinerja ASN',
            teknis: 'Analisis Kebijakan Publik & Legislative Drafting',
            fungsional: 'Diklat Fungsional Analis Kebijakan Ahli Muda',
        },
    },
    {
        id: 'pelaksana',
        label: 'Contoh Pelaksana',
        job_title: 'Penata Kelola Sistem dan Teknologi Informasi',
        job_group: RUMPUN_JABATAN_EXAMPLES[3].label,
        job_code: 'PL-TI-01',
        summary: 'Mengelola infrastruktur TI, pengembangan sistem informasi, keamanan data, dan layanan e-Parliament Setjen DPD RI.',
        required_trainings: {
            manajerial: 'Pelatihan Dasar / Komunikasi Efektif',
            teknis: 'Tata Kelola TI, Keamanan Siber, & Manajemen Data',
            fungsional: 'Sertifikasi Kompetensi TI / e-Government',
        },
    },
    {
        id: 'manajerial',
        label: 'Contoh Manajerial',
        job_title: 'Kepala Bagian Pengembangan Sumber Daya Manusia',
        job_group: RUMPUN_JABATAN_EXAMPLES[6].label,
        job_code: 'ADM-SDM-01',
        summary: 'Memimpin perencanaan, pelaksanaan, dan evaluasi pengembangan kompetensi serta manajemen talenta ASN Setjen DPD RI.',
        required_trainings: {
            manajerial: 'Pelatihan Kepemimpinan Administrator (PKA)',
            teknis: 'Corporate University (Corpu) & Human Capital Development Plan',
            fungsional: 'Manajemen Talenta & Assessment Center',
        },
    },
];

function CorpuGovernanceAdmin() {
    const defaultIkuYear = Math.max(2027, new Date().getFullYear());
    const [activeTab, setActiveTab] = useState('governance');

    // Lookup options
    const [lookupUsers, setLookupUsers] = useState([]);
    const [orgUnits, setOrgUnits] = useState([]);
    const [lookupJobGroups, setLookupJobGroups] = useState([]);
    const [lookupJobTitles, setLookupJobTitles] = useState([]);
    const [customTargetRoleMode, setCustomTargetRoleMode] = useState(false);

    // Tab 1: Governance Roles
    const [rolesList, setRolesList] = useState([]);
    const [loadingRoles, setLoadingRoles] = useState(false);
    const [roleForm, setRoleForm] = useState(EMPTY_ROLE_FORM);
    const [editingRoleId, setEditingRoleId] = useState(null);
    const [customRumpunMode, setCustomRumpunMode] = useState(false);
    const [roleFilterType, setRoleFilterType] = useState('');
    const [roleSearch, setRoleSearch] = useState('');
    const [showRoleGuide, setShowRoleGuide] = useState(false);

    // Tab 2: Competency Dictionary
    const [competencies, setCompetencies] = useState([]);
    const [loadingComp, setLoadingComp] = useState(false);
    const [compFilterCat, setCompFilterCat] = useState('');
    const [compColFilter, setCompColFilter] = useState('');
    const [compSearch, setCompSearch] = useState('');
    const [compPage, setCompPage] = useState(1);
    const [compPageSize, setCompPageSize] = useState(20);
    const [compTotalCount, setCompTotalCount] = useState(0);
    const [compTotalAll, setCompTotalAll] = useState(0);
    const [compCategorySummary, setCompCategorySummary] = useState([]);
    const [compColCount, setCompColCount] = useState(0);
    const [showCompGuide, setShowCompGuide] = useState(false);
    const [compForm, setCompForm] = useState(EMPTY_COMP_FORM);
    const [editingCompId, setEditingCompId] = useState(null);

    // Tab 3: Unit IKU & Renstra
    const [ikus, setIkus] = useState([]);
    const [loadingIku, setLoadingIku] = useState(false);
    const [ikuYearFilter, setIkuYearFilter] = useState(defaultIkuYear);
    const [ikuLevelFilter, setIkuLevelFilter] = useState('');
    const [ikuSearch, setIkuSearch] = useState('');
    const [ikuPage, setIkuPage] = useState(1);
    const [ikuPageSize, setIkuPageSize] = useState(20);
    const [showIkuGuide, setShowIkuGuide] = useState(false);
    const [ikuForm, setIkuForm] = useState({
        year: defaultIkuYear,
        code: '',
        level: 'KEGIATAN',
        organization_unit: '',
        title: '',
        indicator_name: '',
        target_value: '',
    });
    const [editingIkuId, setEditingIkuId] = useState(null);

    // Tab 4: Master Rumpun & Pemetaan SKJ Jabatan
    const [jobStandards, setJobStandards] = useState([]);
    const [loadingJobStandards, setLoadingJobStandards] = useState(false);
    const [jobGroupFilter, setJobGroupFilter] = useState('');
    const [jobSearch, setJobSearch] = useState('');
    const [jobPage, setJobPage] = useState(1);
    const [jobPageSize, setJobPageSize] = useState(20);
    const [jobTotalCount, setJobTotalCount] = useState(0);
    const [jobTotalAll, setJobTotalAll] = useState(0);
    const [jobGroupSummary, setJobGroupSummary] = useState([]);
    const [jobForm, setJobForm] = useState(EMPTY_JOB_FORM);
    const [editingJobId, setEditingJobId] = useState(null);
    const [customJobGroupMode, setCustomJobGroupMode] = useState(false);
    const [showJobCompetencyEditor, setShowJobCompetencyEditor] = useState(false);
    const [showJobGuide, setShowJobGuide] = useState(false);

    const [submitting, setSubmitting] = useState(false);

    const fetchLookups = useCallback(async (q = '') => {
        try {
            const res = await api.get(`corpu/lookup-options/?q=${encodeURIComponent(q)}`);
            setLookupUsers(res.data?.users || []);
            setOrgUnits(res.data?.organization_units || []);
            setLookupJobGroups(res.data?.job_groups || []);
            setLookupJobTitles(res.data?.job_titles || []);
        } catch (err) {
            console.error('Failed to load Corpu lookups:', err);
        }
    }, []);

    const fetchRoles = useCallback(async () => {
        setLoadingRoles(true);
        try {
            const res = await api.get('corpu/governance/roles/');
            setRolesList(Array.isArray(res.data) ? res.data : (res.data?.results || []));
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memuat data peran Corpu' });
        } finally {
            setLoadingRoles(false);
        }
    }, []);

    const fetchCompetencies = useCallback(async (targetPage = compPage) => {
        setLoadingComp(true);
        try {
            const params = new URLSearchParams();
            if (compFilterCat) params.append('category', compFilterCat);
            if (compColFilter) params.append('is_critical_col', compColFilter);
            if (compSearch) params.append('q', compSearch);
            params.append('page_size', String(compPageSize));
            if (targetPage > 1) params.append('page', String(targetPage));
            const res = await api.get(`corpu/master/competencies/?${params.toString()}`);
            const data = res.data;
            if (Array.isArray(data)) {
                setCompetencies(data);
                setCompTotalCount(data.length);
                setCompTotalAll(data.length);
            } else {
                setCompetencies(data?.results || []);
                setCompTotalCount(data?.count ?? (data?.results || []).length);
                setCompTotalAll(data?.total_all ?? data?.count ?? (data?.results || []).length);
                setCompCategorySummary(data?.category_summary || []);
                setCompColCount(data?.col_count ?? 0);
            }
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memuat kamus kompetensi' });
        } finally {
            setLoadingComp(false);
        }
    }, [compFilterCat, compColFilter, compSearch, compPage, compPageSize]);

    const fetchIkus = useCallback(async () => {
        setLoadingIku(true);
        try {
            const params = new URLSearchParams();
            if (ikuYearFilter) params.append('year', ikuYearFilter);
            if (ikuLevelFilter) params.append('level', ikuLevelFilter);
            if (ikuSearch) params.append('q', ikuSearch);
            const res = await api.get(`corpu/master/ikus/?${params.toString()}`);
            setIkus(Array.isArray(res.data) ? res.data : (res.data?.results || []));
            setIkuPage(1);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memuat data IKU & Renstra' });
        } finally {
            setLoadingIku(false);
        }
    }, [ikuYearFilter, ikuLevelFilter, ikuSearch]);

    const fetchJobStandards = useCallback(async (targetPage = jobPage) => {
        setLoadingJobStandards(true);
        try {
            const params = new URLSearchParams();
            if (jobGroupFilter) params.append('job_group', jobGroupFilter);
            if (jobSearch) params.append('q', jobSearch);
            params.append('page_size', String(jobPageSize));
            if (targetPage > 1) params.append('page', String(targetPage));
            const res = await api.get(`corpu/master/job-standards/?${params.toString()}`);
            const data = res.data;
            if (Array.isArray(data)) {
                setJobStandards(data);
                setJobTotalCount(data.length);
                setJobTotalAll(data.length);
            } else {
                setJobStandards(data?.results || []);
                setJobTotalCount(data?.count ?? (data?.results || []).length);
                setJobTotalAll(data?.total_all ?? data?.count ?? (data?.results || []).length);
                setJobGroupSummary(data?.group_summary || []);
            }
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memuat data pemetaan SKJ jabatan' });
        } finally {
            setLoadingJobStandards(false);
        }
    }, [jobGroupFilter, jobSearch, jobPage, jobPageSize]);

    useEffect(() => {
        fetchLookups();
        fetchRoles();
    }, [fetchLookups, fetchRoles]);

    useEffect(() => {
        if (activeTab === 'competencies') fetchCompetencies();
        if (activeTab === 'ikus') fetchIkus();
        if (activeTab === 'job-standards') fetchJobStandards();
    }, [activeTab, fetchCompetencies, fetchIkus, fetchJobStandards]);

    const rumpunOptions = useMemo(() => {
        const set = new Set(RUMPUN_JABATAN_EXAMPLES.map((r) => r.label));
        lookupJobGroups.forEach((g) => {
            if (g && g.trim()) set.add(g.trim());
        });
        rolesList.forEach((r) => {
            if (r.expertise_field && r.expertise_field.trim()) set.add(r.expertise_field.trim());
        });
        const opts = Array.from(set).map((lbl) => ({ value: lbl, label: lbl }));
        opts.push({ value: '__custom__', label: '+ Ketik Rumpun Khusus (Manual)' });
        return opts;
    }, [lookupJobGroups, rolesList]);

    const rumpunValuesSet = useMemo(() => {
        const s = new Set(RUMPUN_JABATAN_EXAMPLES.map((r) => r.label));
        lookupJobGroups.forEach((g) => {
            if (g && g.trim()) s.add(g.trim());
        });
        return s;
    }, [lookupJobGroups]);

    const { targetRoleOptions, targetRoleValuesSet } = useMemo(() => {
        const commonScopes = [
            'Seluruh ASN Setjen DPD RI',
            'Seluruh Jabatan ASN Setjen DPD RI (JPT, Administrator, Pengawas, JF, & Pelaksana)',
            'Pejabat Pengawas, Pejabat Administrator, JPT Pratama, Talent Pool',
            'JF Ahli Pertama / Muda / Madya / Utama',
        ];
        const ordered = [];
        const seen = new Set();
        const addOpt = (val, label) => {
            const v = (val || '').trim();
            if (!v || seen.has(v)) return;
            seen.add(v);
            ordered.push({ value: v, label: label || v });
        };
        commonScopes.forEach((s) => addOpt(s, `[Umum] ${s}`));
        RUMPUN_JABATAN_EXAMPLES.forEach((r) => addOpt(r.label, `[Rumpun] ${r.label}`));
        lookupJobGroups.forEach((g) => addOpt(g, `[Rumpun] ${g}`));
        lookupJobTitles.forEach((jt) => addOpt(jt, jt));
        ordered.push({ value: '__custom__', label: '+ Ketik / Gabungkan Jabatan Sasaran Manual...' });
        return { targetRoleOptions: ordered, targetRoleValuesSet: seen };
    }, [lookupJobGroups, lookupJobTitles]);

    const userOptions = useMemo(() => {
        const list = lookupUsers.map((u) => ({
            value: String(u.id),
            label: `${u.full_name || u.username}${u.nip ? ` (${u.nip})` : ''}${u.jabatan ? ` — ${u.jabatan}` : ''}`,
        }));
        if (editingRoleId && roleForm.user && !list.some((o) => o.value === String(roleForm.user))) {
            const current = rolesList.find((r) => r.id === editingRoleId);
            if (current?.user_detail) {
                list.unshift({
                    value: String(roleForm.user),
                    label: `${current.user_detail.full_name || current.user_detail.username}${current.user_detail.nip ? ` (${current.user_detail.nip})` : ''}`,
                });
            }
        }
        return list;
    }, [lookupUsers, editingRoleId, roleForm.user, rolesList]);

    const orgUnitOptions = useMemo(
        () => orgUnits.map((u) => ({ value: String(u.id), label: u.name })),
        [orgUnits]
    );

    const activeRoleMeta = ROLE_OPTIONS.find((r) => r.value === roleForm.role_type) || ROLE_OPTIONS[0];
    const selectedUserObj = lookupUsers.find((u) => String(u.id) === String(roleForm.user));

    const ikuLevelCounts = useMemo(() => {
        const counts = { STRATEGIS: 0, PROGRAM: 0, KEGIATAN: 0 };
        ikus.forEach((item) => {
            if (counts[item.level] !== undefined) counts[item.level] += 1;
        });
        return counts;
    }, [ikus]);

    const ikuTotalPages = Math.max(1, Math.ceil(ikus.length / ikuPageSize));
    const pagedIkus = useMemo(() => {
        const start = (ikuPage - 1) * ikuPageSize;
        return ikus.slice(start, start + ikuPageSize);
    }, [ikus, ikuPage, ikuPageSize]);

    const compCatCountMap = useMemo(() => {
        const map = {};
        compCategorySummary.forEach((row) => {
            map[row.category] = row.total;
        });
        return map;
    }, [compCategorySummary]);

    const roleCounts = useMemo(() => {
        const counts = { DEWAN_PENGARAH: 0, PPK: 0, CLO: 0, KELOMPOK_KEAHLIAN: 0 };
        rolesList.forEach((r) => {
            if (r.is_active && counts[r.role_type] !== undefined) {
                counts[r.role_type] += 1;
            }
        });
        return counts;
    }, [rolesList]);

    const filteredRoles = useMemo(() => {
        const q = roleSearch.trim().toLowerCase();
        return rolesList.filter((item) => {
            if (roleFilterType && item.role_type !== roleFilterType) return false;
            if (!q) return true;
            const hay = [
                item.user_detail?.full_name,
                item.user_detail?.nip,
                item.organization_unit_name,
                item.expertise_field,
                item.sk_number,
                item.role_type_display,
            ].filter(Boolean).join(' ').toLowerCase();
            return hay.includes(q);
        });
    }, [rolesList, roleFilterType, roleSearch]);

    // Handlers: Governance Roles
    const handleSubmitRole = async (e) => {
        e.preventDefault();
        if (!roleForm.user) {
            Toast().fire({ icon: 'warning', title: 'Pilih pegawai terlebih dahulu' });
            return;
        }
        setSubmitting(true);
        const payload = {
            ...roleForm,
            organization_unit: roleForm.organization_unit || null,
            expertise_field: roleForm.role_type === 'KELOMPOK_KEAHLIAN' ? roleForm.expertise_field : '',
            is_chief: roleForm.role_type === 'KELOMPOK_KEAHLIAN' ? roleForm.is_chief : false,
        };
        try {
            if (editingRoleId) {
                await api.patch(`corpu/governance/roles/${editingRoleId}/`, payload);
                Toast().fire({ icon: 'success', title: 'Penugasan peran Corpu diperbarui' });
            } else {
                await api.post('corpu/governance/roles/', payload);
                Toast().fire({ icon: 'success', title: 'Peran Corpu berhasil ditetapkan' });
            }
            setRoleForm(EMPTY_ROLE_FORM);
            setEditingRoleId(null);
            fetchRoles();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menyimpan peran Corpu' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleStartEditRole = (item) => {
        const exp = (item.expertise_field || '').trim();
        setCustomRumpunMode(Boolean(exp && !rumpunValuesSet.has(exp)));
        setEditingRoleId(item.id);
        setRoleForm({
            user: String(item.user || item.user_detail?.id || ''),
            role_type: item.role_type || 'KELOMPOK_KEAHLIAN',
            organization_unit: item.organization_unit ? String(item.organization_unit) : '',
            expertise_field: exp,
            is_chief: Boolean(item.is_chief),
            sk_number: item.sk_number || '',
            notes: item.notes || '',
        });
    };

    const handleToggleRoleActive = async (item) => {
        const ok = await confirmAction({
            title: item.is_active ? 'Nonaktifkan Peran Corpu?' : 'Aktifkan Kembali Peran Corpu?',
            text: item.is_active
                ? `${item.user_detail?.full_name || 'Pegawai'} tidak akan dapat mengakses menu ${item.role_type_display} di portal Corpu sampai diaktifkan kembali.`
                : `${item.user_detail?.full_name || 'Pegawai'} akan memperoleh kembali akses ${item.role_type_display}.`,
            confirmText: item.is_active ? 'Ya, Nonaktifkan' : 'Ya, Aktifkan',
            confirmButtonColor: item.is_active ? '#d97706' : '#198754',
        });
        if (!ok) return;
        try {
            await api.patch(`corpu/governance/roles/${item.id}/`, { is_active: !item.is_active });
            Toast().fire({ icon: 'success', title: `Status peran diperbarui menjadi ${!item.is_active ? 'Aktif' : 'Nonaktif'}` });
            fetchRoles();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal mengubah status peran' });
        }
    };

    const handleDeleteRole = async (id) => {
        const ok = await confirmAction({
            title: 'Hapus Penugasan Peran Corpu?',
            text: 'Pengguna tidak lagi memiliki hak akses peran Corpu tersebut.',
            confirmText: 'Ya, Hapus',
        });
        if (!ok) return;
        try {
            await api.delete(`corpu/governance/roles/${id}/`);
            Toast().fire({ icon: 'success', title: 'Penugasan peran dihapus' });
            if (editingRoleId === id) {
                setEditingRoleId(null);
                setRoleForm(EMPTY_ROLE_FORM);
            }
            fetchRoles();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menghapus penugasan peran' });
        }
    };

    // Handlers: Competency Dictionary
    const handleSubmitCompetency = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        const payload = {
            ...compForm,
            organization_unit: compForm.organization_unit || null,
        };
        try {
            if (editingCompId) {
                await api.patch(`corpu/master/competencies/${editingCompId}/`, payload);
                Toast().fire({ icon: 'success', title: 'Kompetensi diperbarui' });
            } else {
                await api.post('corpu/master/competencies/', payload);
                Toast().fire({ icon: 'success', title: 'Kompetensi berhasil ditambahkan' });
            }
            setCompForm(EMPTY_COMP_FORM);
            setEditingCompId(null);
            fetchCompetencies();
        } catch (err) {
            const msg = err?.response?.data?.code?.[0] || 'Gagal menyimpan kompetensi';
            Toast().fire({ icon: 'error', title: msg });
        } finally {
            setSubmitting(false);
        }
    };

    const handleStartEditCompetency = (c) => {
        setEditingCompId(c.id);
        setCompForm({
            code: c.code || '',
            name: c.name || '',
            category: c.category || 'TEKNIS',
            target_position_name: c.target_position_name || '',
            organization_unit: c.organization_unit ? String(c.organization_unit) : '',
            min_level: c.min_level ?? 2,
            max_level: c.max_level ?? 5,
            is_critical_col: Boolean(c.is_critical_col),
            description: c.description || '',
            indicators: c.indicators || '',
        });
    };

    const handleDeleteCompetency = async (id) => {
        const ok = await confirmAction({
            title: 'Hapus Kompetensi dari Kamus?',
            text: 'Data kompetensi ini akan dihapus dari master SKJ.',
            confirmText: 'Ya, Hapus',
        });
        if (!ok) return;
        try {
            await api.delete(`corpu/master/competencies/${id}/`);
            Toast().fire({ icon: 'success', title: 'Kompetensi dihapus' });
            if (editingCompId === id) {
                setEditingCompId(null);
                setCompForm(EMPTY_COMP_FORM);
            }
            fetchCompetencies();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menghapus kompetensi' });
        }
    };

    // Handlers: Unit IKU
    const handleSubmitIku = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        const payload = {
            ...ikuForm,
            organization_unit: ikuForm.organization_unit || null,
        };
        try {
            if (editingIkuId) {
                await api.patch(`corpu/master/ikus/${editingIkuId}/`, payload);
                Toast().fire({ icon: 'success', title: 'IKU / Sasaran Strategis diperbarui' });
            } else {
                await api.post('corpu/master/ikus/', payload);
                Toast().fire({ icon: 'success', title: 'IKU / Sasaran Strategis berhasil ditambahkan' });
            }
            setIkuForm({
                year: ikuYearFilter || defaultIkuYear,
                code: '',
                level: 'KEGIATAN',
                organization_unit: '',
                title: '',
                indicator_name: '',
                target_value: '',
            });
            setEditingIkuId(null);
            fetchIkus();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menyimpan IKU (pastikan kode unik per tahun)' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleStartEditIku = (item) => {
        setEditingIkuId(item.id);
        setIkuForm({
            year: item.year || defaultIkuYear,
            code: item.code || '',
            level: item.level || 'KEGIATAN',
            organization_unit: item.organization_unit ? String(item.organization_unit) : '',
            title: item.title || '',
            indicator_name: item.indicator_name || '',
            target_value: item.target_value || '',
        });
    };

    const handleDeleteIku = async (id) => {
        const ok = await confirmAction({
            title: 'Hapus IKU / Sasaran Strategis?',
            text: 'Data IKU/Renstra ini akan dihapus dari master.',
            confirmText: 'Ya, Hapus',
        });
        if (!ok) return;
        try {
            await api.delete(`corpu/master/ikus/${id}/`);
            Toast().fire({ icon: 'success', title: 'IKU dihapus' });
            if (editingIkuId === id) {
                setEditingIkuId(null);
            }
            fetchIkus();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menghapus IKU' });
        }
    };

    const handleSubmitJobStandard = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        try {
            if (editingJobId) {
                await api.patch(`corpu/master/job-standards/${editingJobId}/`, jobForm);
                Toast().fire({ icon: 'success', title: 'Pemetaan Rumpun & SKJ Jabatan diperbarui' });
            } else {
                await api.post('corpu/master/job-standards/', jobForm);
                Toast().fire({ icon: 'success', title: 'Pemetaan Rumpun & SKJ Jabatan ditambahkan' });
            }
            setJobForm(EMPTY_JOB_FORM);
            setEditingJobId(null);
            setCustomJobGroupMode(false);
            fetchJobStandards();
            fetchLookups();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menyimpan pemetaan SKJ jabatan (pastikan nama jabatan unik)' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleStartEditJobStandard = (item, openEditor = false) => {
        const grp = (item.job_group || '').trim();
        setCustomJobGroupMode(Boolean(grp && !rumpunValuesSet.has(grp)));
        setEditingJobId(item.id);
        setShowJobCompetencyEditor(openEditor || (item.competency_levels || []).length > 0);
        setJobForm({
            job_title: item.job_title || '',
            job_group: grp,
            job_code: item.job_code || '',
            source_regulation: item.source_regulation || 'Persesjen DPD RI No. 5 Tahun 2023',
            summary: item.summary || '',
            competency_levels: Array.isArray(item.competency_levels) ? item.competency_levels : [],
            required_trainings: {
                manajerial: item.required_trainings?.manajerial || '',
                teknis: item.required_trainings?.teknis || '',
                fungsional: item.required_trainings?.fungsional || '',
            },
            is_active: item.is_active !== false,
        });
    };

    const handleInlineJobGroupChange = async (item, newGroup) => {
        if (newGroup === '__custom__') {
            handleStartEditJobStandard(item);
            setCustomJobGroupMode(true);
            return;
        }
        try {
            await api.patch(`corpu/master/job-standards/${item.id}/`, { job_group: newGroup });
            Toast().fire({ icon: 'success', title: `Rumpun "${item.job_title}" diperbarui` });
            fetchJobStandards();
            fetchLookups();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memperbarui rumpun jabatan' });
        }
    };

    const handleDeleteJobStandard = async (id) => {
        const ok = await confirmAction({
            title: 'Hapus Pemetaan SKJ Jabatan?',
            text: 'Data jabatan ini akan dihapus dari master pengelompokan rumpun SKJ.',
            confirmText: 'Ya, Hapus',
        });
        if (!ok) return;
        try {
            await api.delete(`corpu/master/job-standards/${id}/`);
            Toast().fire({ icon: 'success', title: 'Pemetaan SKJ jabatan dihapus' });
            if (editingJobId === id) {
                setEditingJobId(null);
                setJobForm(EMPTY_JOB_FORM);
            }
            fetchJobStandards();
            fetchLookups();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menghapus pemetaan jabatan' });
        }
    };

    // Shared Excel/CSV Template Download & Import
    const handleDownloadTemplate = async (endpoint, filename) => {
        try {
            const res = await api.get(endpoint, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', filename);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal mengunduh template' });
        }
    };

    const handleImportFile = async (e, endpoint, onSuccess) => {
        const file = e.target.files?.[0];
        if (!file) return;
        const formData = new FormData();
        formData.append('file', file);
        try {
            const res = await api.post(endpoint, formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            const { created, updated, errors } = res.data;
            Toast().fire({
                icon: errors?.length ? 'warning' : 'success',
                title: `Impor selesai: ${created} baru, ${updated} diperbarui${errors?.length ? ` (${errors.length} baris dilewati)` : ''}`,
            });
            onSuccess();
        } catch (err) {
            Toast().fire({ icon: 'error', title: err?.response?.data?.error || 'Gagal mengimpor file' });
        } finally {
            e.target.value = '';
        }
    };

    return (
        <div className="admin-page-wrapper">
            <AdminHeader />
            <main className="admin-dashboard-container">
                <div className="container-fluid px-3 px-xl-4 footer-container">
                    <div className="page-header mb-3">
                        <h1 className="h3 fw-bold mb-1">
                            <i className="fas fa-university text-primary me-2"></i>
                            Tata Kelola ASN Corpu &amp; Master Data (IDP / HCDP)
                        </h1>
                        <p className="text-muted mb-0 small">
                            Pengaturan struktur pejabat ASN Corporate University (Kepka LAN 604 &amp; 605/2025), Kamus Kompetensi Teknis (SKJ), dan IKU/Renstra Setjen DPD RI.
                        </p>
                    </div>

                    {/* Navigation Tabs */}
                    <ul className="nav nav-tabs mb-3">
                        <li className="nav-item">
                            <button
                                className={`nav-link ${activeTab === 'governance' ? 'active fw-semibold' : ''}`}
                                onClick={() => setActiveTab('governance')}
                            >
                                <i className="fas fa-user-shield me-2"></i>
                                Corpu Governance (Dewan Pengarah, CLO, Kelompok Keahlian)
                            </button>
                        </li>
                        <li className="nav-item">
                            <button
                                className={`nav-link ${activeTab === 'competencies' ? 'active fw-semibold' : ''}`}
                                onClick={() => setActiveTab('competencies')}
                            >
                                <i className="fas fa-book-open me-2"></i>
                                Master Kamus Kompetensi (SKJ)
                            </button>
                        </li>
                        <li className="nav-item">
                            <button
                                className={`nav-link ${activeTab === 'ikus' ? 'active fw-semibold' : ''}`}
                                onClick={() => setActiveTab('ikus')}
                            >
                                <i className="fas fa-bullseye me-2"></i>
                                Master IKU &amp; Sasaran Strategis (Renstra)
                            </button>
                        </li>
                        <li className="nav-item">
                            <button
                                className={`nav-link ${activeTab === 'job-standards' ? 'active fw-semibold' : ''}`}
                                onClick={() => setActiveTab('job-standards')}
                            >
                                <i className="fas fa-layer-group me-2"></i>
                                Master Rumpun &amp; Pemetaan SKJ Jabatan
                            </button>
                        </li>
                    </ul>

                    {/* TAB 1: CORPU GOVERNANCE */}
                    {activeTab === 'governance' && (
                        <div>
                            {/* Panduan Tata Kelola & Matriks Kewenangan */}
                            <div className="alert alert-primary bg-primary-subtle border-primary-subtle py-2 px-3 mb-3 small text-dark">
                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                    <div className="fw-bold">
                                        <i className="fas fa-info-circle text-primary me-1"></i>
                                        Panduan Penetapan Pejabat &amp; Tim Pelaksana ASN Corpu
                                    </div>
                                    <button
                                        type="button"
                                        className="btn btn-outline-primary btn-sm py-0 px-2"
                                        style={{ fontSize: '0.74rem' }}
                                        onClick={() => setShowRoleGuide((prev) => !prev)}
                                    >
                                        <i className="fas fa-sitemap me-1"></i>
                                        {showRoleGuide ? 'Sembunyikan Matriks Peran' : 'Lihat Matriks Kewenangan 4 Peran'}
                                    </button>
                                </div>
                                <div className="mt-1" style={{ fontSize: '0.78rem' }}>
                                    Pejabat yang ditetapkan di sini otomatis mendapat menu <strong>HCDP &amp; Corpu</strong> di portal peserta (`/student/corpu/`) sesuai SK. Peran <strong>Atasan Langsung</strong> tidak perlu diinput di sini karena otomatis ditarik dari kolom <code>atasan_nip</code> Peta Jabatan.
                                </div>
                                {showRoleGuide && (
                                    <div className="row g-2 mt-2 pt-2 border-top border-primary-subtle" style={{ fontSize: '0.75rem' }}>
                                        {ROLE_OPTIONS.map((r) => (
                                            <div key={r.value} className="col-md-6 col-xl-3">
                                                <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100 d-flex flex-column justify-content-between">
                                                    <div>
                                                        <div className="fw-bold text-primary">{r.label}</div>
                                                        <div className="text-muted mb-1" style={{ fontSize: '0.7rem' }}>
                                                            {r.scopeHint} • Min: <strong>{r.minCount}</strong> | Ideal/Maks: <strong>{r.maxCountLabel}</strong>
                                                        </div>
                                                        <div className="text-dark mb-1">{r.desc}</div>
                                                    </div>
                                                    <div className="pt-1 border-top border-light text-muted" style={{ fontSize: '0.71rem' }}>
                                                        <strong className="text-dark">Rekomendasi:</strong> {r.recommendedOfficials}
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>

                            {/* 4 KPI Ringkasan Kesiapan Peran */}
                            <div className="row g-2 mb-3 small">
                                {ROLE_OPTIONS.map((r) => {
                                    const cnt = roleCounts[r.value] || 0;
                                    const met = cnt >= r.minCount;
                                    return (
                                        <div key={r.value} className="col-6 col-md-3">
                                            <div
                                                className={`p-2 rounded bg-white border shadow-sm h-100 ${roleFilterType === r.value ? 'border-primary' : ''}`}
                                                style={{ cursor: 'pointer' }}
                                                onClick={() => setRoleFilterType((prev) => (prev === r.value ? '' : r.value))}
                                                title="Klik untuk memfilter tabel berdasarkan peran ini"
                                            >
                                                <div className="d-flex justify-content-between align-items-center mb-1">
                                                    <span className="text-muted fw-semibold" style={{ fontSize: '0.7rem' }}>{r.label}</span>
                                                    <span className={`badge ${met ? 'bg-success-subtle text-success' : 'bg-warning-subtle text-dark'}`}>
                                                        {met ? 'Terpenuhi' : 'Kosong'}
                                                    </span>
                                                </div>
                                                <div className="fw-bold fs-6 text-dark">{cnt} Pejabat Aktif</div>
                                                <div className="text-muted" style={{ fontSize: '0.68rem' }}>
                                                    Min: {r.minCount} • Ideal/Maks: {r.maxCountLabel}
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            <div className="row g-3">
                                <div className="col-lg-4">
                                    <div className="card border-0 shadow-sm">
                                        <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center">
                                            <span>
                                                <i className={`fas ${editingRoleId ? 'fa-edit text-warning' : 'fa-plus-circle text-primary'} me-2`}></i>
                                                {editingRoleId ? 'Edit Penugasan Peran Corpu' : 'Tetapkan Peran ASN Corpu'}
                                            </span>
                                            {editingRoleId && (
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                    style={{ fontSize: '0.72rem' }}
                                                    onClick={() => {
                                                        setEditingRoleId(null);
                                                        setRoleForm(EMPTY_ROLE_FORM);
                                                    }}
                                                >
                                                    Batal Edit
                                                </button>
                                            )}
                                        </div>
                                        <div className="card-body small">
                                            <form onSubmit={handleSubmitRole}>
                                                <div className="mb-3">
                                                    <label className="form-label fw-semibold mb-1">1. Pegawai Internal yang Ditunjuk</label>
                                                    <SearchableSelect
                                                        options={userOptions}
                                                        value={roleForm.user}
                                                        onChange={(val) => setRoleForm({ ...roleForm, user: val })}
                                                        onSearchChange={fetchLookups}
                                                        placeholder="-- Pilih Pegawai Internal --"
                                                        searchPlaceholder="Ketik nama atau NIP untuk mencari..."
                                                        disabled={Boolean(editingRoleId)}
                                                    />
                                                    {selectedUserObj && (
                                                        <div className="text-muted mt-1" style={{ fontSize: '0.72rem' }}>
                                                            Unit saat ini: <strong>{selectedUserObj.unit_kerja || '-'}</strong>
                                                        </div>
                                                    )}
                                                </div>

                                                <div className="mb-3">
                                                    <label className="form-label fw-semibold mb-1">2. Peran dalam Struktur Corpu</label>
                                                    <select
                                                        className="form-select form-select-sm"
                                                        value={roleForm.role_type}
                                                        onChange={(e) => setRoleForm({ ...roleForm, role_type: e.target.value })}
                                                    >
                                                        {ROLE_OPTIONS.map((opt) => (
                                                            <option key={opt.value} value={opt.value}>{opt.label}</option>
                                                        ))}
                                                    </select>
                                                    <div className="mt-1 p-2 rounded bg-light border text-muted" style={{ fontSize: '0.72rem' }}>
                                                        <div>
                                                            <strong className="text-primary">{activeRoleMeta.scopeHint}:</strong> {activeRoleMeta.desc}
                                                        </div>
                                                        <div className="mt-1 pt-1 border-top">
                                                            <strong className="text-dark">Rekomendasi Pejabat:</strong> {activeRoleMeta.recommendedOfficials}
                                                        </div>
                                                        <div className="mt-1">
                                                            <strong className="text-dark">Kebutuhan Jumlah:</strong> Min {activeRoleMeta.minCount} • Ideal/Maks {activeRoleMeta.maxCountLabel}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="mb-3">
                                                    <label className="form-label fw-semibold mb-1">3. Unit Organisasi Binaan (Opsional)</label>
                                                    <SearchableSelect
                                                        options={orgUnitOptions}
                                                        value={roleForm.organization_unit}
                                                        onChange={(val) => setRoleForm({ ...roleForm, organization_unit: val })}
                                                        placeholder="-- Lingkup Instansi / Semua Unit --"
                                                        searchPlaceholder="Cari nama unit kerja / biro / bagian..."
                                                    />
                                                    <div className="text-muted mt-1" style={{ fontSize: '0.7rem' }}>
                                                        Kosongkan untuk lingkup seluruh Setjen DPD RI (disarankan untuk Dewan Pengarah, PPK, &amp; CLO).
                                                    </div>
                                                </div>

                                                {roleForm.role_type === 'KELOMPOK_KEAHLIAN' && (
                                                    <div className="p-2 rounded bg-light border mb-3">
                                                        <div className="mb-2">
                                                            <label className="form-label fw-semibold mb-1">Rumpun Kepakaran (Khusus Kelompok Keahlian)</label>
                                                            <SearchableSelect
                                                                options={rumpunOptions}
                                                                value={customRumpunMode ? '__custom__' : roleForm.expertise_field}
                                                                onChange={(val) => {
                                                                    if (val === '__custom__') {
                                                                        setCustomRumpunMode(true);
                                                                        setRoleForm({ ...roleForm, expertise_field: '' });
                                                                    } else {
                                                                        setCustomRumpunMode(false);
                                                                        setRoleForm({ ...roleForm, expertise_field: val });
                                                                    }
                                                                }}
                                                                placeholder="-- Pilih Rumpun Kepakaran Resmi --"
                                                                searchPlaceholder="Cari rumpun kepakaran (T.01–T.06 / SKJ)..."
                                                            />
                                                            {customRumpunMode && (
                                                                <input
                                                                    type="text"
                                                                    className="form-control form-control-sm bg-white mt-1"
                                                                    placeholder="Ketik nama rumpun khusus..."
                                                                    value={roleForm.expertise_field}
                                                                    onChange={(e) => setRoleForm({ ...roleForm, expertise_field: e.target.value })}
                                                                    autoFocus
                                                                />
                                                            )}
                                                            <div className="text-muted mt-1" style={{ fontSize: '0.69rem' }}>
                                                                Sumber: 7 Rumpun HCDP (T.01–T.06) &amp; Master Rumpun SKJ Jabatan.
                                                            </div>
                                                        </div>
                                                        <div className="form-check mb-0">
                                                            <input
                                                                type="checkbox"
                                                                className="form-check-input"
                                                                id="isChiefCheck"
                                                                checked={roleForm.is_chief}
                                                                onChange={(e) => setRoleForm({ ...roleForm, is_chief: e.target.checked })}
                                                            />
                                                            <label className="form-check-label" htmlFor="isChiefCheck">
                                                                Koordinator Kelompok Keahlian (<em>Chief of Group Skills</em>)
                                                            </label>
                                                        </div>
                                                    </div>
                                                )}

                                                <div className="mb-3">
                                                    <label className="form-label fw-semibold mb-1">4. Nomor SK / Surat Tugas</label>
                                                    <input
                                                        type="text"
                                                        className="form-control form-control-sm"
                                                        placeholder="Misal: SK Sekjen No. 12 Tahun 2026"
                                                        value={roleForm.sk_number}
                                                        onChange={(e) => setRoleForm({ ...roleForm, sk_number: e.target.value })}
                                                    />
                                                </div>

                                                <div className="mb-3">
                                                    <label className="form-label fw-semibold mb-1">5. Catatan Penugasan (Opsional)</label>
                                                    <input
                                                        type="text"
                                                        className="form-control form-control-sm"
                                                        placeholder="Misal: Masa tugas periode 2026–2029"
                                                        value={roleForm.notes}
                                                        onChange={(e) => setRoleForm({ ...roleForm, notes: e.target.value })}
                                                    />
                                                </div>

                                                <button type="submit" className="btn btn-primary btn-sm w-100 fw-semibold" disabled={submitting}>
                                                    <i className="fas fa-save me-1"></i>
                                                    {editingRoleId ? 'Simpan Perubahan Penugasan' : 'Simpan Penugasan'}
                                                </button>
                                            </form>
                                        </div>
                                    </div>
                                </div>

                                <div className="col-lg-8">
                                    <div className="card border-0 shadow-sm">
                                        <div className="card-header bg-white d-flex flex-wrap gap-2 justify-content-between align-items-center">
                                            <div>
                                                <span className="fw-semibold">Daftar Pejabat &amp; Tim Pelaksana ASN Corpu ({filteredRoles.length})</span>
                                            </div>
                                            <div className="d-flex flex-wrap gap-2">
                                                <select
                                                    className="form-select form-select-sm"
                                                    style={{ width: '190px' }}
                                                    value={roleFilterType}
                                                    onChange={(e) => setRoleFilterType(e.target.value)}
                                                >
                                                    <option value="">Semua Peran Corpu</option>
                                                    {ROLE_OPTIONS.map((r) => (
                                                        <option key={r.value} value={r.value}>{r.label}</option>
                                                    ))}
                                                </select>
                                                <input
                                                    type="search"
                                                    className="form-control form-control-sm"
                                                    style={{ width: '200px' }}
                                                    placeholder="Cari nama, NIP, atau SK..."
                                                    value={roleSearch}
                                                    onChange={(e) => setRoleSearch(e.target.value)}
                                                />
                                            </div>
                                        </div>
                                        <div className="card-body p-0">
                                            <div className="table-responsive">
                                                <table className="table table-hover align-middle mb-0 small">
                                                    <thead className="table-light">
                                                        <tr>
                                                            <th style={{ width: '48px' }}>No.</th>
                                                            <th>Pegawai</th>
                                                            <th>Peran Corpu</th>
                                                            <th>Unit / Kepakaran</th>
                                                            <th>SK &amp; Catatan</th>
                                                            <th>Status</th>
                                                            <th className="text-center">Aksi</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {loadingRoles ? (
                                                            <tr><td colSpan="7" className="text-center py-4">Memuat data...</td></tr>
                                                        ) : filteredRoles.length === 0 ? (
                                                            <tr><td colSpan="7" className="text-center py-4 text-muted">Belum ada peran Corpu yang sesuai filter.</td></tr>
                                                        ) : filteredRoles.map((item, idx) => (
                                                            <tr key={item.id} className={editingRoleId === item.id ? 'table-warning' : ''}>
                                                                <td className="text-muted">{idx + 1}</td>
                                                                <td>
                                                                    <div className="fw-semibold">{item.user_detail?.full_name || '-'}</div>
                                                                    <div className="text-muted" style={{ fontSize: '0.73rem' }}>
                                                                        NIP: {item.user_detail?.nip || '-'}
                                                                    </div>
                                                                </td>
                                                                <td>
                                                                    <span className="badge bg-primary-subtle text-primary">{item.role_type_display}</span>
                                                                    {item.is_chief && (
                                                                        <span className="badge bg-warning-subtle text-dark ms-1">Chief</span>
                                                                    )}
                                                                </td>
                                                                <td>
                                                                    <div>{item.organization_unit_name || 'Lingkup Instansi'}</div>
                                                                    {item.expertise_field && (
                                                                        <div className="text-muted" style={{ fontSize: '0.73rem' }}>{item.expertise_field}</div>
                                                                    )}
                                                                </td>
                                                                <td>
                                                                    <div>{item.sk_number || '-'}</div>
                                                                    {item.notes && (
                                                                        <div className="text-muted" style={{ fontSize: '0.71rem' }}>{item.notes}</div>
                                                                    )}
                                                                </td>
                                                                <td>
                                                                    <button
                                                                        type="button"
                                                                        className={`btn btn-sm py-0 px-2 ${item.is_active ? 'btn-success' : 'btn-secondary'}`}
                                                                        style={{ fontSize: '0.72rem' }}
                                                                        onClick={() => handleToggleRoleActive(item)}
                                                                    >
                                                                        {item.is_active ? 'Aktif' : 'Nonaktif'}
                                                                    </button>
                                                                </td>
                                                                <td className="text-end text-nowrap">
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-primary btn-sm me-1"
                                                                        onClick={() => handleStartEditRole(item)}
                                                                        title="Edit Penugasan"
                                                                    >
                                                                        <i className="fas fa-edit"></i>
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-danger btn-sm"
                                                                        onClick={() => handleDeleteRole(item.id)}
                                                                        title="Hapus"
                                                                    >
                                                                        <i className="fas fa-trash"></i>
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* TAB 2: MASTER KAMUS KOMPETENSI */}
                    {activeTab === 'competencies' && (
                        <div>
                            {/* Panduan Kamus Kompetensi */}
                            <div className="alert alert-primary bg-primary-subtle border-primary-subtle py-2 px-3 mb-3 small text-dark">
                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                    <div className="fw-bold">
                                        <i className="fas fa-book-open text-primary me-1"></i>
                                        Panduan Master Kamus Kompetensi (SKJ &amp; COL)
                                    </div>
                                    <button
                                        type="button"
                                        className="btn btn-outline-primary btn-sm py-0 px-2"
                                        style={{ fontSize: '0.74rem' }}
                                        onClick={() => setShowCompGuide((prev) => !prev)}
                                    >
                                        <i className="fas fa-info-circle me-1"></i>
                                        {showCompGuide ? 'Sembunyikan Panduan & Skala 1–5' : 'Lihat Panduan Kategori, Kode & Skala 1–5'}
                                    </button>
                                </div>
                                <div className="mt-1" style={{ fontSize: '0.77rem' }}>
                                    Data kamus ini menjadi pilihan dropdown <strong>Kamus Kompetensi</strong> pada Langkah 3 (Bagian C) IDP Pegawai serta rujukan penyusunan program HCDP.
                                </div>
                                {showCompGuide && (
                                    <div className="row g-2 mt-2 pt-2 border-top border-primary-subtle" style={{ fontSize: '0.74rem' }}>
                                        <div className="col-md-4">
                                            <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                                <strong className="text-primary d-block">1. Kategori &amp; Konvensi Kode</strong>
                                                <code>M.01–M.08</code> (Manajerial), <code>SK.01</code> (Soskul), <code>T.01–T.06</code> (Teknis Inti), <code>TEK-*</code> (Teknis Spesifik), <code>GEN-*</code> (Generic Digital), <code>MAN-*</code> (Kepemimpinan).
                                            </div>
                                        </div>
                                        <div className="col-md-4">
                                            <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                                <strong className="text-primary d-block">2. Skala Level Kemahiran (1–5)</strong>
                                                Lv 1: Paham/Dasar • Lv 2: Mampu/Terampil • Lv 3: Mahir/Mandiri • Lv 4: Ahli/Pembimbing • Lv 5: Pakar/Strategis (PermenPANRB 38/2017).
                                            </div>
                                        </div>
                                        <div className="col-md-4">
                                            <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                                <strong className="text-primary d-block">3. Critical Occupational List (COL)</strong>
                                                Tandai COL untuk kompetensi kritis/langka yang berdampak langsung pada misi utama Setjen DPD RI agar diprioritaskan pada HCDP.
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Ringkasan Kategori & COL */}
                            <div className="row g-2 mb-3 small">
                                {COMPETENCY_CATEGORIES.map((c) => {
                                    const isSelected = compFilterCat === c.value && !compColFilter;
                                    return (
                                        <div key={c.value} className="col-6 col-md-4 col-xl-2">
                                            <div
                                                className={`p-2 rounded bg-white border shadow-sm h-100 ${isSelected ? 'border-primary bg-primary-subtle' : ''}`}
                                                style={{ cursor: 'pointer' }}
                                                onClick={() => {
                                                    setCompPage(1);
                                                    setCompColFilter('');
                                                    setCompFilterCat((prev) => (prev === c.value ? '' : c.value));
                                                }}
                                                title="Klik untuk memfilter kategori ini"
                                            >
                                                <div className="text-muted text-truncate" style={{ fontSize: '0.69rem' }}>{c.label}</div>
                                                <div className="fw-bold text-dark">{compCatCountMap[c.value] || 0} Kompetensi</div>
                                            </div>
                                        </div>
                                    );
                                })}
                                <div className="col-6 col-md-4 col-xl-2">
                                    <div
                                        className={`p-2 rounded bg-white border shadow-sm h-100 ${compColFilter === 'true' ? 'border-danger bg-danger-subtle' : ''}`}
                                        style={{ cursor: 'pointer' }}
                                        onClick={() => {
                                            setCompPage(1);
                                            setCompFilterCat('');
                                            setCompColFilter((prev) => (prev === 'true' ? '' : 'true'));
                                        }}
                                        title="Klik untuk melihat kompetensi prioritas COL"
                                    >
                                        <div className="text-danger fw-semibold" style={{ fontSize: '0.69rem' }}>Prioritas COL</div>
                                        <div className="fw-bold text-dark">{compColCount} Kompetensi</div>
                                    </div>
                                </div>
                            </div>

                            <div className="row g-3">
                                <div className="col-lg-4">
                                    <div className="card border-0 shadow-sm mb-3">
                                        <div className="card-header bg-white fw-semibold">
                                            <i className="fas fa-file-excel text-success me-2"></i>
                                            Impor Massal (Excel / CSV)
                                        </div>
                                        <div className="card-body small">
                                            <p className="text-muted mb-2">
                                                Unggah daftar Standar Kompetensi Jabatan (SKJ) dari file <code>.xlsx</code> atau <code>.csv</code> sesuai kolom pada template resmi.
                                            </p>
                                            <div className="d-flex flex-wrap gap-2">
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-success btn-sm"
                                                    onClick={() => handleDownloadTemplate('corpu/master/competencies/import-template/', 'template_kamus_kompetensi.xlsx')}
                                                >
                                                    <i className="fas fa-download me-1"></i> Unduh Template
                                                </button>
                                                <label className="btn btn-success btn-sm mb-0">
                                                    <i className="fas fa-upload me-1"></i> Impor File
                                                    <input
                                                        type="file"
                                                        accept=".xlsx,.csv"
                                                        hidden
                                                        onChange={(e) => handleImportFile(e, 'corpu/master/competencies/import-file/', fetchCompetencies)}
                                                    />
                                                </label>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="card border-0 shadow-sm">
                                        <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center">
                                            <span>
                                                <i className={`fas ${editingCompId ? 'fa-edit text-warning' : 'fa-plus-circle text-primary'} me-2`}></i>
                                                {editingCompId ? 'Edit Kompetensi' : 'Tambah Kompetensi Manual'}
                                            </span>
                                            {editingCompId && (
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                    style={{ fontSize: '0.72rem' }}
                                                    onClick={() => {
                                                        setEditingCompId(null);
                                                        setCompForm(EMPTY_COMP_FORM);
                                                    }}
                                                >
                                                    Batal Edit
                                                </button>
                                            )}
                                        </div>
                                        <div className="card-body small">
                                            {!editingCompId && (
                                                <div className="mb-3 p-2 rounded bg-light border">
                                                    <div className="text-muted fw-semibold mb-1" style={{ fontSize: '0.71rem' }}>
                                                        Contoh Siap Pakai (Klik untuk memuat ke form):
                                                    </div>
                                                    <div className="d-flex flex-wrap gap-1">
                                                        {COMP_TEMPLATES.map((tpl) => (
                                                            <button
                                                                key={tpl.id}
                                                                type="button"
                                                                className="btn btn-outline-primary btn-sm py-0 px-2"
                                                                style={{ fontSize: '0.7rem' }}
                                                                onClick={() => {
                                                                    setCompForm({
                                                                        ...EMPTY_COMP_FORM,
                                                                        code: tpl.code,
                                                                        category: tpl.category,
                                                                        name: tpl.name,
                                                                        target_position_name: tpl.target_position_name,
                                                                        min_level: tpl.min_level,
                                                                        max_level: tpl.max_level,
                                                                        is_critical_col: tpl.is_critical_col,
                                                                        description: tpl.description,
                                                                        indicators: tpl.indicators,
                                                                    });
                                                                    Toast().fire({ icon: 'info', title: `${tpl.label} dimuat ke form. Silakan sesuaikan.` });
                                                                }}
                                                            >
                                                                <i className="fas fa-magic me-1"></i>{tpl.label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}

                                            <form onSubmit={handleSubmitCompetency}>
                                                <div className="row g-2 mb-2">
                                                    <div className="col-5">
                                                        <label className="form-label fw-semibold mb-1">1. Kode Unik</label>
                                                        <input
                                                            type="text"
                                                            className="form-control form-control-sm"
                                                            placeholder="TEK-01"
                                                            value={compForm.code}
                                                            onChange={(e) => setCompForm({ ...compForm, code: e.target.value })}
                                                            required
                                                        />
                                                    </div>
                                                    <div className="col-7">
                                                        <label className="form-label fw-semibold mb-1">2. Kategori</label>
                                                        <select
                                                            className="form-select form-select-sm"
                                                            value={compForm.category}
                                                            onChange={(e) => setCompForm({ ...compForm, category: e.target.value })}
                                                        >
                                                            {COMPETENCY_CATEGORIES.map((c) => (
                                                                <option key={c.value} value={c.value}>{c.label}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">3. Nama Kompetensi</label>
                                                    <input
                                                        type="text"
                                                        className="form-control form-control-sm"
                                                        placeholder="Misal: Perancangan Peraturan Perundang-undangan"
                                                        value={compForm.name}
                                                        onChange={(e) => setCompForm({ ...compForm, name: e.target.value })}
                                                        required
                                                    />
                                                </div>
                                                <div className="mb-2">
                                                    <div className="d-flex justify-content-between align-items-center mb-1">
                                                        <label className="form-label fw-semibold mb-0">4. Jabatan Sasaran</label>
                                                        <button
                                                            type="button"
                                                            className="btn btn-link btn-sm p-0 text-decoration-none"
                                                            style={{ fontSize: '0.7rem' }}
                                                            onClick={() => setCustomTargetRoleMode((prev) => !prev)}
                                                        >
                                                            {customTargetRoleMode ? 'Mode Pilih Tunggal' : '+ Gabung / Edit Manual'}
                                                        </button>
                                                    </div>
                                                    <SearchableSelect
                                                        options={targetRoleOptions}
                                                        value={
                                                            customTargetRoleMode || (compForm.target_position_name && !targetRoleValuesSet.has(compForm.target_position_name))
                                                                ? '__custom__'
                                                                : compForm.target_position_name
                                                        }
                                                        onChange={(val) => {
                                                            if (val === '__custom__') {
                                                                setCustomTargetRoleMode(true);
                                                                return;
                                                            }
                                                            if (customTargetRoleMode && compForm.target_position_name.trim()) {
                                                                const existingParts = compForm.target_position_name.split(',').map((s) => s.trim()).filter(Boolean);
                                                                if (!existingParts.includes(val)) {
                                                                    setCompForm({
                                                                        ...compForm,
                                                                        target_position_name: [...existingParts, val].join(', '),
                                                                    });
                                                                }
                                                            } else {
                                                                setCustomTargetRoleMode(false);
                                                                setCompForm({ ...compForm, target_position_name: val });
                                                            }
                                                        }}
                                                        placeholder="-- Pilih Jabatan / Rumpun / Lingkup ASN --"
                                                        searchPlaceholder="Cari nama jabatan, rumpun, atau ketik manual..."
                                                    />
                                                    {(customTargetRoleMode || (compForm.target_position_name && !targetRoleValuesSet.has(compForm.target_position_name))) && (
                                                        <input
                                                            type="text"
                                                            className="form-control form-control-sm mt-1"
                                                            placeholder="Ketik manual atau pilih dari daftar di atas untuk digabungkan..."
                                                            value={compForm.target_position_name}
                                                            onChange={(e) => setCompForm({ ...compForm, target_position_name: e.target.value })}
                                                        />
                                                    )}
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">5. Unit Organisasi Pembina (Opsional)</label>
                                                    <SearchableSelect
                                                        options={orgUnitOptions}
                                                        value={compForm.organization_unit}
                                                        onChange={(val) => setCompForm({ ...compForm, organization_unit: val })}
                                                        placeholder="-- Lingkup Instansi / Semua Unit --"
                                                        searchPlaceholder="Cari unit kerja..."
                                                    />
                                                </div>
                                                <div className="row g-2 mb-2">
                                                    <div className="col-6">
                                                        <label className="form-label fw-semibold mb-1">6. Level Minimal</label>
                                                        <select
                                                            className="form-select form-select-sm"
                                                            value={compForm.min_level}
                                                            onChange={(e) => setCompForm({ ...compForm, min_level: Number(e.target.value) })}
                                                        >
                                                            {LEVEL_SCALE_OPTIONS.map((lv) => (
                                                                <option key={lv.value} value={lv.value}>{lv.label}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                    <div className="col-6">
                                                        <label className="form-label fw-semibold mb-1">7. Level Maksimal</label>
                                                        <select
                                                            className="form-select form-select-sm"
                                                            value={compForm.max_level}
                                                            onChange={(e) => setCompForm({ ...compForm, max_level: Number(e.target.value) })}
                                                        >
                                                            {LEVEL_SCALE_OPTIONS.map((lv) => (
                                                                <option key={lv.value} value={lv.value}>{lv.label}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">8. Deskripsi Ringkas</label>
                                                    <textarea
                                                        rows="2"
                                                        className="form-control form-control-sm"
                                                        placeholder="Penjelasan cakupan kompetensi..."
                                                        value={compForm.description}
                                                        onChange={(e) => setCompForm({ ...compForm, description: e.target.value })}
                                                    ></textarea>
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">9. Indikator Perilaku (Opsional)</label>
                                                    <textarea
                                                        rows="2"
                                                        className="form-control form-control-sm"
                                                        placeholder="Misal: Level 3: Mampu menyusun draf regulasi mandiri..."
                                                        value={compForm.indicators}
                                                        onChange={(e) => setCompForm({ ...compForm, indicators: e.target.value })}
                                                    ></textarea>
                                                </div>
                                                <div className="form-check mb-3">
                                                    <input
                                                        type="checkbox"
                                                        className="form-check-input"
                                                        id="isColCheck"
                                                        checked={compForm.is_critical_col}
                                                        onChange={(e) => setCompForm({ ...compForm, is_critical_col: e.target.checked })}
                                                    />
                                                    <label className="form-check-label" htmlFor="isColCheck">
                                                        Masuk <em>Critical Occupational List (COL)</em>
                                                    </label>
                                                </div>
                                                <button type="submit" className="btn btn-primary btn-sm w-100 fw-semibold" disabled={submitting}>
                                                    <i className="fas fa-save me-1"></i>
                                                    {editingCompId ? 'Simpan Perubahan Kompetensi' : 'Simpan Kompetensi'}
                                                </button>
                                            </form>
                                        </div>
                                    </div>
                                </div>

                                <div className="col-lg-8">
                                    <div className="card border-0 shadow-sm">
                                        <div className="card-header bg-white d-flex flex-wrap gap-2 justify-content-between align-items-center">
                                            <span className="fw-semibold">
                                                Daftar Kamus Kompetensi ({compTotalCount} dari {compTotalAll} Kompetensi)
                                            </span>
                                            <div className="d-flex flex-wrap gap-2 ms-auto justify-content-end align-items-center" style={{ maxWidth: '100%' }}>
                                                <select
                                                    className="form-select form-select-sm"
                                                    style={{ width: 'auto', maxWidth: '100%' }}
                                                    value={compFilterCat}
                                                    onChange={(e) => {
                                                        setCompPage(1);
                                                        setCompFilterCat(e.target.value);
                                                    }}
                                                >
                                                    <option value="">Semua Kategori</option>
                                                    {COMPETENCY_CATEGORIES.map((c) => (
                                                        <option key={c.value} value={c.value}>{c.label}</option>
                                                    ))}
                                                </select>
                                                <input
                                                    type="search"
                                                    className="form-control form-control-sm"
                                                    style={{ width: '210px', maxWidth: '100%' }}
                                                    placeholder="Cari kode atau nama..."
                                                    value={compSearch}
                                                    onChange={(e) => {
                                                        setCompPage(1);
                                                        setCompSearch(e.target.value);
                                                    }}
                                                />
                                            </div>
                                        </div>
                                        <div className="card-body p-0">
                                            <div className="table-responsive">
                                                <table className="table table-hover align-middle mb-0 small">
                                                    <thead className="table-light">
                                                        <tr>
                                                            <th style={{ width: '48px' }}>No.</th>
                                                            <th>Kode</th>
                                                            <th>Nama Kompetensi &amp; Deskripsi</th>
                                                            <th>Kategori</th>
                                                            <th>Jabatan Sasaran</th>
                                                            <th>Level</th>
                                                            <th className="text-center">Aksi</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {loadingComp ? (
                                                            <tr><td colSpan="7" className="text-center py-4">Memuat data...</td></tr>
                                                        ) : competencies.length === 0 ? (
                                                            <tr><td colSpan="7" className="text-center py-4 text-muted">Belum ada data kompetensi.</td></tr>
                                                        ) : competencies.map((c, idx) => (
                                                            <tr key={c.id} className={editingCompId === c.id ? 'table-warning' : ''}>
                                                                <td className="text-muted">{((compPage - 1) * compPageSize) + idx + 1}</td>
                                                                <td className="font-monospace fw-semibold">{c.code}</td>
                                                                <td>
                                                                    <div className="fw-semibold">
                                                                        {c.name}{' '}
                                                                        {c.is_critical_col && <span className="badge bg-danger-subtle text-danger ms-1">COL</span>}
                                                                    </div>
                                                                    {c.description && (
                                                                        <div className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                                            {c.description.length > 110 ? `${c.description.slice(0, 110)}...` : c.description}
                                                                        </div>
                                                                    )}
                                                                    {c.organization_unit_name && (
                                                                        <div className="text-primary" style={{ fontSize: '0.7rem' }}>
                                                                            Unit: {c.organization_unit_name}
                                                                        </div>
                                                                    )}
                                                                </td>
                                                                <td><span className="badge bg-light text-dark border">{c.category_display}</span></td>
                                                                <td>{c.target_position_display || c.target_position_name || '-'}</td>
                                                                <td className="text-nowrap">Lv {c.min_level}–{c.max_level}</td>
                                                                <td className="text-end text-nowrap">
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-primary btn-sm me-1"
                                                                        onClick={() => handleStartEditCompetency(c)}
                                                                        title="Edit"
                                                                    >
                                                                        <i className="fas fa-edit"></i>
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-danger btn-sm"
                                                                        onClick={() => handleDeleteCompetency(c.id)}
                                                                        title="Hapus"
                                                                    >
                                                                        <i className="fas fa-trash"></i>
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                        {compTotalCount > 10 && (
                                            <div className="card-footer bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                                <div className="d-flex flex-wrap align-items-center gap-2">
                                                    <span className="text-muted">
                                                        Menampilkan halaman <strong>{compPage}</strong> dari <strong>{Math.max(1, Math.ceil(compTotalCount / compPageSize))}</strong> ({compTotalCount} kompetensi)
                                                    </span>
                                                    <div className="d-flex align-items-center gap-1">
                                                        <span className="text-muted">Baris:</span>
                                                        <select
                                                            className="form-select form-select-sm py-0"
                                                            style={{ width: 'auto', fontSize: '0.75rem' }}
                                                            value={compPageSize}
                                                            onChange={(e) => {
                                                                setCompPage(1);
                                                                setCompPageSize(Number(e.target.value));
                                                            }}
                                                        >
                                                            {[10, 20, 50, 100].map((sz) => (
                                                                <option key={sz} value={sz}>{sz}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                </div>
                                                <div className="btn-group btn-group-sm">
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-secondary"
                                                        disabled={compPage <= 1 || loadingComp}
                                                        onClick={() => setCompPage((p) => Math.max(1, p - 1))}
                                                    >
                                                        <i className="fas fa-chevron-left me-1"></i>Sebelumnya
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-secondary"
                                                        disabled={compPage >= Math.ceil(compTotalCount / compPageSize) || loadingComp}
                                                        onClick={() => setCompPage((p) => p + 1)}
                                                    >
                                                        Berikutnya<i className="fas fa-chevron-right ms-1"></i>
                                                    </button>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* TAB 3: MASTER IKU & RENSTRA */}
                    {activeTab === 'ikus' && (
                        <div>
                            <div className="alert alert-primary bg-primary-subtle border-primary-subtle py-2 px-3 mb-3 small text-dark">
                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                    <div className="fw-bold">
                                        <i className="fas fa-bullseye text-primary me-1"></i>
                                        Panduan Master IKU &amp; Sasaran Strategis (Renstra Setjen DPD RI)
                                    </div>
                                    <button
                                        type="button"
                                        className="btn btn-outline-primary btn-sm py-0 px-2"
                                        style={{ fontSize: '0.74rem' }}
                                        onClick={() => setShowIkuGuide((prev) => !prev)}
                                    >
                                        <i className="fas fa-info-circle me-1"></i>
                                        {showIkuGuide ? 'Sembunyikan Panduan Tingkatan' : 'Lihat Panduan Cascading 2.1–2.3'}
                                    </button>
                                </div>
                                <div className="mt-1" style={{ fontSize: '0.77rem' }}>
                                    Data ini menjadi rujukan otomatis <strong>Pilar 2 (Kode 2.1–2.3)</strong> pada Bagian B IDP Pegawai untuk menyelaraskan pelatihan dengan target kinerja instansi &amp; unit.
                                </div>
                                {showIkuGuide && (
                                    <div className="row g-2 mt-2 pt-2 border-top border-primary-subtle" style={{ fontSize: '0.74rem' }}>
                                        <div className="col-md-4">
                                            <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                                <strong className="text-primary d-block">2.1 Sasaran Strategis (Renstra)</strong>
                                                Target makro tingkat Sekretariat Jenderal DPD RI (5 tahunan / tahunan).
                                            </div>
                                        </div>
                                        <div className="col-md-4">
                                            <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                                <strong className="text-primary d-block">2.2 Sasaran Program</strong>
                                                Penjabaran Renstra pada tingkat Kedeputian / Biro / Pusat / Inspektorat.
                                            </div>
                                        </div>
                                        <div className="col-md-4">
                                            <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                                <strong className="text-primary d-block">2.3 Sasaran Kegiatan / IKU Unit</strong>
                                                Indikator Kinerja Utama (IKU) spesifik pada Bagian / Subbagian / Unit Kerja.
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Ringkasan Tingkatan IKU */}
                            <div className="row g-2 mb-3 small">
                                {IKU_LEVELS.map((lv) => {
                                    const isSelected = ikuLevelFilter === lv.value;
                                    return (
                                        <div key={lv.value} className="col-md-4">
                                            <div
                                                className={`p-2 rounded bg-white border shadow-sm h-100 ${isSelected ? 'border-primary bg-primary-subtle' : ''}`}
                                                style={{ cursor: 'pointer' }}
                                                onClick={() => setIkuLevelFilter((prev) => (prev === lv.value ? '' : lv.value))}
                                                title="Klik untuk memfilter tingkatan ini"
                                            >
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>{lv.label}</div>
                                                <div className="fw-bold text-dark">{ikuLevelCounts[lv.value] || 0} Sasaran / IKU ({ikuYearFilter})</div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>

                            <div className="row g-3">
                                <div className="col-lg-4">
                                    <div className="card border-0 shadow-sm mb-3">
                                        <div className="card-header bg-white fw-semibold">
                                            <i className="fas fa-file-excel text-success me-2"></i>
                                            Impor IKU / Renstra (Excel / CSV)
                                        </div>
                                        <div className="card-body small">
                                            <div className="d-flex flex-wrap gap-2">
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-success btn-sm"
                                                    onClick={() => handleDownloadTemplate('corpu/master/ikus/import-template/', 'template_iku_renstra.xlsx')}
                                                >
                                                    <i className="fas fa-download me-1"></i> Unduh Template
                                                </button>
                                                <label className="btn btn-success btn-sm mb-0">
                                                    <i className="fas fa-upload me-1"></i> Impor File
                                                    <input
                                                        type="file"
                                                        accept=".xlsx,.csv"
                                                        hidden
                                                        onChange={(e) => handleImportFile(e, 'corpu/master/ikus/import-file/', fetchIkus)}
                                                    />
                                                </label>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="card border-0 shadow-sm">
                                        <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center">
                                            <span>
                                                <i className={`fas ${editingIkuId ? 'fa-edit text-warning' : 'fa-plus-circle text-primary'} me-2`}></i>
                                                {editingIkuId ? 'Edit IKU / Sasaran Strategis' : 'Tambah IKU / Sasaran Strategis'}
                                            </span>
                                            {editingIkuId && (
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                    style={{ fontSize: '0.72rem' }}
                                                    onClick={() => {
                                                        setEditingIkuId(null);
                                                        setIkuForm({
                                                            year: ikuYearFilter || defaultIkuYear,
                                                            code: '',
                                                            level: 'KEGIATAN',
                                                            organization_unit: '',
                                                            title: '',
                                                            indicator_name: '',
                                                            target_value: '',
                                                        });
                                                    }}
                                                >
                                                    Batal Edit
                                                </button>
                                            )}
                                        </div>
                                        <div className="card-body small">
                                            {!editingIkuId && (
                                                <div className="mb-3 p-2 rounded bg-light border">
                                                    <div className="text-muted fw-semibold mb-1" style={{ fontSize: '0.71rem' }}>
                                                        Contoh Siap Pakai (Klik untuk memuat ke form):
                                                    </div>
                                                    <div className="d-flex flex-wrap gap-1">
                                                        {IKU_TEMPLATES.map((tpl) => (
                                                            <button
                                                                key={tpl.id}
                                                                type="button"
                                                                className="btn btn-outline-primary btn-sm py-0 px-2"
                                                                style={{ fontSize: '0.7rem' }}
                                                                onClick={() => {
                                                                    setIkuForm((prev) => ({
                                                                        ...prev,
                                                                        year: ikuYearFilter || defaultIkuYear,
                                                                        code: tpl.code,
                                                                        level: tpl.level,
                                                                        title: tpl.title,
                                                                        indicator_name: tpl.indicator_name,
                                                                        target_value: tpl.target_value,
                                                                    }));
                                                                    Toast().fire({ icon: 'info', title: `${tpl.label} dimuat ke form. Silakan sesuaikan.` });
                                                                }}
                                                            >
                                                                <i className="fas fa-magic me-1"></i>{tpl.label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}

                                            <form onSubmit={handleSubmitIku}>
                                                <div className="row g-2 mb-2">
                                                    <div className="col-5">
                                                        <label className="form-label fw-semibold mb-1">Tahun</label>
                                                        <input
                                                            type="number"
                                                            className="form-control form-control-sm"
                                                            value={ikuForm.year}
                                                            onChange={(e) => setIkuForm({ ...ikuForm, year: Number(e.target.value) })}
                                                            required
                                                        />
                                                    </div>
                                                    <div className="col-7">
                                                        <label className="form-label fw-semibold mb-1">Kode IKU</label>
                                                        <input
                                                            type="text"
                                                            className="form-control form-control-sm"
                                                            placeholder="IKU-01"
                                                            value={ikuForm.code}
                                                            onChange={(e) => setIkuForm({ ...ikuForm, code: e.target.value })}
                                                            required
                                                        />
                                                    </div>
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">Tingkatan</label>
                                                    <select
                                                        className="form-select form-select-sm"
                                                        value={ikuForm.level}
                                                        onChange={(e) => setIkuForm({ ...ikuForm, level: e.target.value })}
                                                    >
                                                        {IKU_LEVELS.map((l) => (
                                                            <option key={l.value} value={l.value}>{l.label}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">Unit Organisasi (Opsional)</label>
                                                    <SearchableSelect
                                                        options={orgUnitOptions}
                                                        value={ikuForm.organization_unit}
                                                        onChange={(val) => setIkuForm({ ...ikuForm, organization_unit: val })}
                                                        placeholder="-- Instansi (Setjen DPD RI) --"
                                                        searchPlaceholder="Cari unit kerja..."
                                                    />
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">Sasaran / Program / Kegiatan</label>
                                                    <textarea
                                                        rows="2"
                                                        className="form-control form-control-sm"
                                                        placeholder="Uraian sasaran strategis/program/kegiatan..."
                                                        value={ikuForm.title}
                                                        onChange={(e) => setIkuForm({ ...ikuForm, title: e.target.value })}
                                                        required
                                                    ></textarea>
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">Indikator Kinerja</label>
                                                    <input
                                                        type="text"
                                                        className="form-control form-control-sm"
                                                        placeholder="Misal: Persentase layanan TI memenuhi SLA"
                                                        value={ikuForm.indicator_name}
                                                        onChange={(e) => setIkuForm({ ...ikuForm, indicator_name: e.target.value })}
                                                    />
                                                </div>
                                                <div className="mb-3">
                                                    <label className="form-label fw-semibold mb-1">Target</label>
                                                    <input
                                                        type="text"
                                                        className="form-control form-control-sm"
                                                        placeholder="Misal: 90%"
                                                        value={ikuForm.target_value}
                                                        onChange={(e) => setIkuForm({ ...ikuForm, target_value: e.target.value })}
                                                    />
                                                </div>
                                                <button type="submit" className="btn btn-primary btn-sm w-100 fw-semibold" disabled={submitting}>
                                                    <i className="fas fa-save me-1"></i>
                                                    {editingIkuId ? 'Simpan Perubahan IKU' : 'Simpan IKU'}
                                                </button>
                                            </form>
                                        </div>
                                    </div>
                                </div>

                                <div className="col-lg-8">
                                    <div className="card border-0 shadow-sm">
                                        <div className="card-header bg-white d-flex flex-wrap gap-2 justify-content-between align-items-center">
                                            <span className="fw-semibold">Daftar IKU &amp; Sasaran Strategis ({ikus.length})</span>
                                            <div className="d-flex flex-wrap gap-2 ms-auto justify-content-end align-items-center" style={{ maxWidth: '100%' }}>
                                                <select
                                                    className="form-select form-select-sm"
                                                    style={{ width: 'auto', maxWidth: '100%' }}
                                                    value={ikuLevelFilter}
                                                    onChange={(e) => setIkuLevelFilter(e.target.value)}
                                                >
                                                    <option value="">Semua Tingkatan</option>
                                                    {IKU_LEVELS.map((lv) => (
                                                        <option key={lv.value} value={lv.value}>{lv.label}</option>
                                                    ))}
                                                </select>
                                                <input
                                                    type="number"
                                                    className="form-control form-control-sm"
                                                    style={{ width: '90px' }}
                                                    value={ikuYearFilter}
                                                    onChange={(e) => setIkuYearFilter(e.target.value)}
                                                />
                                                <input
                                                    type="search"
                                                    className="form-control form-control-sm"
                                                    style={{ width: '210px', maxWidth: '100%' }}
                                                    placeholder="Cari kode atau sasaran..."
                                                    value={ikuSearch}
                                                    onChange={(e) => setIkuSearch(e.target.value)}
                                                />
                                            </div>
                                        </div>
                                        <div className="card-body p-0">
                                            <div className="table-responsive">
                                                <table className="table table-hover align-middle mb-0 small">
                                                    <thead className="table-light">
                                                        <tr>
                                                            <th style={{ width: '48px' }}>No.</th>
                                                            <th>Kode</th>
                                                            <th>Tingkatan</th>
                                                            <th>Unit Kerja</th>
                                                            <th>Sasaran &amp; Indikator</th>
                                                            <th>Target</th>
                                                            <th className="text-center">Aksi</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {loadingIku ? (
                                                            <tr><td colSpan="7" className="text-center py-4">Memuat data...</td></tr>
                                                        ) : pagedIkus.length === 0 ? (
                                                            <tr><td colSpan="7" className="text-center py-4 text-muted">Belum ada data IKU untuk tahun {ikuYearFilter}.</td></tr>
                                                        ) : pagedIkus.map((i, idx) => (
                                                            <tr key={i.id} className={editingIkuId === i.id ? 'table-warning' : ''}>
                                                                <td className="text-muted">{((ikuPage - 1) * ikuPageSize) + idx + 1}</td>
                                                                <td className="font-monospace fw-semibold">{i.code}</td>
                                                                <td><span className="badge bg-info-subtle text-info">{i.level}</span></td>
                                                                <td>{i.organization_unit_name || 'Instansi'}</td>
                                                                <td>
                                                                    <div className="fw-semibold">{i.title}</div>
                                                                    {i.indicator_name && (
                                                                        <div className="text-muted" style={{ fontSize: '0.73rem' }}>
                                                                            IKU: {i.indicator_name}
                                                                        </div>
                                                                    )}
                                                                </td>
                                                                <td>{i.target_value || '-'}</td>
                                                                <td className="text-end text-nowrap">
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-primary btn-sm me-1"
                                                                        onClick={() => handleStartEditIku(i)}
                                                                        title="Edit"
                                                                    >
                                                                        <i className="fas fa-edit"></i>
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-danger btn-sm"
                                                                        onClick={() => handleDeleteIku(i.id)}
                                                                        title="Hapus"
                                                                    >
                                                                        <i className="fas fa-trash"></i>
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                        {ikus.length > 10 && (
                                            <div className="card-footer bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                                <div className="d-flex flex-wrap align-items-center gap-2">
                                                    <span className="text-muted">
                                                        Menampilkan halaman <strong>{ikuPage}</strong> dari <strong>{ikuTotalPages}</strong> ({ikus.length} IKU)
                                                    </span>
                                                    <div className="d-flex align-items-center gap-1">
                                                        <span className="text-muted">Baris:</span>
                                                        <select
                                                            className="form-select form-select-sm py-0"
                                                            style={{ width: 'auto', fontSize: '0.75rem' }}
                                                            value={ikuPageSize}
                                                            onChange={(e) => {
                                                                setIkuPage(1);
                                                                setIkuPageSize(Number(e.target.value));
                                                            }}
                                                        >
                                                            {[10, 20, 50, 100].map((sz) => (
                                                                <option key={sz} value={sz}>{sz}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                </div>
                                                <div className="btn-group btn-group-sm">
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-secondary"
                                                        disabled={ikuPage <= 1 || loadingIku}
                                                        onClick={() => setIkuPage((p) => Math.max(1, p - 1))}
                                                    >
                                                        <i className="fas fa-chevron-left me-1"></i>Sebelumnya
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-secondary"
                                                        disabled={ikuPage >= ikuTotalPages || loadingIku}
                                                        onClick={() => setIkuPage((p) => p + 1)}
                                                    >
                                                        Berikutnya<i className="fas fa-chevron-right ms-1"></i>
                                                    </button>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* TAB 4: MASTER RUMPUN & PEMETAAN SKJ JABATAN */}
                    {activeTab === 'job-standards' && (
                        <div>
                            {/* Panduan Pengisian Master Rumpun & SKJ */}
                            <div className="alert alert-primary bg-primary-subtle border-primary-subtle py-2 px-3 mb-3 small text-dark">
                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                    <div className="fw-bold">
                                        <i className="fas fa-layer-group text-primary me-1"></i>
                                        Panduan Master Rumpun &amp; Pemetaan SKJ Jabatan (Persesjen 5/2023)
                                    </div>
                                    <button
                                        type="button"
                                        className="btn btn-outline-primary btn-sm py-0 px-2"
                                        style={{ fontSize: '0.74rem' }}
                                        onClick={() => setShowJobGuide((prev) => !prev)}
                                    >
                                        <i className="fas fa-info-circle me-1"></i>
                                        {showJobGuide ? 'Sembunyikan Panduan Kolom' : 'Lihat Panduan Kolom & Dampak ke IDP'}
                                    </button>
                                </div>
                                <div className="mt-1" style={{ fontSize: '0.77rem' }}>
                                    Kelola seluruh jabatan Setjen DPD RI ke dalam <strong>7 Rumpun Kepakaran Resmi</strong> beserta target level SKJ (<code>M.01–M.08, SK.01, T.01–T.06</code>). Data ini otomatis mengisi dropdown Rumpun di Tab <strong>Corpu Governance</strong> serta menjadi acuan <strong>Bagian A IDP &amp; Rekomendasi Manta AI</strong>.
                                </div>
                                {showJobGuide && (
                                    <div className="row g-2 mt-2 pt-2 border-top border-primary-subtle" style={{ fontSize: '0.74rem' }}>
                                        <div className="col-md-4">
                                            <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                                <strong className="text-primary d-block">1. Nama Jabatan &amp; Rumpun</strong>
                                                Harus sesuai nama jabatan resmi di Peta Jabatan/SIMANTAP agar sistem mencocokkan SKJ pegawai secara otomatis.
                                            </div>
                                        </div>
                                        <div className="col-md-4">
                                            <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                                <strong className="text-primary d-block">2. Kode, Regulasi, &amp; Ikhtisar</strong>
                                                Kode jabatan/lampiran (mis. <code>206</code> atau <code>JF-AK-02</code>) dan ringkasan tugas pokok sebagai konteks pembelajaran.
                                            </div>
                                        </div>
                                        <div className="col-md-4">
                                            <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                                <strong className="text-primary d-block">3. Indikator SKJ &amp; Pelatihan</strong>
                                                Gunakan tombol <em>Isi 15 Indikator Standar Rumpun</em> untuk mengisi target level 1–5 otomatis beserta persyaratan pelatihan jabatan.
                                            </div>
                                        </div>
                                    </div>
                                )}
                            </div>

                            {/* Ringkasan Distribusi 7 Rumpun */}
                            {jobGroupSummary.length > 0 && (
                                <div className="row g-2 mb-3 small">
                                    {jobGroupSummary.map((gs) => {
                                        const isSelected = jobGroupFilter === gs.job_group;
                                        return (
                                            <div key={gs.job_group || 'none'} className="col-6 col-md-4 col-xl-3">
                                                <div
                                                    className={`p-2 rounded bg-white border shadow-sm h-100 ${isSelected ? 'border-primary bg-primary-subtle' : ''}`}
                                                    style={{ cursor: 'pointer' }}
                                                    onClick={() => {
                                                        setJobPage(1);
                                                        setJobGroupFilter((prev) => (prev === gs.job_group ? '' : gs.job_group));
                                                    }}
                                                    title="Klik untuk memfilter tabel berdasarkan rumpun ini"
                                                >
                                                    <div className="text-muted text-truncate" style={{ fontSize: '0.69rem' }} title={gs.job_group}>
                                                        {gs.job_group || 'Belum Dikelompokkan'}
                                                    </div>
                                                    <div className="fw-bold text-dark">{gs.total} Jabatan</div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                            <div className="row g-3">
                                <div className="col-lg-4">
                                    <div className="card border-0 shadow-sm">
                                        <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center">
                                            <span>
                                                <i className={`fas ${editingJobId ? 'fa-edit text-warning' : 'fa-plus-circle text-primary'} me-2`}></i>
                                                {editingJobId ? 'Edit Pemetaan Jabatan & Rumpun' : 'Tambah Pemetaan Jabatan'}
                                            </span>
                                            {editingJobId && (
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                    style={{ fontSize: '0.72rem' }}
                                                    onClick={() => {
                                                        setEditingJobId(null);
                                                        setJobForm(EMPTY_JOB_FORM);
                                                        setCustomJobGroupMode(false);
                                                        setShowJobCompetencyEditor(false);
                                                    }}
                                                >
                                                    Batal Edit
                                                </button>
                                            )}
                                        </div>
                                        <div className="card-body small">
                                            {!editingJobId && (
                                                <div className="mb-3 p-2 rounded bg-light border">
                                                    <div className="text-muted fw-semibold mb-1" style={{ fontSize: '0.71rem' }}>
                                                        Contoh Siap Pakai (Klik untuk memuat ke form):
                                                    </div>
                                                    <div className="d-flex flex-wrap gap-1">
                                                        {JOB_TEMPLATES.map((tpl) => (
                                                            <button
                                                                key={tpl.id}
                                                                type="button"
                                                                className="btn btn-outline-primary btn-sm py-0 px-2"
                                                                style={{ fontSize: '0.7rem' }}
                                                                onClick={() => {
                                                                    setCustomJobGroupMode(false);
                                                                    setShowJobCompetencyEditor(true);
                                                                    setJobForm({
                                                                        ...EMPTY_JOB_FORM,
                                                                        job_title: tpl.job_title,
                                                                        job_group: tpl.job_group,
                                                                        job_code: tpl.job_code,
                                                                        summary: tpl.summary,
                                                                        required_trainings: tpl.required_trainings,
                                                                        competency_levels: buildDefaultSkjIndicators(tpl.job_title, tpl.job_group),
                                                                    });
                                                                    Toast().fire({ icon: 'info', title: `${tpl.label} & 15 indikator SKJ dimuat.` });
                                                                }}
                                                            >
                                                                <i className="fas fa-magic me-1"></i>{tpl.label}
                                                            </button>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}

                                            <form onSubmit={handleSubmitJobStandard}>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">1. Nama Jabatan Resmi</label>
                                                    <input
                                                        type="text"
                                                        className="form-control form-control-sm"
                                                        placeholder="Misal: Analis Kebijakan Ahli Muda"
                                                        value={jobForm.job_title}
                                                        onChange={(e) => setJobForm({ ...jobForm, job_title: e.target.value })}
                                                        required
                                                    />
                                                    <div className="text-muted mt-1" style={{ fontSize: '0.69rem' }}>
                                                        Gunakan nama jabatan persis seperti di SIMANTAP/Peta Jabatan.
                                                    </div>
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">2. Rumpun Kepakaran</label>
                                                    <SearchableSelect
                                                        options={rumpunOptions}
                                                        value={customJobGroupMode ? '__custom__' : jobForm.job_group}
                                                        onChange={(val) => {
                                                            if (val === '__custom__') {
                                                                setCustomJobGroupMode(true);
                                                                setJobForm({ ...jobForm, job_group: '' });
                                                            } else {
                                                                setCustomJobGroupMode(false);
                                                                setJobForm({ ...jobForm, job_group: val });
                                                            }
                                                        }}
                                                        placeholder="-- Pilih Rumpun Kepakaran --"
                                                        searchPlaceholder="Cari rumpun kepakaran..."
                                                    />
                                                    {customJobGroupMode && (
                                                        <input
                                                            type="text"
                                                            className="form-control form-control-sm mt-1"
                                                            placeholder="Ketik nama rumpun baru..."
                                                            value={jobForm.job_group}
                                                            onChange={(e) => setJobForm({ ...jobForm, job_group: e.target.value })}
                                                            autoFocus
                                                        />
                                                    )}
                                                </div>
                                                <div className="row g-2 mb-2">
                                                    <div className="col-5">
                                                        <label className="form-label fw-semibold mb-1">3. Kode Jabatan</label>
                                                        <input
                                                            type="text"
                                                            className="form-control form-control-sm"
                                                            placeholder="Misal: JF-AK-02"
                                                            value={jobForm.job_code}
                                                            onChange={(e) => setJobForm({ ...jobForm, job_code: e.target.value })}
                                                        />
                                                    </div>
                                                    <div className="col-7">
                                                        <label className="form-label fw-semibold mb-1">4. Regulasi Acuan</label>
                                                        <input
                                                            type="text"
                                                            className="form-control form-control-sm"
                                                            value={jobForm.source_regulation}
                                                            onChange={(e) => setJobForm({ ...jobForm, source_regulation: e.target.value })}
                                                        />
                                                    </div>
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">5. Ikhtisar Jabatan (Opsional)</label>
                                                    <textarea
                                                        rows="2"
                                                        className="form-control form-control-sm"
                                                        placeholder="Ringkasan tugas pokok jabatan yang akan tampil sebagai acuan di Bagian A IDP..."
                                                        value={jobForm.summary}
                                                        onChange={(e) => setJobForm({ ...jobForm, summary: e.target.value })}
                                                    ></textarea>
                                                </div>

                                                {/* 6. Target Level SKJ & Persyaratan Pelatihan */}
                                                <div className="border rounded p-2 bg-light mb-3">
                                                    <div className="d-flex justify-content-between align-items-center">
                                                        <span className="fw-semibold" style={{ fontSize: '0.75rem' }}>
                                                            6. Indikator SKJ ({(jobForm.competency_levels || []).length}) &amp; Pelatihan
                                                        </span>
                                                        <button
                                                            type="button"
                                                            className="btn btn-link btn-sm p-0 text-decoration-none"
                                                            style={{ fontSize: '0.72rem' }}
                                                            onClick={() => setShowJobCompetencyEditor((prev) => !prev)}
                                                        >
                                                            {showJobCompetencyEditor ? 'Tutup Editor' : 'Kelola Indikator'}
                                                        </button>
                                                    </div>
                                                    {showJobCompetencyEditor && (
                                                        <div className="mt-2 pt-2 border-top">
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-success btn-sm w-100 mb-2"
                                                                style={{ fontSize: '0.72rem' }}
                                                                onClick={() => {
                                                                    setJobForm((prev) => ({
                                                                        ...prev,
                                                                        competency_levels: buildDefaultSkjIndicators(prev.job_title, prev.job_group),
                                                                    }));
                                                                    Toast().fire({ icon: 'success', title: '15 indikator standar SKJ diisi otomatis sesuai rumpun & jenjang.' });
                                                                }}
                                                            >
                                                                <i className="fas fa-bolt me-1"></i>
                                                                Isi 15 Indikator Standar Rumpun Otomatis
                                                            </button>
                                                            {(jobForm.competency_levels || []).length > 0 && (
                                                                <div className="bg-white border rounded p-1 mb-2" style={{ maxHeight: '180px', overflowY: 'auto' }}>
                                                                    {jobForm.competency_levels.map((cl, idx) => (
                                                                        <div key={`${cl.code}-${idx}`} className="d-flex align-items-center justify-content-between gap-1 py-1 px-1 border-bottom" style={{ fontSize: '0.71rem' }}>
                                                                            <div className="text-truncate" title={`${cl.code} ${cl.name}`}>
                                                                                <strong className="text-primary">{cl.code}</strong> {cl.name}
                                                                            </div>
                                                                            <select
                                                                                className="form-select form-select-sm py-0 px-1"
                                                                                style={{ width: '66px', fontSize: '0.7rem' }}
                                                                                value={cl.level}
                                                                                onChange={(e) => {
                                                                                    const lvl = Number(e.target.value);
                                                                                    setJobForm((prev) => ({
                                                                                        ...prev,
                                                                                        competency_levels: prev.competency_levels.map((item, i) => (i === idx ? { ...item, level: lvl } : item)),
                                                                                    }));
                                                                                }}
                                                                            >
                                                                                {[1, 2, 3, 4, 5].map((lv) => (
                                                                                    <option key={lv} value={lv}>Lv {lv}</option>
                                                                                ))}
                                                                            </select>
                                                                        </div>
                                                                    ))}
                                                                </div>
                                                            )}
                                                            <div className="mb-1">
                                                                <input
                                                                    type="text"
                                                                    className="form-control form-control-sm bg-white mb-1"
                                                                    placeholder="Pelatihan Manajerial (opsional)..."
                                                                    value={jobForm.required_trainings?.manajerial || ''}
                                                                    onChange={(e) => setJobForm((prev) => ({
                                                                        ...prev,
                                                                        required_trainings: { ...prev.required_trainings, manajerial: e.target.value },
                                                                    }))}
                                                                />
                                                                <input
                                                                    type="text"
                                                                    className="form-control form-control-sm bg-white mb-1"
                                                                    placeholder="Pelatihan Teknis (opsional)..."
                                                                    value={jobForm.required_trainings?.teknis || ''}
                                                                    onChange={(e) => setJobForm((prev) => ({
                                                                        ...prev,
                                                                        required_trainings: { ...prev.required_trainings, teknis: e.target.value },
                                                                    }))}
                                                                />
                                                                <input
                                                                    type="text"
                                                                    className="form-control form-control-sm bg-white"
                                                                    placeholder="Pelatihan Fungsional (opsional)..."
                                                                    value={jobForm.required_trainings?.fungsional || ''}
                                                                    onChange={(e) => setJobForm((prev) => ({
                                                                        ...prev,
                                                                        required_trainings: { ...prev.required_trainings, fungsional: e.target.value },
                                                                    }))}
                                                                />
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>

                                                <div className="form-check mb-3">
                                                    <input
                                                        type="checkbox"
                                                        className="form-check-input"
                                                        id="jobActiveCheck"
                                                        checked={jobForm.is_active}
                                                        onChange={(e) => setJobForm({ ...jobForm, is_active: e.target.checked })}
                                                    />
                                                    <label className="form-check-label" htmlFor="jobActiveCheck">
                                                        Aktif sebagai acuan SKJ &amp; Rumpun
                                                    </label>
                                                </div>
                                                <button type="submit" className="btn btn-primary btn-sm w-100 fw-semibold" disabled={submitting}>
                                                    <i className="fas fa-save me-1"></i>
                                                    {editingJobId ? 'Simpan Perubahan Jabatan' : 'Simpan Pemetaan Jabatan'}
                                                </button>
                                            </form>
                                        </div>
                                    </div>
                                </div>

                                <div className="col-lg-8">
                                    <div className="card border-0 shadow-sm">
                                        <div className="card-header bg-white d-flex flex-wrap gap-2 justify-content-between align-items-center">
                                            <span className="fw-semibold">
                                                Daftar Jabatan &amp; Pengelompokan Rumpun ({jobTotalCount} dari {jobTotalAll} SKJ)
                                            </span>
                                            <div className="d-flex flex-wrap gap-2 ms-auto justify-content-end align-items-center" style={{ maxWidth: '100%' }}>
                                                <select
                                                    className="form-select form-select-sm"
                                                    style={{ width: 'auto', maxWidth: '100%' }}
                                                    value={jobGroupFilter}
                                                    onChange={(e) => {
                                                        setJobPage(1);
                                                        setJobGroupFilter(e.target.value);
                                                    }}
                                                >
                                                    <option value="">Semua Rumpun Kepakaran</option>
                                                    {Array.from(rumpunValuesSet).map((g) => (
                                                        <option key={g} value={g}>{g}</option>
                                                    ))}
                                                </select>
                                                <input
                                                    type="search"
                                                    className="form-control form-control-sm"
                                                    style={{ width: '230px', maxWidth: '100%' }}
                                                    placeholder="Cari nama atau kode jabatan..."
                                                    value={jobSearch}
                                                    onChange={(e) => {
                                                        setJobPage(1);
                                                        setJobSearch(e.target.value);
                                                    }}
                                                />
                                            </div>
                                        </div>
                                        <div className="card-body p-0">
                                            <div className="table-responsive">
                                                <table className="table table-hover align-middle mb-0 small">
                                                    <thead className="table-light">
                                                        <tr>
                                                            <th style={{ width: '52px' }}>No.</th>
                                                            <th>Nama Jabatan</th>
                                                            <th style={{ minWidth: '240px' }}>Rumpun Kepakaran (Ubah Cepat)</th>
                                                            <th>Kompetensi SKJ</th>
                                                            <th>Status</th>
                                                            <th className="text-center">Aksi</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {loadingJobStandards ? (
                                                            <tr><td colSpan="6" className="text-center py-4">Memuat data...</td></tr>
                                                        ) : jobStandards.length === 0 ? (
                                                            <tr><td colSpan="6" className="text-center py-4 text-muted">Belum ada pemetaan SKJ jabatan yang sesuai filter.</td></tr>
                                                        ) : jobStandards.map((item, idx) => (
                                                            <tr key={item.id} className={editingJobId === item.id ? 'table-warning' : ''}>
                                                                <td className="text-muted">{((jobPage - 1) * jobPageSize) + idx + 1}</td>
                                                                <td>
                                                                    <div className="fw-semibold">{item.job_title}</div>
                                                                    {item.job_code && (
                                                                        <div className="text-muted font-monospace" style={{ fontSize: '0.72rem' }}>
                                                                            {item.job_code}
                                                                        </div>
                                                                    )}
                                                                </td>
                                                                <td>
                                                                    <SearchableSelect
                                                                        options={rumpunOptions}
                                                                        value={item.job_group || ''}
                                                                        onChange={(val) => handleInlineJobGroupChange(item, val)}
                                                                        placeholder="-- Belum Dikelompokkan --"
                                                                        searchPlaceholder="Pilih rumpun..."
                                                                    />
                                                                </td>
                                                                <td>
                                                                    <button
                                                                        type="button"
                                                                        className="badge bg-primary-subtle text-primary border border-primary-subtle"
                                                                        style={{ cursor: 'pointer' }}
                                                                        title="Klik untuk melihat / mengubah 15 indikator SKJ jabatan ini"
                                                                        onClick={() => handleStartEditJobStandard(item, true)}
                                                                    >
                                                                        {(item.competency_levels || []).length} Indikator
                                                                    </button>
                                                                </td>
                                                                <td>
                                                                    <span className={`badge ${item.is_active ? 'bg-success-subtle text-success' : 'bg-secondary-subtle text-dark'}`}>
                                                                        {item.is_active ? 'Aktif' : 'Nonaktif'}
                                                                    </span>
                                                                </td>
                                                                <td className="text-end text-nowrap">
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-primary btn-sm me-1"
                                                                        onClick={() => handleStartEditJobStandard(item, false)}
                                                                        title="Edit Detail Jabatan"
                                                                    >
                                                                        <i className="fas fa-edit"></i>
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-danger btn-sm"
                                                                        onClick={() => handleDeleteJobStandard(item.id)}
                                                                        title="Hapus"
                                                                    >
                                                                        <i className="fas fa-trash"></i>
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        </div>
                                        {jobTotalCount > 10 && (
                                            <div className="card-footer bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                                <div className="d-flex flex-wrap align-items-center gap-2">
                                                    <span className="text-muted">
                                                        Menampilkan halaman <strong>{jobPage}</strong> dari <strong>{Math.max(1, Math.ceil(jobTotalCount / jobPageSize))}</strong> ({jobTotalCount} jabatan)
                                                    </span>
                                                    <div className="d-flex align-items-center gap-1">
                                                        <span className="text-muted">Baris:</span>
                                                        <select
                                                            className="form-select form-select-sm py-0"
                                                            style={{ width: 'auto', fontSize: '0.75rem' }}
                                                            value={jobPageSize}
                                                            onChange={(e) => {
                                                                setJobPage(1);
                                                                setJobPageSize(Number(e.target.value));
                                                            }}
                                                        >
                                                            {[10, 20, 50, 100].map((sz) => (
                                                                <option key={sz} value={sz}>{sz}</option>
                                                            ))}
                                                        </select>
                                                    </div>
                                                </div>
                                                <div className="btn-group btn-group-sm">
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-secondary"
                                                        disabled={jobPage <= 1 || loadingJobStandards}
                                                        onClick={() => setJobPage((p) => Math.max(1, p - 1))}
                                                    >
                                                        <i className="fas fa-chevron-left me-1"></i>Sebelumnya
                                                    </button>
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-secondary"
                                                        disabled={jobPage >= Math.ceil(jobTotalCount / jobPageSize) || loadingJobStandards}
                                                        onClick={() => setJobPage((p) => p + 1)}
                                                    >
                                                        Berikutnya<i className="fas fa-chevron-right ms-1"></i>
                                                    </button>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </main>
            <Footer />
        </div>
    );
}

export default React.memo(CorpuGovernanceAdmin);
