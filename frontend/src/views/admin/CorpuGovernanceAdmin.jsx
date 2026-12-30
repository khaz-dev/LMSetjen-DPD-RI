import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import AdminHeader from '../partials/AdminHeader';
import Footer from '../partials/Footer';
import api from '../../utils/useAxios';
import Toast from '../plugin/Toast';
import { confirmAction } from '../../utils/confirmDialog';
import SearchableSelect from '../../components/Common/SearchableSelect';
import { RUMPUN_JABATAN_EXAMPLES } from '../../data/idpRumpunExamples';
import {
    parsePriorityPoints,
    splitPriorityTextToEditor,
    rebuildPriorityDirection,
} from '../../utils/priorityPoints';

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
    recommended_courses: [],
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

const VALID_GOVERNANCE_TABS = new Set(['governance', 'competencies', 'ikus', 'job-standards', 'idp-periods']);

function AutoResizeTextarea({ value, onChange, className = 'form-control form-control-sm', minRows = 2, style, ...props }) {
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
            value={value}
            onChange={(e) => {
                e.target.style.height = 'auto';
                e.target.style.height = `${e.target.scrollHeight}px`;
                onChange?.(e);
            }}
            className={className}
            style={{ overflowY: 'hidden', resize: 'none', ...style }}
            {...props}
        />
    );
}

function CorpuGovernanceAdmin() {
    const defaultIkuYear = Math.max(2027, new Date().getFullYear());
    const [searchParams, setSearchParams] = useSearchParams();
    const initialTabParam = searchParams.get('tab');
    const [activeTab, setActiveTab] = useState(
        VALID_GOVERNANCE_TABS.has(initialTabParam) ? initialTabParam : 'governance'
    );

    useEffect(() => {
        const paramTab = searchParams.get('tab');
        if (VALID_GOVERNANCE_TABS.has(paramTab) && paramTab !== activeTab) {
            setActiveTab(paramTab);
        }
    }, [searchParams, activeTab]);

    const handleSelectTab = (tabKey, e) => {
        setActiveTab(tabKey);
        setSearchParams({ tab: tabKey }, { replace: true });
        if (e?.currentTarget) {
            e.currentTarget.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
        }
    };

    // Lookup options
    const [lookupUsers, setLookupUsers] = useState([]);
    const [orgUnits, setOrgUnits] = useState([]);
    const [lookupJobGroups, setLookupJobGroups] = useState([]);
    const [lookupJobTitles, setLookupJobTitles] = useState([]);
    const [lookupCourses, setLookupCourses] = useState([]);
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
    const [ikuParentCandidates, setIkuParentCandidates] = useState([]);
    const [importResultModal, setImportResultModal] = useState(null);

    // Tab 5: Siklus Periode IDP Tahunan
    const [idpPeriods, setIdpPeriods] = useState([]);
    const [hcdpPeriods, setHcdpPeriods] = useState([]);
    const [loadingIdpPeriods, setLoadingIdpPeriods] = useState(false);
    const [editingIdpPeriodId, setEditingIdpPeriodId] = useState(null);
    const [sendingIdpReminderId, setSendingIdpReminderId] = useState(null);
    const [reminderPreviewModal, setReminderPreviewModal] = useState(null);
    const [priorityEditorMode, setPriorityEditorMode] = useState('points');
    const [idpPeriodForm, setIdpPeriodForm] = useState({
        year: new Date().getFullYear(),
        title: `Siklus IDP ASN Setjen DPD RI Tahun ${new Date().getFullYear()}`,
        hcdp_period: '',
        priority_direction: '',
        submission_start: '',
        submission_end: '',
        is_active: true,
    });
    const [loadingIku, setLoadingIku] = useState(false);
    const [ikuYearFilter, setIkuYearFilter] = useState(defaultIkuYear);
    const [ikuLevelFilter, setIkuLevelFilter] = useState('');
    const [ikuUnitFilter, setIkuUnitFilter] = useState('');
    const [ikuSearch, setIkuSearch] = useState('');
    const [ikuPage, setIkuPage] = useState(1);
    const [ikuPageSize, setIkuPageSize] = useState(20);
    const [showIkuGuide, setShowIkuGuide] = useState(false);
    const [ikuForm, setIkuForm] = useState({
        year: defaultIkuYear,
        code: '',
        level: 'KEGIATAN',
        organization_unit: '',
        parent_iku: '',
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
    const [rumpunsList, setRumpunsList] = useState([]);
    const [loadingRumpuns, setLoadingRumpuns] = useState(false);
    const [showRumpunManager, setShowRumpunManager] = useState(false);
    const [rumpunForm, setRumpunForm] = useState({ code: '', name: '', description: '', display_order: 8, is_active: true });
    const [editingRumpunId, setEditingRumpunId] = useState(null);
    const [selectedJobIds, setSelectedJobIds] = useState([]);
    const [bulkTargetRumpun, setBulkTargetRumpun] = useState('');
    const [unmappedSimantap, setUnmappedSimantap] = useState({ total_unmapped: 0, items: [] });
    const [showUnmappedSimantap, setShowUnmappedSimantap] = useState(false);
    const tabsScrollRef = useRef(null);
    const [canScrollTabsLeft, setCanScrollTabsLeft] = useState(false);
    const [canScrollTabsRight, setCanScrollTabsRight] = useState(false);

    const updateTabScrollButtons = useCallback(() => {
        const el = tabsScrollRef.current;
        if (!el) return;
        setCanScrollTabsLeft(el.scrollLeft > 4);
        setCanScrollTabsRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    }, []);

    useEffect(() => {
        updateTabScrollButtons();
        window.addEventListener('resize', updateTabScrollButtons);
        return () => window.removeEventListener('resize', updateTabScrollButtons);
    }, [updateTabScrollButtons, activeTab]);

    const scrollTabsBy = (delta) => {
        const el = tabsScrollRef.current;
        if (!el) return;
        el.scrollBy({ left: delta, behavior: 'smooth' });
    };

    const [submitting, setSubmitting] = useState(false);

    const fetchLookups = useCallback(async (q = '') => {
        try {
            const res = await api.get(`corpu/lookup-options/?q=${encodeURIComponent(q)}`);
            setLookupUsers(res.data?.users || []);
            setOrgUnits(res.data?.organization_units || []);
            setLookupJobGroups(res.data?.job_groups || []);
            setLookupJobTitles(res.data?.job_titles || []);
            setLookupCourses(res.data?.courses || []);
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
            if (ikuUnitFilter) params.append('organization_unit', ikuUnitFilter);
            if (ikuSearch) params.append('q', ikuSearch);
            const res = await api.get(`corpu/master/ikus/?${params.toString()}`);
            setIkus(Array.isArray(res.data) ? res.data : (res.data?.results || []));
            setIkuPage(1);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memuat data IKU & Renstra' });
        } finally {
            setLoadingIku(false);
        }
    }, [ikuYearFilter, ikuLevelFilter, ikuUnitFilter, ikuSearch]);

    const fetchIkuParentCandidates = useCallback(async (targetYear) => {
        try {
            const params = new URLSearchParams();
            if (targetYear) params.append('year', targetYear);
            const res = await api.get(`corpu/master/ikus/?${params.toString()}`);
            setIkuParentCandidates(Array.isArray(res.data) ? res.data : (res.data?.results || []));
        } catch {
            // silent fallback
        }
    }, []);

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

    const fetchRumpuns = useCallback(async () => {
        setLoadingRumpuns(true);
        try {
            const res = await api.get('corpu/master/rumpuns/');
            const rows = Array.isArray(res.data) ? res.data : (res.data?.results || []);
            setRumpunsList(rows);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memuat Master Rumpun' });
        } finally {
            setLoadingRumpuns(false);
        }
    }, []);

    useEffect(() => {
        fetchLookups();
        fetchRoles();
        fetchRumpuns();
    }, [fetchLookups, fetchRoles, fetchRumpuns]);

    const fetchUnmappedSimantap = useCallback(async () => {
        try {
            const res = await api.get('corpu/master/job-standards/unmapped-simantap/');
            setUnmappedSimantap({
                total_unmapped: res.data?.total_unmapped || 0,
                items: res.data?.items || [],
            });
        } catch {
            // silent fallback
        }
    }, []);

    const fetchIdpPeriods = useCallback(async () => {
        setLoadingIdpPeriods(true);
        try {
            const [idpRes, hcdpRes] = await Promise.all([
                api.get('corpu/idp/periods/'),
                api.get('corpu/hcdp/periods/'),
            ]);
            const idpRows = Array.isArray(idpRes.data) ? idpRes.data : (idpRes.data?.results || []);
            const hcdpRows = Array.isArray(hcdpRes.data) ? hcdpRes.data : (hcdpRes.data?.results || []);
            setIdpPeriods(idpRows);
            setHcdpPeriods(hcdpRows);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memuat data Siklus Periode IDP' });
        } finally {
            setLoadingIdpPeriods(false);
        }
    }, []);

    useEffect(() => {
        if (activeTab === 'competencies') fetchCompetencies();
        if (activeTab === 'ikus') {
            fetchIkus();
            fetchIkuParentCandidates(ikuForm.year || ikuYearFilter);
        }
        if (activeTab === 'job-standards') {
            fetchJobStandards();
            fetchRumpuns();
            fetchUnmappedSimantap();
        }
        if (activeTab === 'idp-periods') {
            fetchIdpPeriods();
        }
    }, [activeTab, fetchCompetencies, fetchIkus, fetchIkuParentCandidates, ikuForm.year, ikuYearFilter, fetchJobStandards, fetchRumpuns, fetchUnmappedSimantap, fetchIdpPeriods]);

    const rumpunOptions = useMemo(() => {
        const set = new Set(
            rumpunsList.length > 0
                ? rumpunsList.filter((r) => r.is_active).map((r) => r.name.trim())
                : RUMPUN_JABATAN_EXAMPLES.map((r) => r.label)
        );
        lookupJobGroups.forEach((g) => {
            if (g && g.trim()) set.add(g.trim());
        });
        rolesList.forEach((r) => {
            if (r.expertise_field && r.expertise_field.trim()) set.add(r.expertise_field.trim());
        });
        const opts = Array.from(set).map((lbl) => ({ value: lbl, label: lbl }));
        opts.push({ value: '__custom__', label: '+ Ketik Rumpun Khusus (Manual)' });
        return opts;
    }, [rumpunsList, lookupJobGroups, rolesList]);

    const rumpunValuesSet = useMemo(() => {
        const s = new Set(
            rumpunsList.length > 0
                ? rumpunsList.filter((r) => r.is_active).map((r) => r.name.trim())
                : RUMPUN_JABATAN_EXAMPLES.map((r) => r.label)
        );
        lookupJobGroups.forEach((g) => {
            if (g && g.trim()) s.add(g.trim());
        });
        return s;
    }, [rumpunsList, lookupJobGroups]);

    const { targetRoleOptions, knownMultiCommaTargets } = useMemo(() => {
        const commonScopes = [
            'Seluruh ASN Setjen DPD RI',
            'Seluruh Jabatan ASN Setjen DPD RI (JPT, Administrator, Pengawas, JF, & Pelaksana)',
            'Pejabat Pengawas, Pejabat Administrator, JPT Pratama, Talent Pool',
            'JF Ahli Pertama / Muda / Madya / Utama',
        ];
        const ordered = [];
        const seen = new Set();
        const multiComma = [];
        const addOpt = (val, label) => {
            const v = (val || '').trim();
            if (!v || seen.has(v)) return;
            seen.add(v);
            if (v.includes(',')) multiComma.push(v);
            ordered.push({ value: v, label: label || v });
        };
        commonScopes.forEach((s) => addOpt(s, `[Umum] ${s}`));
        if (rumpunsList.length > 0) {
            rumpunsList.filter((r) => r.is_active).forEach((r) => addOpt(r.name, `[Rumpun] ${r.name}`));
        } else {
            RUMPUN_JABATAN_EXAMPLES.forEach((r) => addOpt(r.label, `[Rumpun] ${r.label}`));
        }
        lookupJobGroups.forEach((g) => addOpt(g, `[Rumpun] ${g}`));
        lookupJobTitles.forEach((jt) => addOpt(jt, jt));
        ordered.push({ value: '__custom__', label: '+ Ketik Jabatan Sasaran Manual...' });
        return { targetRoleOptions: ordered, knownMultiCommaTargets: multiComma };
    }, [rumpunsList, lookupJobGroups, lookupJobTitles]);

    const parseTargetTags = useCallback((raw) => {
        let rest = (raw || '').trim();
        if (!rest) return [];
        const tags = [];
        const sortedKnown = [...knownMultiCommaTargets].sort((a, b) => b.length - a.length);
        sortedKnown.forEach((known) => {
            const idx = rest.toLowerCase().indexOf(known.toLowerCase());
            if (idx !== -1) {
                tags.push(known);
                rest = `${rest.slice(0, idx)};${rest.slice(idx + known.length)}`;
            }
        });
        rest.split(/[;,]+/).forEach((part) => {
            const p = part.trim();
            if (p && !tags.includes(p)) tags.push(p);
        });
        return tags;
    }, [knownMultiCommaTargets]);

    const selectedTargetTags = useMemo(
        () => parseTargetTags(compForm.target_position_name),
        [compForm.target_position_name, parseTargetTags]
    );

    const setTargetTags = (tags) => {
        const clean = Array.from(new Set(tags.map((t) => (t || '').trim()).filter(Boolean)));
        setCompForm((prev) => ({ ...prev, target_position_name: clean.join('; ') }));
    };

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
        const matchedRumpunIds = rumpunsList
            .filter((r) => selectedTargetTags.some((t) => t.toLowerCase() === r.name.trim().toLowerCase()))
            .map((r) => r.id);
        const payload = {
            ...compForm,
            organization_unit: compForm.organization_unit || null,
            target_rumpuns: matchedRumpunIds,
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
        if (!ikuForm.organization_unit) {
            Toast().fire({ icon: 'warning', title: 'Unit Organisasi wajib dipilih' });
            return;
        }
        if (ikuForm.level !== 'STRATEGIS' && !ikuForm.parent_iku) {
            Toast().fire({
                icon: 'warning',
                title: ikuForm.level === 'PROGRAM'
                    ? 'Induk Sasaran Strategis wajib dipilih untuk Sasaran Program'
                    : 'Induk Sasaran Program wajib dipilih untuk Sasaran Kegiatan / IKU Unit Kerja',
            });
            return;
        }
        setSubmitting(true);
        const payload = {
            ...ikuForm,
            organization_unit: ikuForm.organization_unit || null,
            parent_iku: ikuForm.level === 'STRATEGIS' ? null : (ikuForm.parent_iku || null),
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
                parent_iku: '',
                title: '',
                indicator_name: '',
                target_value: '',
            });
            setEditingIkuId(null);
            fetchIkus();
            fetchIkuParentCandidates(ikuYearFilter || defaultIkuYear);
        } catch (err) {
            const errData = err?.response?.data;
            const errMsg =
                errData?.parent_iku?.[0]
                || errData?.organization_unit?.[0]
                || errData?.detail
                || 'Gagal menyimpan IKU (pastikan kode unik per tahun)';
            Toast().fire({ icon: 'error', title: errMsg });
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
            parent_iku: item.parent_iku ? String(item.parent_iku) : '',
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
            recommended_courses: Array.isArray(item.recommended_courses) ? item.recommended_courses : [],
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

    const handleSubmitRumpun = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        try {
            const payload = {
                ...rumpunForm,
                code: (rumpunForm.code || '').trim().toUpperCase(),
                name: (rumpunForm.name || '').trim(),
                display_order: Number(rumpunForm.display_order || 1),
            };
            if (editingRumpunId) {
                const res = await api.patch(`corpu/master/rumpuns/${editingRumpunId}/`, payload);
                const cj = res.data?.cascade_updated_jobs || 0;
                const cr = res.data?.cascade_updated_roles || 0;
                Toast().fire({
                    icon: 'success',
                    title: `Rumpun diperbarui${cj + cr > 0 ? ` (${cj} jabatan & ${cr} KK tersinkronisasi)` : ''}`,
                });
            } else {
                await api.post('corpu/master/rumpuns/', payload);
                Toast().fire({ icon: 'success', title: 'Master Rumpun baru ditambahkan' });
            }
            setEditingRumpunId(null);
            setRumpunForm({ code: '', name: '', description: '', display_order: rumpunsList.length + 2, is_active: true });
            fetchRumpuns();
            fetchJobStandards();
            fetchRoles();
            fetchLookups();
        } catch (err) {
            Toast().fire({ icon: 'error', title: err.response?.data?.name?.[0] || err.response?.data?.code?.[0] || err.response?.data?.detail || 'Gagal menyimpan Master Rumpun' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleStartEditRumpun = (r) => {
        setEditingRumpunId(r.id);
        setRumpunForm({
            code: r.code || '',
            name: r.name || '',
            description: r.description || '',
            display_order: r.display_order || 1,
            is_active: r.is_active !== false,
        });
    };

    const handleDeleteRumpun = async (r) => {
        const ok = await confirmAction({
            title: `Hapus Rumpun "${r.name}"?`,
            text: 'Hanya rumpun yang tidak memiliki jabatan SKJ maupun penugasan Kelompok Keahlian yang dapat dihapus.',
            confirmText: 'Ya, Hapus',
        });
        if (!ok) return;
        try {
            await api.delete(`corpu/master/rumpuns/${r.id}/`);
            Toast().fire({ icon: 'success', title: 'Master Rumpun dihapus' });
            if (editingRumpunId === r.id) {
                setEditingRumpunId(null);
                setRumpunForm({ code: '', name: '', description: '', display_order: 8, is_active: true });
            }
            fetchRumpuns();
            fetchLookups();
        } catch (err) {
            Toast().fire({ icon: 'error', title: err.response?.data?.detail || 'Gagal menghapus Master Rumpun' });
        }
    };

    const handleBulkReassign = async () => {
        if (selectedJobIds.length === 0 || !bulkTargetRumpun) return;
        setSubmitting(true);
        try {
            const res = await api.post('corpu/master/job-standards/bulk-reassign/', {
                job_ids: selectedJobIds,
                job_group: bulkTargetRumpun,
            });
            Toast().fire({
                icon: 'success',
                title: `${res.data?.updated_count || selectedJobIds.length} jabatan dipindahkan ke "${bulkTargetRumpun}"`,
            });
            setSelectedJobIds([]);
            setBulkTargetRumpun('');
            fetchJobStandards();
            fetchRumpuns();
            fetchLookups();
        } catch (err) {
            Toast().fire({ icon: 'error', title: err.response?.data?.detail || 'Gagal memindahkan rumpun jabatan secara massal' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleSyncFromSimantap = async (titles = null) => {
        setSubmitting(true);
        try {
            const payload = Array.isArray(titles) && titles.length > 0 ? { job_titles: titles } : {};
            const res = await api.post('corpu/master/job-standards/sync-from-simantap/', payload);
            Toast().fire({
                icon: 'success',
                title: `${res.data?.created_count || 0} jabatan SIMANTAP berhasil dipetakan ke Master SKJ (15 indikator otomatis).`,
            });
            fetchJobStandards();
            fetchRumpuns();
            fetchLookups();
            fetchUnmappedSimantap();
        } catch (err) {
            Toast().fire({ icon: 'error', title: err.response?.data?.detail || 'Gagal sinkronisasi jabatan SIMANTAP' });
        } finally {
            setSubmitting(false);
        }
    };

    // Handlers: Siklus Periode IDP Tahunan
    const resetIdpPeriodForm = () => {
        const nextYr = idpPeriods.length > 0 ? Math.max(...idpPeriods.map((p) => Number(p.year || 0))) + 1 : new Date().getFullYear();
        const defaultHcdp = hcdpPeriods[0];
        setEditingIdpPeriodId(null);
        setIdpPeriodForm({
            year: nextYr,
            title: `Siklus IDP ASN Setjen DPD RI Tahun ${nextYr}`,
            hcdp_period: defaultHcdp ? String(defaultHcdp.id) : '',
            priority_direction: defaultHcdp?.executive_summary || '',
            submission_start: '',
            submission_end: '',
            is_active: true,
        });
    };

    const handleSubmitIdpPeriod = async (e) => {
        e.preventDefault();
        setSubmitting(true);
        const { prefix: pPrefix, items: pItems } = splitPriorityTextToEditor(idpPeriodForm.priority_direction);
        const cleanedPriority = priorityEditorMode === 'points'
            ? rebuildPriorityDirection(pPrefix, pItems, true)
            : idpPeriodForm.priority_direction;
        const payload = {
            ...idpPeriodForm,
            priority_direction: cleanedPriority,
            year: Number(idpPeriodForm.year),
            hcdp_period: idpPeriodForm.hcdp_period ? Number(idpPeriodForm.hcdp_period) : null,
            submission_start: idpPeriodForm.submission_start || null,
            submission_end: idpPeriodForm.submission_end || null,
        };
        try {
            if (editingIdpPeriodId) {
                await api.patch(`corpu/idp/periods/${editingIdpPeriodId}/`, payload);
                Toast().fire({ icon: 'success', title: `Siklus IDP Tahun ${payload.year} diperbarui` });
            } else {
                await api.post('corpu/idp/periods/', payload);
                Toast().fire({ icon: 'success', title: `Siklus IDP Tahun ${payload.year} berhasil dibuat` });
            }
            resetIdpPeriodForm();
            fetchIdpPeriods();
        } catch (err) {
            const errData = err?.response?.data;
            const errMsg = errData?.year?.[0] || errData?.detail || 'Gagal menyimpan Siklus Periode IDP';
            Toast().fire({ icon: 'error', title: errMsg });
        } finally {
            setSubmitting(false);
        }
    };

    const handleStartEditIdpPeriod = (item) => {
        setEditingIdpPeriodId(item.id);
        setIdpPeriodForm({
            year: item.year || new Date().getFullYear(),
            title: item.title || '',
            hcdp_period: item.hcdp_period ? String(item.hcdp_period) : '',
            priority_direction: item.priority_direction || '',
            submission_start: item.submission_start || '',
            submission_end: item.submission_end || '',
            is_active: item.is_active !== false,
        });
    };

    const handleToggleIdpPeriodActive = async (item) => {
        try {
            await api.patch(`corpu/idp/periods/${item.id}/`, { is_active: !item.is_active });
            Toast().fire({
                icon: 'success',
                title: `Siklus ${item.year} ${!item.is_active ? 'diaktifkan' : 'diarsipkan'}`,
            });
            fetchIdpPeriods();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal mengubah status siklus IDP' });
        }
    };

    const handleDeleteIdpPeriod = async (item) => {
        const ok = await confirmAction({
            title: `Hapus Siklus IDP Tahun ${item.year}?`,
            text: 'Jika sudah ada data IDP pegawai pada tahun ini, sebaiknya arsipkan (nonaktifkan) saja daripada dihapus.',
            confirmText: 'Ya, Hapus',
        });
        if (!ok) return;
        try {
            await api.delete(`corpu/idp/periods/${item.id}/`);
            Toast().fire({ icon: 'success', title: `Siklus IDP ${item.year} dihapus` });
            if (editingIdpPeriodId === item.id) resetIdpPeriodForm();
            fetchIdpPeriods();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menghapus siklus IDP (mungkin masih memiliki data IDP pegawai)' });
        }
    };

    const computeReminderTotal = (d = {}) => (
        (d.submission_reminded || 0)
        + (d.skp_activation_reminded || 0)
        + (d.supervisor_reminded || 0)
        + (d.quarterly_employee_reminded || 0)
        + (d.quarterly_supervisor_reminded || 0)
        + (d.hcdp_eval_reminded || 0)
        + (d.kk_reminded || 0)
        + (d.clo_reminded || 0)
        + (d.evidence_reminded || 0)
        + (d.se_lan_reminded || 0)
    );

    const handleSendIdpReminders = async (item, selectedMode = 'all') => {
        setSendingIdpReminderId(item.id);
        try {
            const res = await api.post('corpu/idp/periods/send-reminders/', {
                year: item.year,
                mode: selectedMode,
                dry_run: true,
            });
            const d = res.data || {};
            setReminderPreviewModal({
                item,
                mode: selectedMode,
                summary: d,
                totalWouldSend: computeReminderTotal(d),
            });
        } catch (err) {
            Toast().fire({ icon: 'error', title: err?.response?.data?.detail || 'Gagal memuat pratinjau pengingat IDP' });
        } finally {
            setSendingIdpReminderId(null);
        }
    };

    const handleConfirmSendReminders = async () => {
        if (!reminderPreviewModal?.item) return;
        const { item, mode = 'all' } = reminderPreviewModal;
        setSendingIdpReminderId(item.id);
        try {
            const res = await api.post('corpu/idp/periods/send-reminders/', {
                year: item.year,
                mode,
                dry_run: false,
            });
            const d = res.data || {};
            const totalSent = computeReminderTotal(d);
            setReminderPreviewModal(null);
            Toast().fire({
                icon: 'success',
                title: `Pengingat ${item.year}: ${totalSent} notifikasi berhasil dikirim`,
            });
        } catch (err) {
            Toast().fire({ icon: 'error', title: err?.response?.data?.detail || 'Gagal mengirim pengingat IDP' });
        } finally {
            setSendingIdpReminderId(null);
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
            const { created = 0, updated = 0, errors = [], unmatched_units = [], unmatched_parents = [] } = res.data;
            const hasWarnings = Boolean(errors?.length || unmatched_units?.length || unmatched_parents?.length);
            const parts = [`Impor selesai: ${created} baru, ${updated} diperbarui`];
            if (errors?.length) parts.push(`${errors.length} baris dilewati`);
            if (unmatched_units?.length) {
                parts.push(`${unmatched_units.length} unit tidak cocok master (${unmatched_units.slice(0, 3).join(', ')})`);
            }
            if (unmatched_parents?.length) {
                parts.push(`${unmatched_parents.length} induk IKU tidak ditemukan (${unmatched_parents.slice(0, 3).join(', ')})`);
            }
            Toast().fire({
                icon: hasWarnings ? 'warning' : 'success',
                title: parts.join(' — '),
            });
            if (hasWarnings) {
                setImportResultModal({
                    filename: file.name,
                    created,
                    updated,
                    errors: Array.isArray(errors) ? errors : [],
                    unmatched_units: Array.isArray(unmatched_units) ? unmatched_units : [],
                    unmatched_parents: Array.isArray(unmatched_parents) ? unmatched_parents : [],
                });
            }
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

                    {/* Navigation Tabs (1-Line Scrollable + Arrow Indicators) */}
                    <div className="d-flex align-items-center gap-1 mb-3">
                        {canScrollTabsLeft && (
                            <button
                                type="button"
                                className="btn btn-outline-primary btn-sm flex-shrink-0 py-1 px-2"
                                onClick={() => scrollTabsBy(-240)}
                                title="Geser ke tab sebelumnya"
                                aria-label="Geser tab ke kiri"
                            >
                                <i className="fas fa-chevron-left"></i>
                            </button>
                        )}
                        <ul
                            ref={tabsScrollRef}
                            onScroll={updateTabScrollButtons}
                            className="nav nav-tabs flex-nowrap flex-grow-1 mb-0"
                            style={{ overflowX: 'auto', overflowY: 'hidden', scrollbarWidth: 'none', msOverflowStyle: 'none' }}
                        >
                            {[
                                { key: 'governance', icon: 'fa-user-shield', shortLabel: 'Corpu Governance', fullSuffix: ' (Dewan Pengarah, CLO, Kelompok Keahlian)' },
                                { key: 'competencies', icon: 'fa-book-open', shortLabel: 'Master Kamus Kompetensi', fullSuffix: ' (SKJ)' },
                                { key: 'ikus', icon: 'fa-bullseye', shortLabel: 'Master IKU & Sasaran Strategis', fullSuffix: ' (Renstra)' },
                                { key: 'job-standards', icon: 'fa-layer-group', shortLabel: 'Master Rumpun & SKJ Jabatan', fullSuffix: ' (Pemetaan)' },
                                { key: 'idp-periods', icon: 'fa-calendar-check', shortLabel: 'Siklus Periode IDP', fullSuffix: ' (Tahunan)' },
                            ].map((t) => (
                                <li key={t.key} className="nav-item flex-shrink-0">
                                    <button
                                        type="button"
                                        className={`nav-link text-nowrap ${activeTab === t.key ? 'active fw-semibold' : ''}`}
                                        onClick={(e) => handleSelectTab(t.key, e)}
                                    >
                                        <i className={`fas ${t.icon} me-2`}></i>
                                        <span>{t.shortLabel}</span>
                                        <span className="d-none d-xl-inline">{t.fullSuffix}</span>
                                    </button>
                                </li>
                            ))}
                        </ul>
                        {canScrollTabsRight && (
                            <button
                                type="button"
                                className="btn btn-outline-primary btn-sm flex-shrink-0 py-1 px-2 d-inline-flex align-items-center gap-1"
                                onClick={() => scrollTabsBy(240)}
                                title="Ada tab lain di sebelah kanan — klik untuk menggeser"
                                aria-label="Geser tab ke kanan"
                            >
                                <span className="d-none d-sm-inline" style={{ fontSize: '0.72rem' }}>Tab Lain</span>
                                <i className="fas fa-chevron-right"></i>
                            </button>
                        )}
                    </div>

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
                                            <div className="d-flex flex-wrap gap-2 justify-content-end">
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
                                                        <label className="form-label fw-semibold mb-0">4. Jabatan Sasaran (Multi-Pilih)</label>
                                                        <button
                                                            type="button"
                                                            className="btn btn-link btn-sm p-0 text-decoration-none"
                                                            style={{ fontSize: '0.7rem' }}
                                                            onClick={() => setCustomTargetRoleMode((prev) => !prev)}
                                                        >
                                                            {customTargetRoleMode ? 'Tutup Ketik Manual' : '+ Ketik Manual'}
                                                        </button>
                                                    </div>
                                                    {selectedTargetTags.length > 0 && (
                                                        <div className="d-flex flex-wrap gap-1 mb-1">
                                                            {selectedTargetTags.map((tag) => (
                                                                <span
                                                                    key={tag}
                                                                    className="badge bg-primary-subtle text-primary border border-primary-subtle d-inline-flex align-items-center gap-1"
                                                                    style={{ fontSize: '0.7rem', whiteSpace: 'normal', textAlign: 'left' }}
                                                                >
                                                                    <span>{tag}</span>
                                                                    <button
                                                                        type="button"
                                                                        className="btn-close"
                                                                        style={{ fontSize: '0.52rem' }}
                                                                        aria-label={`Hapus ${tag}`}
                                                                        onClick={() => setTargetTags(selectedTargetTags.filter((t) => t !== tag))}
                                                                    />
                                                                </span>
                                                            ))}
                                                        </div>
                                                    )}
                                                    <SearchableSelect
                                                        options={targetRoleOptions}
                                                        value=""
                                                        onChange={(val) => {
                                                            if (!val) return;
                                                            if (val === '__custom__') {
                                                                setCustomTargetRoleMode(true);
                                                                return;
                                                            }
                                                            setCustomTargetRoleMode(false);
                                                            setTargetTags([...selectedTargetTags, val]);
                                                        }}
                                                        placeholder="+ Pilih / Tambah Rumpun / Jabatan Sasaran..."
                                                        searchPlaceholder="Cari nama jabatan, rumpun, atau lingkup ASN..."
                                                    />
                                                    <div className="d-flex flex-wrap gap-1 mt-1">
                                                        <button
                                                            type="button"
                                                            className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                            style={{ fontSize: '0.68rem' }}
                                                            onClick={() => setTargetTags(['Seluruh ASN Setjen DPD RI'])}
                                                        >
                                                            + Seluruh ASN
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                            style={{ fontSize: '0.68rem' }}
                                                            onClick={() => setTargetTags(['Pejabat Pengawas, Pejabat Administrator, JPT Pratama, Talent Pool'])}
                                                        >
                                                            + Pejabat &amp; Talent Pool
                                                        </button>
                                                        {selectedTargetTags.length > 0 && (
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-danger btn-sm py-0 px-2"
                                                                style={{ fontSize: '0.68rem' }}
                                                                onClick={() => setTargetTags([])}
                                                            >
                                                                Kosongkan
                                                            </button>
                                                        )}
                                                    </div>
                                                    {customTargetRoleMode && (
                                                        <input
                                                            type="text"
                                                            className="form-control form-control-sm mt-1"
                                                            placeholder="Ketik manual jabatan sasaran (pisahkan dengan ;)..."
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
                                                    <AutoResizeTextarea
                                                        minRows={2}
                                                        placeholder="Penjelasan cakupan kompetensi..."
                                                        value={compForm.description}
                                                        onChange={(e) => setCompForm({ ...compForm, description: e.target.value })}
                                                    />
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">9. Indikator Perilaku (Opsional)</label>
                                                    <AutoResizeTextarea
                                                        minRows={2}
                                                        placeholder="Misal: Level 3: Mampu menyusun draf regulasi mandiri..."
                                                        value={compForm.indicators}
                                                        onChange={(e) => setCompForm({ ...compForm, indicators: e.target.value })}
                                                    />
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
                                                                <td>
                                                                    <div>{c.target_position_display || c.target_position_name || '-'}</div>
                                                                    <div className="d-flex flex-wrap gap-1 mt-1">
                                                                        {(c.target_rumpun_codes || []).length > 0 ? (
                                                                            c.target_rumpun_codes.map((rc) => (
                                                                                <span key={rc} className="badge bg-success-subtle text-success border border-success-subtle" style={{ fontSize: '0.64rem' }}>
                                                                                    <i className="fas fa-link me-1"></i>{rc}
                                                                                </span>
                                                                            ))
                                                                        ) : c.target_scope === 'ALL_ASN' ? (
                                                                            <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle" style={{ fontSize: '0.64rem' }}>
                                                                                <i className="fas fa-globe me-1"></i>Semua Rumpun (ALL_ASN)
                                                                            </span>
                                                                        ) : null}
                                                                    </div>
                                                                </td>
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
                                            Impor / Ekspor IKU / Renstra (Excel / CSV)
                                        </div>
                                        <div className="card-body small">
                                            <div className="d-flex flex-wrap gap-2 justify-content-end">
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
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-primary btn-sm"
                                                    onClick={() => {
                                                        const p = new URLSearchParams();
                                                        if (ikuYearFilter) p.append('year', ikuYearFilter);
                                                        if (ikuLevelFilter) p.append('level', ikuLevelFilter);
                                                        if (ikuUnitFilter) p.append('organization_unit', ikuUnitFilter);
                                                        if (ikuSearch.trim()) p.append('q', ikuSearch.trim());
                                                        const qs = p.toString();
                                                        handleDownloadTemplate(
                                                            `corpu/master/ikus/export-excel/${qs ? `?${qs}` : ''}`,
                                                            ikuYearFilter ? `Master_IKU_Renstra_${ikuYearFilter}.xlsx` : 'Master_IKU_Renstra.xlsx',
                                                        );
                                                    }}
                                                >
                                                    <i className="fas fa-file-export me-1"></i> Ekspor Excel
                                                </button>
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
                                                            parent_iku: '',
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
                                                        onChange={(e) => setIkuForm({ ...ikuForm, level: e.target.value, parent_iku: '' })}
                                                    >
                                                        {IKU_LEVELS.map((l) => (
                                                            <option key={l.value} value={l.value}>{l.label}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">
                                                        Unit Organisasi <span className="text-danger">* (Wajib)</span>
                                                    </label>
                                                    <SearchableSelect
                                                        options={orgUnitOptions}
                                                        value={ikuForm.organization_unit}
                                                        onChange={(val) => setIkuForm({ ...ikuForm, organization_unit: val })}
                                                        allowEmpty={false}
                                                        placeholder="-- Pilih Unit Organisasi --"
                                                        searchPlaceholder="Cari unit kerja..."
                                                    />
                                                </div>
                                                {ikuForm.level !== 'STRATEGIS' && (
                                                    <div className="mb-2">
                                                        <label className="form-label fw-semibold mb-1">
                                                            Induk / Cascading IKU{' '}
                                                            <span className="text-danger">
                                                                * (Wajib — {ikuForm.level === 'PROGRAM' ? 'Sasaran Strategis' : 'Sasaran Program'})
                                                            </span>
                                                        </label>
                                                        <SearchableSelect
                                                            options={ikuParentCandidates
                                                                .filter((cand) => {
                                                                    if (editingIkuId && String(cand.id) === String(editingIkuId)) return false;
                                                                    if (ikuForm.level === 'PROGRAM') return cand.level === 'STRATEGIS';
                                                                    return cand.level === 'PROGRAM';
                                                                })
                                                                .map((cand) => ({
                                                                    value: String(cand.id),
                                                                    label: `[${cand.code}] ${cand.title}`,
                                                                }))}
                                                            value={ikuForm.parent_iku}
                                                            onChange={(val) => setIkuForm({ ...ikuForm, parent_iku: val })}
                                                            allowEmpty={false}
                                                            placeholder={ikuForm.level === 'PROGRAM' ? '-- Pilih Sasaran Strategis Induk --' : '-- Pilih Sasaran Program Induk --'}
                                                            searchPlaceholder="Cari kode atau sasaran induk..."
                                                        />
                                                    </div>
                                                )}
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">Sasaran / Program / Kegiatan</label>
                                                    <AutoResizeTextarea
                                                        minRows={2}
                                                        placeholder="Uraian sasaran strategis/program/kegiatan..."
                                                        value={ikuForm.title}
                                                        onChange={(e) => setIkuForm({ ...ikuForm, title: e.target.value })}
                                                        required
                                                    />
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
                                                <div style={{ minWidth: '210px', maxWidth: '260px' }}>
                                                    <SearchableSelect
                                                        options={orgUnitOptions}
                                                        value={ikuUnitFilter}
                                                        onChange={(val) => setIkuUnitFilter(val)}
                                                        placeholder="Semua Unit Kerja"
                                                        searchPlaceholder="Filter unit kerja..."
                                                    />
                                                </div>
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
                                                                <td>
                                                                    <div>{i.organization_unit_name || 'Instansi'}</div>
                                                                    {i.organization_unit ? (
                                                                        <span className="badge bg-success-subtle text-success mt-1" style={{ fontSize: '0.67rem' }}>
                                                                            <i className="fas fa-link me-1"></i>Terhubung Unit
                                                                        </span>
                                                                    ) : i.level === 'STRATEGIS' ? (
                                                                        <span className="badge bg-secondary-subtle text-secondary mt-1" style={{ fontSize: '0.67rem' }}>
                                                                            Level Instansi
                                                                        </span>
                                                                    ) : (
                                                                        <span className="badge bg-warning-subtle text-warning-emphasis mt-1" style={{ fontSize: '0.67rem' }}>
                                                                            <i className="fas fa-exclamation-triangle me-1"></i>Teks Fallback
                                                                        </span>
                                                                    )}
                                                                </td>
                                                                <td>
                                                                    <div className="fw-semibold">{i.title}</div>
                                                                    {i.parent_iku_code && (
                                                                        <div className="text-primary mt-1" style={{ fontSize: '0.72rem' }}>
                                                                            <i className="fas fa-level-up-alt me-1"></i>Induk: <span className="font-monospace fw-semibold">{i.parent_iku_code}</span>
                                                                        </div>
                                                                    )}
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
                                    <div className="d-flex flex-wrap gap-1">
                                        <button
                                            type="button"
                                            className={`btn btn-sm py-0 px-2 ${showRumpunManager ? 'btn-primary' : 'btn-outline-primary'}`}
                                            style={{ fontSize: '0.74rem' }}
                                            onClick={() => setShowRumpunManager((prev) => !prev)}
                                        >
                                            <i className="fas fa-sliders-h me-1"></i>
                                            {showRumpunManager ? 'Tutup Kelola Master Rumpun' : 'Kelola Master Rumpun (Tambah / Edit)'}
                                        </button>
                                        <button
                                            type="button"
                                            className={`btn btn-sm py-0 px-2 ${showUnmappedSimantap ? 'btn-warning' : 'btn-outline-warning text-dark'}`}
                                            style={{ fontSize: '0.74rem' }}
                                            onClick={() => setShowUnmappedSimantap((prev) => !prev)}
                                        >
                                            <i className="fas fa-sync-alt me-1"></i>
                                            Sinkronisasi SIMANTAP
                                            {unmappedSimantap.total_unmapped > 0 && (
                                                <span className="badge bg-danger text-white ms-1">{unmappedSimantap.total_unmapped}</span>
                                            )}
                                        </button>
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

                            {/* Panel Sinkronisasi Jabatan Baru SIMANTAP */}
                            {showUnmappedSimantap && (
                                <div className="card border-warning-subtle shadow-sm mb-3">
                                    <div className="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 py-2">
                                        <span className="fw-semibold small text-dark">
                                            <i className="fas fa-sync-alt text-warning me-1"></i>
                                            Jabatan SIMANTAP / Profil Pegawai Belum Terpetakan ke Master SKJ ({unmappedSimantap.total_unmapped})
                                        </span>
                                        {unmappedSimantap.total_unmapped > 0 && (
                                            <button
                                                type="button"
                                                className="btn btn-warning btn-sm py-0 px-2 fw-semibold"
                                                style={{ fontSize: '0.74rem' }}
                                                disabled={submitting}
                                                onClick={() => handleSyncFromSimantap()}
                                            >
                                                <i className="fas fa-magic me-1"></i>
                                                Auto-Petakan Semua ({unmappedSimantap.total_unmapped} Jabatan)
                                            </button>
                                        )}
                                    </div>
                                    <div className="card-body small">
                                        {unmappedSimantap.total_unmapped === 0 ? (
                                            <div className="text-success">
                                                <i className="fas fa-check-circle me-1"></i>
                                                Seluruh jabatan aktif dari SIMANTAP / Profil Pegawai sudah terpetakan ke Master SKJ.
                                            </div>
                                        ) : (
                                            <div className="table-responsive" style={{ maxHeight: '240px' }}>
                                                <table className="table table-sm table-hover align-middle mb-0">
                                                    <thead className="table-light sticky-top">
                                                        <tr>
                                                            <th>Nama Jabatan (SIMANTAP)</th>
                                                            <th>Rekomendasi Rumpun Otomatis</th>
                                                            <th className="text-end">Aksi</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {unmappedSimantap.items.map((u) => (
                                                            <tr key={u.job_title}>
                                                                <td className="fw-semibold">{u.job_title}</td>
                                                                <td className="text-muted">{u.suggested_rumpun}</td>
                                                                <td className="text-end text-nowrap">
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-primary btn-sm py-0 px-2 me-1"
                                                                        onClick={() => {
                                                                            setEditingJobId(null);
                                                                            setCustomJobGroupMode(false);
                                                                            setShowJobCompetencyEditor(true);
                                                                            setJobForm({
                                                                                ...EMPTY_JOB_FORM,
                                                                                job_title: u.job_title,
                                                                                job_group: u.suggested_rumpun,
                                                                                competency_levels: buildDefaultSkjIndicators(u.job_title, u.suggested_rumpun),
                                                                            });
                                                                            Toast().fire({ icon: 'info', title: `"${u.job_title}" dimuat ke form.` });
                                                                        }}
                                                                    >
                                                                        Muat ke Form
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-warning btn-sm py-0 px-2"
                                                                        disabled={submitting}
                                                                        onClick={() => handleSyncFromSimantap([u.job_title])}
                                                                    >
                                                                        Petakan
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            )}

                            {/* Panel Kelola Master Rumpun (Tambah / Edit / Cascade Rename) */}
                            {showRumpunManager && (
                                <div className="card border-primary-subtle shadow-sm mb-3">
                                    <div className="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 py-2">
                                        <span className="fw-semibold small text-dark">
                                            <i className="fas fa-folder-tree text-primary me-1"></i>
                                            Kelola Master Rumpun Jabatan ({rumpunsList.length} Rumpun)
                                        </span>
                                        <div className="d-flex flex-wrap align-items-center gap-2">
                                            {(rumpunsList.find((rm) => rm.code === 'RMP-08')?.jobs_count || 0) > 0 && (
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-info btn-sm py-0 px-2"
                                                    style={{ fontSize: '0.72rem' }}
                                                    disabled={submitting}
                                                    onClick={async () => {
                                                        const rmp08Count = rumpunsList.find((rm) => rm.code === 'RMP-08')?.jobs_count || 0;
                                                        const ok = await confirmAction({
                                                            title: 'Auto-Klasifikasi Jabatan Administrasi (RMP-08)?',
                                                            text: `Sebanyak ${rmp08Count} jabatan di RMP-08 akan dipindai dan dipetakan otomatis ke RMP-01 s/d RMP-07 berdasarkan kata kunci nama jabatannya.`,
                                                            confirmText: 'Ya, Klasifikasikan',
                                                        });
                                                        if (!ok) return;
                                                        setSubmitting(true);
                                                        try {
                                                            const res = await api.post('corpu/master/job-standards/auto-classify-administrasi/');
                                                            const { updated_count = 0, remaining_in_rmp08 = 0 } = res.data || {};
                                                            Toast().fire({
                                                                icon: 'success',
                                                                title: `Auto-klasifikasi selesai: ${updated_count} jabatan dipetakan (sisa di RMP-08: ${remaining_in_rmp08})`,
                                                            });
                                                            fetchRumpuns();
                                                            fetchJobStandards();
                                                            fetchLookups();
                                                        } catch (err) {
                                                            Toast().fire({ icon: 'error', title: err?.response?.data?.detail || 'Gagal menjalankan auto-klasifikasi' });
                                                        } finally {
                                                            setSubmitting(false);
                                                        }
                                                    }}
                                                    title="Petakan otomatis jabatan umum RMP-08 ke RMP-01..RMP-07 berdasarkan kata kunci nama jabatan"
                                                >
                                                    <i className="fas fa-magic me-1"></i> Auto-Klasifikasi RMP-08
                                                </button>
                                            )}
                                            {editingRumpunId && (
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                    style={{ fontSize: '0.72rem' }}
                                                    onClick={() => {
                                                        setEditingRumpunId(null);
                                                        setRumpunForm({ code: '', name: '', description: '', display_order: rumpunsList.length + 1, is_active: true });
                                                    }}
                                                >
                                                    Batal Edit Rumpun
                                                </button>
                                            )}
                                        </div>
                                    </div>
                                    <div className="card-body small">
                                        <div className="row g-3">
                                            <div className="col-lg-4">
                                                <form onSubmit={handleSubmitRumpun} className="p-2 rounded bg-light border">
                                                    <div className="fw-semibold mb-2 text-primary">
                                                        {editingRumpunId ? 'Edit Master Rumpun (Auto-Sync Jabatan & KK)' : 'Tambah Master Rumpun Baru'}
                                                    </div>
                                                    <div className="row g-2 mb-2">
                                                        <div className="col-5">
                                                            <label className="form-label fw-semibold mb-1">Kode</label>
                                                            <input
                                                                type="text"
                                                                className="form-control form-control-sm"
                                                                placeholder="RMP-08"
                                                                value={rumpunForm.code}
                                                                onChange={(e) => setRumpunForm({ ...rumpunForm, code: e.target.value })}
                                                                required
                                                            />
                                                        </div>
                                                        <div className="col-4">
                                                            <label className="form-label fw-semibold mb-1">Urutan</label>
                                                            <input
                                                                type="number"
                                                                min="1"
                                                                className="form-control form-control-sm"
                                                                value={rumpunForm.display_order}
                                                                onChange={(e) => setRumpunForm({ ...rumpunForm, display_order: e.target.value })}
                                                            />
                                                        </div>
                                                        <div className="col-3 d-flex align-items-end">
                                                            <div className="form-check mb-1">
                                                                <input
                                                                    type="checkbox"
                                                                    className="form-check-input"
                                                                    id="rumpunActiveChk"
                                                                    checked={rumpunForm.is_active}
                                                                    onChange={(e) => setRumpunForm({ ...rumpunForm, is_active: e.target.checked })}
                                                                />
                                                                <label className="form-check-label" htmlFor="rumpunActiveChk">Aktif</label>
                                                            </div>
                                                        </div>
                                                    </div>
                                                    <div className="mb-2">
                                                        <label className="form-label fw-semibold mb-1">Nama Rumpun</label>
                                                        <input
                                                            type="text"
                                                            className="form-control form-control-sm"
                                                            placeholder="Rumpun 8 — ..."
                                                            value={rumpunForm.name}
                                                            onChange={(e) => setRumpunForm({ ...rumpunForm, name: e.target.value })}
                                                            required
                                                        />
                                                        {editingRumpunId && (
                                                            <div className="text-info mt-1" style={{ fontSize: '0.68rem' }}>
                                                                Mengubah nama akan otomatis memperbarui seluruh Jabatan SKJ &amp; Kelompok Keahlian terkait.
                                                            </div>
                                                        )}
                                                    </div>
                                                    <div className="mb-2">
                                                        <label className="form-label fw-semibold mb-1">Deskripsi (Opsional)</label>
                                                        <AutoResizeTextarea
                                                            minRows={2}
                                                            placeholder="Ruang lingkup kepakaran rumpun..."
                                                            value={rumpunForm.description}
                                                            onChange={(e) => setRumpunForm({ ...rumpunForm, description: e.target.value })}
                                                        />
                                                    </div>
                                                    <button type="submit" className="btn btn-primary btn-sm w-100 fw-semibold" disabled={submitting}>
                                                        <i className="fas fa-save me-1"></i>
                                                        {editingRumpunId ? 'Simpan & Sinkronkan Rumpun' : 'Tambah Rumpun'}
                                                    </button>
                                                </form>
                                            </div>
                                            <div className="col-lg-8">
                                                <div className="table-responsive" style={{ maxHeight: '280px' }}>
                                                    <table className="table table-sm table-hover align-middle mb-0">
                                                        <thead className="table-light sticky-top">
                                                            <tr>
                                                                <th>Kode</th>
                                                                <th>Nama Rumpun</th>
                                                                <th className="text-center">Jabatan SKJ</th>
                                                                <th className="text-center">Kompetensi</th>
                                                                <th className="text-center">KK</th>
                                                                <th className="text-center">Status</th>
                                                                <th className="text-end">Aksi</th>
                                                            </tr>
                                                        </thead>
                                                        <tbody>
                                                            {loadingRumpuns ? (
                                                                <tr><td colSpan="7" className="text-center py-3">Memuat Master Rumpun...</td></tr>
                                                            ) : rumpunsList.map((r) => (
                                                                <tr key={r.id} className={editingRumpunId === r.id ? 'table-warning' : ''}>
                                                                    <td className="font-monospace fw-semibold">{r.code}</td>
                                                                    <td>
                                                                        <div className="fw-semibold text-dark">{r.name}</div>
                                                                        {r.description && <div className="text-muted" style={{ fontSize: '0.69rem' }}>{r.description}</div>}
                                                                    </td>
                                                                    <td className="text-center"><span className="badge bg-light text-dark border">{r.jobs_count || 0}</span></td>
                                                                    <td className="text-center">
                                                                        <span
                                                                            className={`badge ${(r.competencies_count || 0) > 0 ? 'bg-info-subtle text-info border border-info-subtle' : 'bg-light text-muted border'}`}
                                                                            title="Kompetensi Kamus tertaut langsung ke rumpun ini (selain 19 Kompetensi Umum ALL_ASN)"
                                                                        >
                                                                            {r.competencies_count || 0} + Umum
                                                                        </span>
                                                                    </td>
                                                                    <td className="text-center"><span className="badge bg-light text-dark border">{r.kk_count || 0}</span></td>
                                                                    <td className="text-center">
                                                                        <span className={`badge ${r.is_active ? 'bg-success-subtle text-success' : 'bg-secondary-subtle text-dark'}`}>
                                                                            {r.is_active ? 'Aktif' : 'Nonaktif'}
                                                                        </span>
                                                                        {((r.jobs_count || 0) > 0 || (r.competencies_count || 0) > 0 || (r.kk_count || 0) > 0) && (
                                                                            <div className="mt-1">
                                                                                <span className="badge bg-primary-subtle text-primary" style={{ fontSize: '0.62rem' }}>
                                                                                    <i className="fas fa-link me-1"></i>Terhubung
                                                                                </span>
                                                                            </div>
                                                                        )}
                                                                    </td>
                                                                    <td className="text-end text-nowrap">
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-outline-primary btn-sm py-0 px-2 me-1"
                                                                            onClick={() => handleStartEditRumpun(r)}
                                                                            title="Edit / Rename Rumpun"
                                                                        >
                                                                            <i className="fas fa-edit"></i>
                                                                        </button>
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-outline-danger btn-sm py-0 px-2"
                                                                            onClick={() => handleDeleteRumpun(r)}
                                                                            title="Hapus Rumpun"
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
                            )}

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
                                    <div className="card border-0 shadow-sm mb-3">
                                        <div className="card-header bg-white fw-semibold">
                                            <i className="fas fa-file-excel text-success me-2"></i>
                                            Impor / Ekspor Excel Master Jabatan SKJ
                                        </div>
                                        <div className="card-body small">
                                            <p className="text-muted mb-2">
                                                Unggah atau ekspor pemetaan jabatan, rumpun, &amp; <strong>Sheet 2 (Detail 15 Indikator SKJ)</strong> dari file <code>.xlsx</code> / <code>.csv</code>.
                                            </p>
                                            <div className="d-flex flex-wrap gap-2 justify-content-end">
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-success btn-sm"
                                                    onClick={() => handleDownloadTemplate('corpu/master/job-standards/import-template/', 'template_master_jabatan_skj.xlsx')}
                                                >
                                                    <i className="fas fa-download me-1"></i> Unduh Template
                                                </button>
                                                <label className="btn btn-success btn-sm mb-0">
                                                    <i className="fas fa-upload me-1"></i> Impor File
                                                    <input
                                                        type="file"
                                                        accept=".xlsx,.csv"
                                                        hidden
                                                        onChange={(e) => handleImportFile(e, 'corpu/master/job-standards/import-file/', () => {
                                                            fetchJobStandards();
                                                            fetchRumpuns();
                                                            fetchLookups();
                                                        })}
                                                    />
                                                </label>
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-primary btn-sm"
                                                    onClick={() => {
                                                        const p = new URLSearchParams();
                                                        if (jobGroupFilter) p.append('job_group', jobGroupFilter);
                                                        if (jobSearch.trim()) p.append('q', jobSearch.trim());
                                                        const qs = p.toString();
                                                        handleDownloadTemplate(
                                                            `corpu/master/job-standards/export-excel/${qs ? `?${qs}` : ''}`,
                                                            'Master_Jabatan_SKJ_Rumpun.xlsx',
                                                        );
                                                    }}
                                                >
                                                    <i className="fas fa-file-export me-1"></i> Ekspor Excel
                                                </button>
                                            </div>
                                        </div>
                                    </div>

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
                                                    <AutoResizeTextarea
                                                        minRows={2}
                                                        placeholder="Ringkasan tugas pokok jabatan yang akan tampil sebagai acuan di Bagian A IDP..."
                                                        value={jobForm.summary}
                                                        onChange={(e) => setJobForm({ ...jobForm, summary: e.target.value })}
                                                    />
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
                                                                            <div className="text-truncate d-flex align-items-center gap-1" title={`${cl.code} ${cl.name}`}>
                                                                                <strong className="text-primary">{cl.code}</strong>
                                                                                <span className="text-truncate">{cl.name}</span>
                                                                                {cl.code && cl.code !== 'TEKNIS' && (
                                                                                    <span className="badge bg-success-subtle text-success flex-shrink-0" style={{ fontSize: '0.58rem' }} title="Terhubung ke Kamus Kompetensi">
                                                                                        <i className="fas fa-link"></i>
                                                                                    </span>
                                                                                )}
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
                                                            <div className="mb-2">
                                                                <label className="form-label fw-semibold mb-1" style={{ fontSize: '0.71rem' }}>
                                                                    <i className="fas fa-graduation-cap text-success me-1"></i>
                                                                    Kursus LMS Terkait (Terhubung ke Master Kursus)
                                                                </label>
                                                                <SearchableSelect
                                                                    options={lookupCourses
                                                                        .filter((c) => !(jobForm.recommended_courses || []).includes(c.id))
                                                                        .map((c) => ({ value: String(c.id), label: c.title }))}
                                                                    value=""
                                                                    onChange={(val) => {
                                                                        if (!val) return;
                                                                        const cid = Number(val);
                                                                        setJobForm((prev) => ({
                                                                            ...prev,
                                                                            recommended_courses: Array.from(new Set([...(prev.recommended_courses || []), cid])),
                                                                        }));
                                                                    }}
                                                                    placeholder="+ Tautkan Kursus LMS..."
                                                                    searchPlaceholder="Cari judul kursus LMS..."
                                                                />
                                                                {(jobForm.recommended_courses || []).length > 0 && (
                                                                    <div className="d-flex flex-wrap gap-1 mt-1">
                                                                        {jobForm.recommended_courses.map((cid) => {
                                                                            const courseObj = lookupCourses.find((c) => c.id === cid);
                                                                            return (
                                                                                <span key={cid} className="badge bg-success-subtle text-success border border-success-subtle d-inline-flex align-items-center gap-1" style={{ fontSize: '0.67rem' }}>
                                                                                    <span className="text-truncate" style={{ maxWidth: '210px' }}>
                                                                                        {courseObj ? courseObj.title : `Kursus #${cid}`}
                                                                                    </span>
                                                                                    <button
                                                                                        type="button"
                                                                                        className="btn-close"
                                                                                        style={{ fontSize: '0.5rem' }}
                                                                                        aria-label="Hapus kursus"
                                                                                        onClick={() => setJobForm((prev) => ({
                                                                                            ...prev,
                                                                                            recommended_courses: (prev.recommended_courses || []).filter((id) => id !== cid),
                                                                                        }))}
                                                                                    />
                                                                                </span>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                            </div>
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
                                            {selectedJobIds.length > 0 && (
                                                <div className="bg-primary-subtle border-bottom px-3 py-2 d-flex flex-wrap align-items-center justify-content-between gap-2 small">
                                                    <span className="fw-semibold text-primary">
                                                        <i className="fas fa-check-square me-1"></i>
                                                        {selectedJobIds.length} jabatan terpilih untuk dipindahkan rumpunnya:
                                                    </span>
                                                    <div className="d-flex flex-wrap align-items-center gap-2">
                                                        <select
                                                            className="form-select form-select-sm"
                                                            style={{ minWidth: '250px' }}
                                                            value={bulkTargetRumpun}
                                                            onChange={(e) => setBulkTargetRumpun(e.target.value)}
                                                        >
                                                            <option value="">-- Pilih Rumpun Tujuan --</option>
                                                            {Array.from(rumpunValuesSet).map((g) => (
                                                                <option key={g} value={g}>{g}</option>
                                                            ))}
                                                        </select>
                                                        <button
                                                            type="button"
                                                            className="btn btn-primary btn-sm"
                                                            disabled={!bulkTargetRumpun || submitting}
                                                            onClick={handleBulkReassign}
                                                        >
                                                            Pindahkan ({selectedJobIds.length})
                                                        </button>
                                                        <button
                                                            type="button"
                                                            className="btn btn-outline-secondary btn-sm"
                                                            onClick={() => setSelectedJobIds([])}
                                                        >
                                                            Batal
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                            <div className="table-responsive">
                                                <table className="table table-hover align-middle mb-0 small">
                                                    <thead className="table-light">
                                                        <tr>
                                                            <th style={{ width: '36px' }} className="text-center">
                                                                <input
                                                                    type="checkbox"
                                                                    className="form-check-input"
                                                                    checked={jobStandards.length > 0 && jobStandards.every((j) => selectedJobIds.includes(j.id))}
                                                                    onChange={(e) => {
                                                                        if (e.target.checked) {
                                                                            setSelectedJobIds(jobStandards.map((j) => j.id));
                                                                        } else {
                                                                            setSelectedJobIds([]);
                                                                        }
                                                                    }}
                                                                    title="Pilih semua jabatan di halaman ini"
                                                                />
                                                            </th>
                                                            <th style={{ width: '48px' }}>No.</th>
                                                            <th>Nama Jabatan</th>
                                                            <th style={{ minWidth: '240px' }}>Rumpun Kepakaran (Ubah Cepat)</th>
                                                            <th>Kompetensi SKJ</th>
                                                            <th>Status</th>
                                                            <th className="text-center">Aksi</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {loadingJobStandards ? (
                                                            <tr><td colSpan="7" className="text-center py-4">Memuat data...</td></tr>
                                                        ) : jobStandards.length === 0 ? (
                                                            <tr><td colSpan="7" className="text-center py-4 text-muted">Belum ada pemetaan SKJ jabatan yang sesuai filter.</td></tr>
                                                        ) : jobStandards.map((item, idx) => (
                                                            <tr key={item.id} className={editingJobId === item.id ? 'table-warning' : ''}>
                                                                <td className="text-center">
                                                                    <input
                                                                        type="checkbox"
                                                                        className="form-check-input"
                                                                        checked={selectedJobIds.includes(item.id)}
                                                                        onChange={(e) => {
                                                                            if (e.target.checked) {
                                                                                setSelectedJobIds((prev) => Array.from(new Set([...prev, item.id])));
                                                                            } else {
                                                                                setSelectedJobIds((prev) => prev.filter((id) => id !== item.id));
                                                                            }
                                                                        }}
                                                                    />
                                                                </td>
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
                                                                        {(item.linked_competencies_count || 0)}/{(item.competency_levels || []).length} Terhubung
                                                                    </button>
                                                                    {(item.recommended_courses || []).length > 0 && (
                                                                        <div className="mt-1">
                                                                            <span className="badge bg-success-subtle text-success border border-success-subtle" style={{ fontSize: '0.64rem' }}>
                                                                                <i className="fas fa-graduation-cap me-1"></i>
                                                                                {item.recommended_courses.length} Kursus LMS
                                                                            </span>
                                                                        </div>
                                                                    )}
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

                    {/* TAB 5: SIKLUS PERIODE IDP TAHUNAN */}
                    {activeTab === 'idp-periods' && (
                        <div>
                            <div className="alert alert-primary bg-primary-subtle border-primary-subtle py-2 px-3 mb-3 small text-dark">
                                <i className="fas fa-calendar-check text-primary me-1"></i>
                                <strong>Siklus Periode IDP Tahunan:</strong> Kelola tahun siklus penyusunan IDP ASN, tautan ke dokumen <strong>HCDP 5 Tahunan</strong>, arah prioritas pembelajaran tahun berjalan, jadwal pengajuan, serta status aktif/arsip.
                            </div>

                            <div className="row g-3">
                                <div className="col-lg-4">
                                    <div className="card border-0 shadow-sm">
                                        <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center">
                                            <span>
                                                <i className={`fas ${editingIdpPeriodId ? 'fa-edit text-warning' : 'fa-plus-circle text-primary'} me-2`}></i>
                                                {editingIdpPeriodId ? 'Edit Siklus Periode IDP' : 'Tambah Siklus Periode IDP'}
                                            </span>
                                            {editingIdpPeriodId && (
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                    style={{ fontSize: '0.72rem' }}
                                                    onClick={resetIdpPeriodForm}
                                                >
                                                    Batal Edit
                                                </button>
                                            )}
                                        </div>
                                        <div className="card-body small">
                                            <form onSubmit={handleSubmitIdpPeriod}>
                                                <div className="row g-2 mb-2">
                                                    <div className="col-4">
                                                        <label className="form-label fw-semibold mb-1">Tahun</label>
                                                        <input
                                                            type="number"
                                                            className="form-control form-control-sm"
                                                            value={idpPeriodForm.year}
                                                            onChange={(e) => setIdpPeriodForm({ ...idpPeriodForm, year: Number(e.target.value) })}
                                                            required
                                                        />
                                                    </div>
                                                    <div className="col-8">
                                                        <label className="form-label fw-semibold mb-1">Judul Siklus</label>
                                                        <input
                                                            type="text"
                                                            className="form-control form-control-sm"
                                                            placeholder="Siklus IDP ASN Setjen DPD RI Tahun 2028"
                                                            value={idpPeriodForm.title}
                                                            onChange={(e) => setIdpPeriodForm({ ...idpPeriodForm, title: e.target.value })}
                                                            required
                                                        />
                                                    </div>
                                                </div>
                                                <div className="mb-2">
                                                    <label className="form-label fw-semibold mb-1">Dokumen Induk HCDP (5 Tahunan)</label>
                                                    <select
                                                        className="form-select form-select-sm"
                                                        value={idpPeriodForm.hcdp_period}
                                                        onChange={(e) => setIdpPeriodForm({ ...idpPeriodForm, hcdp_period: e.target.value })}
                                                    >
                                                        <option value="">-- Pilih Dokumen HCDP --</option>
                                                        {hcdpPeriods.map((hp) => (
                                                            <option key={hp.id} value={hp.id}>
                                                                {hp.title} ({hp.start_year}–{hp.end_year})
                                                            </option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <div className="mb-2">
                                                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-1 mb-1">
                                                        <label className="form-label fw-semibold mb-0">Arah Prioritas Pembelajaran Instansi</label>
                                                        <div className="d-flex align-items-center gap-2">
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-secondary btn-sm py-0 px-1"
                                                                style={{ fontSize: '0.67rem' }}
                                                                onClick={() => setPriorityEditorMode((m) => (m === 'points' ? 'raw' : 'points'))}
                                                                title="Ganti antara editor poin (1), (2), dst. atau teks penuh"
                                                            >
                                                                {priorityEditorMode === 'points' ? 'Mode Teks' : 'Mode Poin'}
                                                            </button>
                                                            {idpPeriodForm.hcdp_period && (
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-link btn-sm p-0 text-decoration-none"
                                                                    style={{ fontSize: '0.72rem' }}
                                                                    onClick={() => {
                                                                        const hp = hcdpPeriods.find((x) => String(x.id) === String(idpPeriodForm.hcdp_period));
                                                                        if (hp?.executive_summary) {
                                                                            setIdpPeriodForm((prev) => ({ ...prev, priority_direction: hp.executive_summary }));
                                                                            Toast().fire({ icon: 'info', title: 'Disalin dari Ringkasan Eksekutif HCDP 5 Tahunan' });
                                                                        } else {
                                                                            Toast().fire({ icon: 'warning', title: 'Dokumen HCDP terpilih belum memiliki Ringkasan Eksekutif' });
                                                                        }
                                                                    }}
                                                                >
                                                                    <i className="fas fa-copy me-1"></i>Salin dari HCDP
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>

                                                    {priorityEditorMode === 'points' ? (
                                                        (() => {
                                                            const { prefix, items } = splitPriorityTextToEditor(idpPeriodForm.priority_direction);
                                                            return (
                                                                <div className="p-2 rounded bg-light border">
                                                                    <div className="mb-2">
                                                                        <label className="form-label mb-1 text-muted" style={{ fontSize: '0.7rem' }}>
                                                                            Kalimat Pengantar (Opsional):
                                                                        </label>
                                                                        <input
                                                                            type="text"
                                                                            className="form-control form-control-sm"
                                                                            placeholder={`Misal: Arah Pembelajaran HCDP ${idpPeriodForm.year}:`}
                                                                            value={prefix}
                                                                            onChange={(e) => {
                                                                                setIdpPeriodForm((prev) => ({
                                                                                    ...prev,
                                                                                    priority_direction: rebuildPriorityDirection(e.target.value, items),
                                                                                }));
                                                                            }}
                                                                        />
                                                                    </div>
                                                                    {items.map((pt, ptIdx) => (
                                                                        <div key={ptIdx} className="input-group input-group-sm mb-1">
                                                                            <span className="input-group-text fw-semibold text-primary">({ptIdx + 1})</span>
                                                                            <input
                                                                                type="text"
                                                                                className="form-control"
                                                                                placeholder={`Poin prioritas ke-${ptIdx + 1}...`}
                                                                                value={pt}
                                                                                onChange={(e) => {
                                                                                    const nextItems = [...items];
                                                                                    nextItems[ptIdx] = e.target.value;
                                                                                    setIdpPeriodForm((prev) => ({
                                                                                        ...prev,
                                                                                        priority_direction: rebuildPriorityDirection(prefix, nextItems),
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
                                                                                        setIdpPeriodForm((prev) => ({
                                                                                            ...prev,
                                                                                            priority_direction: rebuildPriorityDirection(prefix, nextItems),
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
                                                                        className="btn btn-outline-primary btn-sm w-100 mt-1"
                                                                        style={{ fontSize: '0.71rem' }}
                                                                        onClick={() => {
                                                                            const nextItems = [...items, ''];
                                                                            setIdpPeriodForm((prev) => ({
                                                                                ...prev,
                                                                                priority_direction: rebuildPriorityDirection(prefix, nextItems),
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
                                                            minRows={3}
                                                            placeholder="Uraian arah prioritas pengembangan kompetensi ASN tahun berjalan (gunakan (1) ..., (2) ... untuk memisah kartu poin)..."
                                                            value={idpPeriodForm.priority_direction}
                                                            onChange={(e) => setIdpPeriodForm({ ...idpPeriodForm, priority_direction: e.target.value })}
                                                        />
                                                    )}

                                                    {(idpPeriodForm.priority_direction || idpPeriodForm.hcdp_period) && (() => {
                                                        const linkedHcdp = hcdpPeriods.find((x) => String(x.id) === String(idpPeriodForm.hcdp_period));
                                                        const hcdpExec = (linkedHcdp?.executive_summary || '').trim();
                                                        const showHcdpBox = Boolean(hcdpExec && hcdpExec !== (idpPeriodForm.priority_direction || '').trim());
                                                        return (
                                                            <div className="mt-2 p-2 rounded bg-info-subtle border">
                                                                <div className="fw-semibold text-dark mb-1" style={{ fontSize: '0.7rem' }}>
                                                                    Pratinjau Tampilan di IDP Pegawai ({idpPeriodForm.year}):
                                                                </div>
                                                                {showHcdpBox && (
                                                                    <div className="px-2 py-1 rounded bg-white border border-primary-subtle text-dark mb-2" style={{ fontSize: '0.68rem' }}>
                                                                        <strong className="text-primary">Arah Strategis HCDP 5 Tahunan:</strong> {hcdpExec}
                                                                    </div>
                                                                )}
                                                                {idpPeriodForm.priority_direction && (
                                                                    <div className="row g-1">
                                                                        {parsePriorityPoints(idpPeriodForm.priority_direction).map((pt, idx) => (
                                                                            <div key={idx} className="col-6">
                                                                                <div className="px-2 py-1 rounded bg-white border text-dark h-100" style={{ fontSize: '0.68rem' }}>
                                                                                    {pt}
                                                                                </div>
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        );
                                                    })()}
                                                </div>
                                                <div className="row g-2 mb-2">
                                                    <div className="col-6">
                                                        <label className="form-label fw-semibold mb-1">Mulai Pengajuan</label>
                                                        <input
                                                            type="date"
                                                            className="form-control form-control-sm"
                                                            value={idpPeriodForm.submission_start || ''}
                                                            onChange={(e) => setIdpPeriodForm({ ...idpPeriodForm, submission_start: e.target.value })}
                                                        />
                                                    </div>
                                                    <div className="col-6">
                                                        <label className="form-label fw-semibold mb-1">Batas Pengajuan</label>
                                                        <input
                                                            type="date"
                                                            className="form-control form-control-sm"
                                                            value={idpPeriodForm.submission_end || ''}
                                                            onChange={(e) => setIdpPeriodForm({ ...idpPeriodForm, submission_end: e.target.value })}
                                                        />
                                                    </div>
                                                </div>
                                                <div className="form-check mb-3">
                                                    <input
                                                        type="checkbox"
                                                        className="form-check-input"
                                                        id="idpPeriodActive"
                                                        checked={idpPeriodForm.is_active !== false}
                                                        onChange={(e) => setIdpPeriodForm({ ...idpPeriodForm, is_active: e.target.checked })}
                                                    />
                                                    <label className="form-check-label" htmlFor="idpPeriodActive">
                                                        Siklus Aktif (Terbuka untuk pengajuan/revisi IDP pegawai)
                                                    </label>
                                                </div>
                                                <button type="submit" className="btn btn-primary btn-sm w-100 fw-semibold" disabled={submitting}>
                                                    <i className="fas fa-save me-1"></i>
                                                    {editingIdpPeriodId ? 'Simpan Perubahan Siklus' : 'Simpan Siklus Baru'}
                                                </button>
                                            </form>
                                        </div>
                                    </div>
                                </div>

                                <div className="col-lg-8">
                                    <div className="card border-0 shadow-sm">
                                        <div className="card-header bg-white d-flex justify-content-between align-items-center">
                                            <span className="fw-semibold">Daftar Siklus Periode IDP Tahunan ({idpPeriods.length})</span>
                                        </div>
                                        <div className="card-body p-0">
                                            <div className="table-responsive">
                                                <table className="table table-hover align-middle mb-0 small">
                                                    <thead className="table-light">
                                                        <tr>
                                                            <th>Tahun</th>
                                                            <th>Judul &amp; Arah Prioritas</th>
                                                            <th>Dokumen HCDP</th>
                                                            <th>Jadwal Pengajuan</th>
                                                            <th>Status</th>
                                                            <th className="text-end">Aksi</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {loadingIdpPeriods ? (
                                                            <tr><td colSpan="6" className="text-center py-4">Memuat data siklus IDP...</td></tr>
                                                        ) : idpPeriods.length === 0 ? (
                                                            <tr><td colSpan="6" className="text-center py-4 text-muted">Belum ada siklus periode IDP.</td></tr>
                                                        ) : idpPeriods.map((p) => (
                                                            <tr key={p.id} className={editingIdpPeriodId === p.id ? 'table-warning' : ''}>
                                                                <td className="fw-bold font-monospace">{p.year}</td>
                                                                <td>
                                                                    <div className="fw-semibold text-dark">{p.title}</div>
                                                                    {p.priority_direction && (
                                                                        <div className="text-muted text-truncate" style={{ maxWidth: '320px', fontSize: '0.72rem' }} title={p.priority_direction}>
                                                                            {p.priority_direction}
                                                                        </div>
                                                                    )}
                                                                </td>
                                                                <td>
                                                                    {p.hcdp_period_title ? (
                                                                        <span className="badge bg-primary-subtle text-primary border border-primary-subtle">
                                                                            <i className="fas fa-link me-1"></i>{p.hcdp_period_title}
                                                                        </span>
                                                                    ) : (
                                                                        <span className="text-muted">-</span>
                                                                    )}
                                                                </td>
                                                                <td className="text-nowrap">
                                                                    {p.submission_start || p.submission_end ? (
                                                                        <span>{p.submission_start || '...'} s/d {p.submission_end || '...'}</span>
                                                                    ) : (
                                                                        <span className="text-muted">Sepanjang tahun</span>
                                                                    )}
                                                                </td>
                                                                <td>
                                                                    <span className={`badge ${p.is_active ? 'bg-success-subtle text-success' : 'bg-secondary-subtle text-dark'}`}>
                                                                        {p.is_active ? 'Aktif' : 'Arsip'}
                                                                    </span>
                                                                </td>
                                                                <td className="text-end text-nowrap">
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-info btn-sm me-1"
                                                                        disabled={sendingIdpReminderId === p.id}
                                                                        onClick={() => handleSendIdpReminders(p)}
                                                                        title="Kirim Pengingat IDP & Evaluasi Triwulanan"
                                                                    >
                                                                        <i className={`fas ${sendingIdpReminderId === p.id ? 'fa-spinner fa-spin' : 'fa-bell'}`}></i>
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-secondary btn-sm me-1"
                                                                        onClick={() => handleToggleIdpPeriodActive(p)}
                                                                        title={p.is_active ? 'Arsipkan / Tutup Siklus' : 'Aktifkan Siklus'}
                                                                    >
                                                                        <i className={`fas ${p.is_active ? 'fa-archive' : 'fa-lock-open'}`}></i>
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-primary btn-sm me-1"
                                                                        onClick={() => handleStartEditIdpPeriod(p)}
                                                                        title="Edit"
                                                                    >
                                                                        <i className="fas fa-edit"></i>
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-danger btn-sm"
                                                                        onClick={() => handleDeleteIdpPeriod(p)}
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
                </div>
            </main>
            {reminderPreviewModal && (
                <div
                    className="modal fade show d-block"
                    tabIndex="-1"
                    role="dialog"
                    style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)', zIndex: 1060 }}
                >
                    <div className="modal-dialog modal-dialog-centered" role="document">
                        <div className="modal-content border-0 shadow">
                            <div className="modal-header bg-info-subtle py-2 px-3">
                                <h6 className="modal-title fw-bold text-dark mb-0">
                                    <i className="fas fa-bell text-info me-2"></i>
                                    Pratinjau Pengingat IDP Tahun {reminderPreviewModal.summary?.period_year} (Dry-Run)
                                </h6>
                                <button
                                    type="button"
                                    className="btn-close"
                                    aria-label="Close"
                                    onClick={() => setReminderPreviewModal(null)}
                                />
                            </div>
                            <div className="modal-body small">
                                <div className="mb-2">
                                    <label className="form-label fw-semibold mb-1">Mode Pengingat</label>
                                    <select
                                        className="form-select form-select-sm"
                                        disabled={sendingIdpReminderId !== null}
                                        value={reminderPreviewModal.mode || 'all'}
                                        onChange={(e) => handleSendIdpReminders(reminderPreviewModal.item, e.target.value)}
                                    >
                                        <option value="all">Semua Kategori Pengingat (All)</option>
                                        <option value="submission">Penyusunan IDP &amp; Aktivasi SKP</option>
                                        <option value="supervisor">Review / Verifikasi Atasan</option>
                                        <option value="quarterly">Evaluasi Triwulanan &amp; L3–L4</option>
                                        <option value="hcdp_eval">Evaluasi HCDP (Pengelola / CLO)</option>
                                        <option value="se_lan_9_2025">Prioritas Target SE LAN 9/2025 (50% &amp; 6%)</option>
                                    </select>
                                </div>
                                <div className="d-flex flex-wrap gap-2 mb-3">
                                    <span className="badge bg-primary-subtle text-primary px-2 py-1">
                                        Akan Dikirim: {reminderPreviewModal.totalWouldSend} Notifikasi
                                    </span>
                                    <span className="badge bg-secondary-subtle text-dark px-2 py-1">
                                        Triwulan Aktif: Q{reminderPreviewModal.summary?.quarter || '-'}
                                    </span>
                                    <span className="badge bg-warning-subtle text-warning-emphasis px-2 py-1">
                                        Dilewati (Cooldown 7 Hari): {reminderPreviewModal.summary?.skipped_recent || 0}
                                    </span>
                                </div>
                                <ul className="list-group list-group-flush border rounded mb-2">
                                    <li className="list-group-item d-flex justify-content-between py-1 px-2">
                                        <span>Pengingat Penyusunan IDP Pegawai</span>
                                        <strong>{reminderPreviewModal.summary?.submission_reminded || 0}</strong>
                                    </li>
                                    <li className="list-group-item d-flex justify-content-between py-1 px-2">
                                        <span>Pengingat Aktivasi SKP / Dialog Kinerja</span>
                                        <strong>{reminderPreviewModal.summary?.skp_activation_reminded || 0}</strong>
                                    </li>
                                    <li className="list-group-item d-flex justify-content-between py-1 px-2">
                                        <span>Pengingat Review / Verifikasi Atasan</span>
                                        <strong>{reminderPreviewModal.summary?.supervisor_reminded || 0}</strong>
                                    </li>
                                    <li className="list-group-item d-flex justify-content-between py-1 px-2">
                                        <span>Pengingat Evaluasi Triwulanan Pegawai</span>
                                        <strong>{reminderPreviewModal.summary?.quarterly_employee_reminded || 0}</strong>
                                    </li>
                                    <li className="list-group-item d-flex justify-content-between py-1 px-2">
                                        <span>Pengingat Penilaian L3–L4 Atasan</span>
                                        <strong>{reminderPreviewModal.summary?.quarterly_supervisor_reminded || 0}</strong>
                                    </li>
                                    <li className="list-group-item d-flex justify-content-between py-1 px-2">
                                        <span>Pengingat Evaluasi HCDP (Pengelola / CLO)</span>
                                        <strong>{reminderPreviewModal.summary?.hcdp_eval_reminded || 0}</strong>
                                    </li>
                                    <li className="list-group-item d-flex justify-content-between py-1 px-2">
                                        <span>Pengingat Target SE LAN 9/2025 (50% &amp; 6%)</span>
                                        <strong>{reminderPreviewModal.summary?.se_lan_reminded || 0}</strong>
                                    </li>
                                </ul>
                                {reminderPreviewModal.totalWouldSend === 0 && (
                                    <div className="alert alert-light border py-2 px-2 mb-0 text-muted">
                                        Tidak ada notifikasi baru yang perlu dikirim saat ini (semua sudah lengkap atau masih dalam masa cooldown 7 hari).
                                    </div>
                                )}
                            </div>
                            <div className="modal-footer py-2 px-3">
                                <button
                                    type="button"
                                    className="btn btn-outline-secondary btn-sm"
                                    onClick={() => setReminderPreviewModal(null)}
                                >
                                    Batal
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    disabled={sendingIdpReminderId !== null || reminderPreviewModal.totalWouldSend === 0}
                                    onClick={handleConfirmSendReminders}
                                >
                                    <i className="fas fa-paper-plane me-1"></i>
                                    {sendingIdpReminderId !== null ? 'Mengirim...' : `Kirim ${reminderPreviewModal.totalWouldSend} Pengingat`}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            {importResultModal && (
                <div
                    className="modal fade show d-block"
                    tabIndex="-1"
                    role="dialog"
                    style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)', zIndex: 1060 }}
                >
                    <div className="modal-dialog modal-lg modal-dialog-centered modal-dialog-scrollable" role="document">
                        <div className="modal-content border-0 shadow">
                            <div className="modal-header bg-warning-subtle py-2 px-3">
                                <h6 className="modal-title fw-bold text-dark mb-0">
                                    <i className="fas fa-exclamation-triangle text-warning me-2"></i>
                                    Detail Hasil Impor: {importResultModal.filename}
                                </h6>
                                <button
                                    type="button"
                                    className="btn-close"
                                    aria-label="Close"
                                    onClick={() => setImportResultModal(null)}
                                />
                            </div>
                            <div className="modal-body small">
                                <div className="mb-2">
                                    <label className="form-label fw-semibold mb-1">Mode Pengingat</label>
                                    <select
                                        className="form-select form-select-sm"
                                        disabled={sendingIdpReminderId !== null}
                                        value={reminderPreviewModal.mode || 'all'}
                                        onChange={(e) => handleSendIdpReminders(reminderPreviewModal.item, e.target.value)}
                                    >
                                        <option value="all">Semua Kategori Pengingat (All)</option>
                                        <option value="submission">Penyusunan IDP &amp; Aktivasi SKP</option>
                                        <option value="supervisor">Review / Verifikasi Atasan</option>
                                        <option value="quarterly">Evaluasi Triwulanan &amp; L3–L4</option>
                                        <option value="hcdp_eval">Evaluasi HCDP (Pengelola / CLO)</option>
                                        <option value="se_lan_9_2025">Prioritas Target SE LAN 9/2025 (50% &amp; 6%)</option>
                                    </select>
                                </div>
                                <div className="d-flex flex-wrap gap-2 mb-3">
                                    <span className="badge bg-success-subtle text-success px-2 py-1">
                                        Baru: {importResultModal.created}
                                    </span>
                                    <span className="badge bg-primary-subtle text-primary px-2 py-1">
                                        Diperbarui: {importResultModal.updated}
                                    </span>
                                    <span className="badge bg-danger-subtle text-danger px-2 py-1">
                                        Baris Dilewati / Error: {importResultModal.errors.length}
                                    </span>
                                </div>

                                {importResultModal.unmatched_units.length > 0 && (
                                    <div className="alert alert-warning py-2 px-3 mb-2">
                                        <div className="fw-semibold mb-1">
                                            Unit Kerja tidak cocok dengan master ({importResultModal.unmatched_units.length}):
                                        </div>
                                        <div className="text-break">
                                            {importResultModal.unmatched_units.join(', ')}
                                        </div>
                                    </div>
                                )}

                                {importResultModal.unmatched_parents.length > 0 && (
                                    <div className="alert alert-warning py-2 px-3 mb-2">
                                        <div className="fw-semibold mb-1">
                                            Kode Induk IKU tidak ditemukan ({importResultModal.unmatched_parents.length}):
                                        </div>
                                        <div className="font-monospace text-break">
                                            {importResultModal.unmatched_parents.join(', ')}
                                        </div>
                                    </div>
                                )}

                                {importResultModal.errors.length > 0 && (
                                    <div>
                                        <div className="fw-semibold mb-1">
                                            Daftar Error per Baris ({importResultModal.errors.length}):
                                        </div>
                                        <ul
                                            className="list-group list-group-flush border rounded"
                                            style={{ maxHeight: '260px', overflowY: 'auto' }}
                                        >
                                            {importResultModal.errors.map((errMsg, idx) => (
                                                <li key={idx} className="list-group-item py-1 px-2 text-danger">
                                                    <span className="text-muted me-2">{idx + 1}.</span>
                                                    {errMsg}
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                )}
                            </div>
                            <div className="modal-footer py-2 px-3">
                                {importResultModal.errors.length > 0 && (
                                    <button
                                        type="button"
                                        className="btn btn-outline-secondary btn-sm"
                                        onClick={() => {
                                            navigator.clipboard?.writeText(importResultModal.errors.join('\n'));
                                            Toast().fire({ icon: 'success', title: 'Daftar error disalin ke clipboard' });
                                        }}
                                    >
                                        <i className="fas fa-copy me-1"></i> Salin Daftar Error
                                    </button>
                                )}
                                <button
                                    type="button"
                                    className="btn btn-primary btn-sm"
                                    onClick={() => setImportResultModal(null)}
                                >
                                    Tutup
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}
            <Footer />
        </div>
    );
}

export default React.memo(CorpuGovernanceAdmin);
