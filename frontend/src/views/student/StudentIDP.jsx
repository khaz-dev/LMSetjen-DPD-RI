import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { jsPDF } from 'jspdf';
import BaseHeader from '../partials/BaseHeader';
import Footer from '../partials/Footer';
import Sidebar from './Partials/Sidebar';
import Header from './Partials/Header';
import { useSidebarCollapse } from './Partials/useSidebarCollapse';
import api from '../../utils/useAxios';
import Toast from '../plugin/Toast';
import { confirmAction } from '../../utils/confirmDialog';
import { SupervisorIDPPanel } from './SupervisorIDP';
import SearchableSelect from '../../components/Common/SearchableSelect';
import EvidencePreviewModal from '../../components/Common/EvidencePreviewModal';
import { RUMPUN_JABATAN_EXAMPLES, detectRumpunFromProfile } from '../../data/idpRumpunExamples';
import { parsePriorityPoints } from '../../utils/priorityPoints';
import './Dashboard.css';
import './StudentIDP.css';

const RELEVANCE_OPTIONS = [
    { value: '1.1', label: '1.1 Arah Pembelajaran Instansi' },
    { value: '1.2', label: '1.2 Dokumen HCDP Instansi' },
    { value: '2.1', label: '2.1 Sasaran Strategis Unit Kerja' },
    { value: '2.2', label: '2.2 Sasaran Program Unit Kerja' },
    { value: '2.3', label: '2.3 Sasaran Kegiatan Unit Kerja' },
    { value: '3.1', label: '3.1 SKP Tahun Berjalan' },
    { value: '3.2', label: '3.2 Penilaian Kinerja Terakhir' },
    { value: '4.1', label: '4.1 Uji Kompetensi Jabatan / SIMANTAP' },
    { value: '4.2', label: '4.2 Self-Assessment Kesenjangan Kompetensi' },
    { value: '5.1', label: '5.1 Gambaran Rencana Karier' },
    { value: '5.2', label: '5.2 Manajemen Talenta ASN Instansi' },
    { value: '5.3', label: '5.3 Kebutuhan Bangkom Karier Tambahan' },
];

const METHOD_OPTIONS = [
    { value: 'FORMAL', label: 'Pembelajaran Formal (Formal Learning)' },
    { value: 'SOCIAL', label: 'Berbasis Lingkungan Sosial (Social Learning)' },
    { value: 'EXPERIENTIAL', label: 'Berbasis Pengalaman (Experiential Learning)' },
];

const PATHWAY_OPTIONS = [
    { value: 'E_LEARNING', label: 'E-Learning (LMS Setjen DPD RI)' },
    { value: 'PELATIHAN', label: 'Pelatihan (Kepemimpinan/Manajerial/Teknis/Fungsional)' },
    { value: 'BIMTEK', label: 'Bimbingan Teknis' },
    { value: 'WORKSHOP_LOKAKARYA', label: 'Workshop / Lokakarya' },
    { value: 'SEMINAR_KONFERENSI', label: 'Seminar / Konferensi / Sarasehan' },
    { value: 'KURSUS', label: 'Kursus' },
    { value: 'PELATIHAN_JARAK_JAUH', label: 'Pelatihan Jarak Jauh' },
    { value: 'PENDIDIKAN_BERJENJANG', label: 'Pendidikan Berjenjang (Diploma/S1/S2/S3)' },
    { value: 'COACHING', label: 'Coaching' },
    { value: 'MENTORING', label: 'Mentoring' },
    { value: 'KOMUNITAS_KEPAKARAN', label: 'Komunitas Belajar Berdasarkan Kepakaran' },
    { value: 'SQUAD_TEAM', label: 'Squad Team (Pokja / Tim Ad Hoc / Akselerasi / Lintas Unit atau Fungsi)' },
    { value: 'PATOK_BANDING', label: 'Patok Banding (Benchmarking / Studi Banding)' },
    { value: 'MAGANG', label: 'Magang' },
    { value: 'DETASERING', label: 'Detasering (Secondment / Penempatan atau Penugasan Sementara)' },
    { value: 'BIMBINGAN_TEMPAT_KERJA', label: 'Bimbingan di Tempat Kerja' },
    { value: 'KOMUNITAS_PROBLEM_SOLVING', label: 'Komunitas Belajar (Problem Solving)' },
    { value: 'RPL', label: 'Rekognisi Pembelajaran Lampau (RPL)' },
];

const PATHWAYS_BY_METHOD = {
    FORMAL: [
        'E_LEARNING',
        'PELATIHAN',
        'BIMTEK',
        'WORKSHOP_LOKAKARYA',
        'SEMINAR_KONFERENSI',
        'KURSUS',
        'PELATIHAN_JARAK_JAUH',
        'PENDIDIKAN_BERJENJANG',
        'RPL',
    ],
    SOCIAL: [
        'COACHING',
        'MENTORING',
        'KOMUNITAS_KEPAKARAN',
        'KOMUNITAS_PROBLEM_SOLVING',
    ],
    EXPERIENTIAL: [
        'SQUAD_TEAM',
        'PATOK_BANDING',
        'MAGANG',
        'DETASERING',
        'BIMBINGAN_TEMPAT_KERJA',
    ],
};

const LEVEL_OPTIONS = [
    { value: 'TEKNIS', label: 'Level Teknis (Lingkup Unit Kerja Sendiri)' },
    { value: 'OPERASIONAL', label: 'Level Operasional (Lintas Bagian / Biro)' },
    { value: 'STRATEGIS', label: 'Level Strategis (Kebijakan Instansi / Nasional)' },
];

const CLASSIFICATION_GUIDANCE = {
    TEKNIS: {
        title: 'Teknis',
        desc: 'Keahlian spesifik bidang tugas/jabatan sesuai SKJ Persesjen 5/2023 (mis. Legislative Drafting, TI, Risalah, Keuangan).',
    },
    MANAJERIAL: {
        title: 'Manajerial',
        desc: 'Kompetensi kepemimpinan, pengambilan keputusan, manajemen perubahan, dan komunikasi organisasi (SIMANTAP).',
    },
    SOSIO_KULTURAL: {
        title: 'Sosio-Kultural',
        desc: 'Kepekaan keberagaman, empati, kolaborasi lintas daerah/unit, dan Perekat Bangsa.',
    },
};

function getRecommendedClassification(relevanceCode) {
    const code = String(relevanceCode || '');
    if (code === '4.1') {
        return { value: 'MANAJERIAL', label: 'Manajerial / Sosio-Kultural', reason: 'Menutup gap SIMANTAP' };
    }
    if (code.startsWith('5.')) {
        return { value: 'MANAJERIAL', label: 'Manajerial', reason: 'Penguatan kesiapan jabatan / talenta' };
    }
    return { value: 'TEKNIS', label: 'Teknis', reason: 'Selaras SKJ jabatan, IKU, & SKP unit' };
}

const METHOD_GUIDANCE = {
    FORMAL: 'Kursus, diklat, bimtek, atau e-learning terstruktur (porsi 10% Model 10–20–70).',
    SOCIAL: 'Coaching, mentoring, atau komunitas belajar bersama pakar/atasan (porsi 20% Model 10–20–70).',
    EXPERIENTIAL: 'Praktik kerja langsung seperti Squad Team, magang, atau patok banding (porsi 70% Model 10–20–70).',
};

const LEVEL_GUIDANCE = {
    TEKNIS: 'Lingkup tugas individu/subbagian sendiri (disarankan untuk Metode Formal / kursus dasar).',
    OPERASIONAL: 'Koordinasi lintas bagian/biro (disarankan untuk Social Coaching atau proyek lintas tim).',
    STRATEGIS: 'Dampak kebijakan instansi/nasional (disarankan untuk Squad Team strategis atau pimpinan).',
};

const TRIWULAN_TEMPLATES = [
    {
        id: 'aligned',
        label: 'Template Sesuai Jadwal',
        plan_execution_alignment:
            'Seluruh kegiatan pembelajaran yang dijadwalkan pada triwulan ini telah dilaksanakan sesuai rencana dan bukti sertifikat/dokumentasi sudah diunggah ke sistem.',
        performance_benefit_notes:
            'Penerapan materi pembelajaran meningkatkan kecepatan analisis, ketepatan penyusunan dokumen kerja, serta kolaborasi tim dalam mendukung target IKU unit.',
    },
    {
        id: 'adjusted',
        label: 'Template Penyesuaian Jadwal',
        plan_execution_alignment:
            'Sebagian kegiatan pembelajaran telah dimulai sesuai rencana; terdapat penyesuaian jadwal untuk beberapa sesi karena prioritas agenda unit kerja dan akan dituntaskan pada triwulan berikutnya.',
        performance_benefit_notes:
            'Pengetahuan awal yang diperoleh sudah mulai diterapkan dalam penyelesaian tugas rutin dan koordinasi lintas subbagian.',
    },
    {
        id: 'impact_iku',
        label: 'Template Dampak ke IKU Unit',
        plan_execution_alignment:
            'Kegiatan belajar Formal, Coaching, dan praktik kerja langsung pada triwulan ini berjalan 100% sesuai target JP dan terverifikasi.',
        performance_benefit_notes:
            'Berkontribusi langsung pada peningkatan kualitas output layanan unit kerja, efisiensi alur kerja, serta berbagi pengetahuan (knowledge sharing) kepada rekan sejawat.',
    },
];

function AutoResizeTextarea({ value, onChange, className = '', minRows = 2, style = {}, ...props }) {
    const textareaRef = useRef(null);

    useEffect(() => {
        const el = textareaRef.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${Math.max(el.scrollHeight, minRows * 22)}px`;
    }, [value, minRows]);

    return (
        <textarea
            ref={textareaRef}
            rows={minRows}
            value={value}
            onChange={(e) => {
                const el = e.target;
                el.style.height = 'auto';
                el.style.height = `${Math.max(el.scrollHeight, minRows * 22)}px`;
                if (onChange) onChange(e);
            }}
            className={className}
            style={{ overflow: 'hidden', resize: 'none', lineHeight: 1.45, ...style }}
            {...props}
        />
    );
}

function StudentIDP() {
    const isCollapsed = useSidebarCollapse();
    const [searchParams, setSearchParams] = useSearchParams();
    const [mainTab, setMainTab] = useState(searchParams.get('tab') === 'team' ? 'team' : 'my-idp');

    const [workspace, setWorkspace] = useState(null);
    const [loading, setLoading] = useState(true);
    const [selectedPeriodId, setSelectedPeriodId] = useState('');
    const [activeStep, setActiveStep] = useState(1);
    const [step1Confirmed, setStep1Confirmed] = useState(false);
    const [saving, setSaving] = useState(false);
    const [previewEvidenceItem, setPreviewEvidenceItem] = useState(null);
    const [uploadEvidenceTarget, setUploadEvidenceTarget] = useState(null);
    const [uploadEvidenceFile, setUploadEvidenceFile] = useState(null);
    const [uploadEvidenceNotes, setUploadEvidenceNotes] = useState('');
    const [showBagianBGlossary, setShowBagianBGlossary] = useState(true);
    const [showBagianCGlossary, setShowBagianCGlossary] = useState(true);
    const [showBagianDEGlossary, setShowBagianDEGlossary] = useState(true);
    const [selectedRumpunId, setSelectedRumpunId] = useState(RUMPUN_JABATAN_EXAMPLES[0].id);
    const [showRumpunGuide, setShowRumpunGuide] = useState(true);
    const [previewBagianCKey, setPreviewBagianCKey] = useState('formal');
    const [showBagianCPreview, setShowBagianCPreview] = useState(false);
    const [customTimeframeMode, setCustomTimeframeMode] = useState(false);

    // Bagian B state
    const [analysisForm, setAnalysisForm] = useState({
        analysis_1_1_org_learning: '',
        analysis_1_2_hcdp_ref: '',
        analysis_2_1_strategic_goal: '',
        analysis_2_2_program_goal: '',
        analysis_2_3_activity_goal: '',
        analysis_3_1_current_skp: '',
        analysis_3_2_last_eval: '',
        analysis_5_1_career_overview: '',
        analysis_5_2_talent_info: '',
        analysis_5_3_career_comp_need: '',
        self_manajerial: '',
        self_soskul: '',
        self_teknis: '',
    });

    // AI Assistant state
    const [aiLoading, setAiLoading] = useState(false);
    const [aiResult, setAiResult] = useState(null);
    const [showPriorityInfo, setShowPriorityInfo] = useState(false);

    // Bagian E: Evaluasi Triwulanan
    const [triwulanForm, setTriwulanForm] = useState({
        quarter: 1,
        plan_execution_alignment: '',
        performance_benefit_notes: '',
    });

    const getDefaultTimeframe = (cycleYear) => {
        const yr = cycleYear || Math.max(2027, new Date().getFullYear());
        return `Triwulan I ${yr}`;
    };

    const [editingItemId, setEditingItemId] = useState(null);
    const [showAllSkjTeknis, setShowAllSkjTeknis] = useState(false);

    // Bagian C Plan Item form
    const [itemForm, setItemForm] = useState({
        relevance_code: '4.2',
        learning_goal: '',
        learning_output: '',
        competency_category: 'TEKNIS',
        competency: '',
        competency_description: '',
        hcdp_program: '',
        method: 'FORMAL',
        pathway: 'E_LEARNING',
        learning_source: 'LMSetjen DPD RI',
        linked_course: '',
        linked_forum_topic: '',
        planned_timeframe: getDefaultTimeframe(),
        proposed_level: 'TEKNIS',
        proposed_executor: '',
        target_jp: 20,
    });

    const loadWorkspace = useCallback(async (periodId = '') => {
        setLoading(true);
        try {
            const url = periodId ? `corpu/idp/my-workspace/?period_id=${periodId}` : 'corpu/idp/my-workspace/';
            const res = await api.get(url);
            const data = res.data;
            setWorkspace(data);
            if (data.selected_period && !periodId) {
                setSelectedPeriodId(String(data.selected_period.id));
            }
            if (data.profile_snapshot) {
                setSelectedRumpunId(
                    detectRumpunFromProfile(
                        data.profile_snapshot.jabatan || '',
                        data.profile_snapshot.unit_kerja || ''
                    )
                );
            }
            if (data.selected_period?.year) {
                setItemForm((prev) => ({
                    ...prev,
                    planned_timeframe: prev.planned_timeframe && prev.planned_timeframe.includes(String(data.selected_period.year))
                        ? prev.planned_timeframe
                        : getDefaultTimeframe(data.selected_period.year),
                }));
            }
            if (data.idp) {
                const sa = data.idp.analysis_4_2_self_assessment || {};
                setAnalysisForm({
                    analysis_1_1_org_learning: data.idp.analysis_1_1_org_learning || '',
                    analysis_1_2_hcdp_ref: data.idp.analysis_1_2_hcdp_ref || '',
                    analysis_2_1_strategic_goal: data.idp.analysis_2_1_strategic_goal || '',
                    analysis_2_2_program_goal: data.idp.analysis_2_2_program_goal || '',
                    analysis_2_3_activity_goal: data.idp.analysis_2_3_activity_goal || '',
                    analysis_3_1_current_skp: data.idp.analysis_3_1_current_skp || '',
                    analysis_3_2_last_eval: data.idp.analysis_3_2_last_eval || '',
                    analysis_5_1_career_overview: data.idp.analysis_5_1_career_overview || '',
                    analysis_5_2_talent_info: data.idp.analysis_5_2_talent_info || '',
                    analysis_5_3_career_comp_need: data.idp.analysis_5_3_career_comp_need || '',
                    self_manajerial: sa.manajerial || '',
                    self_soskul: sa.soskul || '',
                    self_teknis: sa.teknis || '',
                });
            }
        } catch (err) {
            Toast().fire({ icon: 'error', title: 'Gagal memuat workspace IDP Anda' });
        } finally {
            setLoading(false);
        }
    }, [api]);

    useEffect(() => {
        loadWorkspace();
    }, [loadWorkspace]);

    const handleCreateDraft = async (carryOverUnfinished = false) => {
        if (!workspace?.selected_period?.id) return;
        setSaving(true);
        try {
            await api.post('corpu/idp/documents/', {
                period: workspace.selected_period.id,
                carry_over_unfinished: Boolean(carryOverUnfinished),
            });
            Toast().fire({
                icon: 'success',
                title: carryOverUnfinished
                    ? 'Draf Formulir 1 IDP dibuat & butir belum tuntas tahun sebelumnya berhasil ditarik!'
                    : 'Draf Formulir 1 IDP berhasil dibuat',
            });
            window.dispatchEvent(new Event('corpu-alerts-updated'));
            loadWorkspace(selectedPeriodId);
        } catch (err) {
            Toast().fire({ icon: 'error', title: err?.response?.data?.error || 'Gagal membuat draf IDP' });
        } finally {
            setSaving(false);
        }
    };

    const handleCarryOverPrevious = async () => {
        if (!workspace?.idp?.id) return;
        setSaving(true);
        try {
            const res = await api.post(`corpu/idp/documents/${workspace.idp.id}/carry-over/`);
            const added = res.data?.added_count || 0;
            Toast().fire({
                icon: added > 0 ? 'success' : 'info',
                title: added > 0
                    ? `${added} butir belum tuntas dari tahun sebelumnya berhasil ditarik ke Bagian C!`
                    : 'Seluruh butir belum tuntas tahun sebelumnya sudah ada pada Bagian C.',
            });
            loadWorkspace(selectedPeriodId);
        } catch (err) {
            Toast().fire({ icon: 'error', title: err?.response?.data?.error || 'Gagal menarik butir tahun sebelumnya' });
        } finally {
            setSaving(false);
        }
    };

    const handleDeleteDraft = async () => {
        if (!workspace?.idp?.id) return;
        const ok = await confirmAction({
            title: 'Batalkan & Hapus Draf IDP?',
            text: 'Draf Formulir 1 IDP beserta seluruh butir rencana di dalamnya akan dihapus dan Anda kembali ke halaman awal.',
            confirmText: 'Ya, Batalkan Draf',
            cancelText: 'Kembali',
        });
        if (!ok) return;
        setSaving(true);
        try {
            await api.delete(`corpu/idp/documents/${workspace.idp.id}/`);
            Toast().fire({ icon: 'info', title: 'Draf IDP dibatalkan, kembali ke halaman awal' });
            setActiveStep(1);
            setShowPriorityInfo(false);
            loadWorkspace(selectedPeriodId);
        } catch (err) {
            Toast().fire({ icon: 'error', title: err?.response?.data?.error || 'Gagal menghapus draf IDP' });
        } finally {
            setSaving(false);
        }
    };

    const saveAnalysisData = async () => {
        if (!workspace?.idp?.id) return false;
        setSaving(true);
        try {
            await api.patch(`corpu/idp/documents/${workspace.idp.id}/`, {
                analysis_1_1_org_learning: analysisForm.analysis_1_1_org_learning,
                analysis_1_2_hcdp_ref: analysisForm.analysis_1_2_hcdp_ref,
                analysis_2_1_strategic_goal: analysisForm.analysis_2_1_strategic_goal,
                analysis_2_2_program_goal: analysisForm.analysis_2_2_program_goal,
                analysis_2_3_activity_goal: analysisForm.analysis_2_3_activity_goal,
                analysis_3_1_current_skp: analysisForm.analysis_3_1_current_skp,
                analysis_3_2_last_eval: analysisForm.analysis_3_2_last_eval,
                analysis_4_2_self_assessment: {
                    manajerial: analysisForm.self_manajerial,
                    soskul: analysisForm.self_soskul,
                    teknis: analysisForm.self_teknis,
                },
                analysis_5_1_career_overview: analysisForm.analysis_5_1_career_overview,
                analysis_5_2_talent_info: simantapTalentLine,
                analysis_5_3_career_comp_need: analysisForm.analysis_5_3_career_comp_need,
            });
            await loadWorkspace(selectedPeriodId);
            return true;
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menyimpan Bagian B IDP' });
            return false;
        } finally {
            setSaving(false);
        }
    };

    const handleSaveAnalysis = async (e) => {
        e.preventDefault();
        if (!workspace?.idp?.id) return;
        if (filledPilarCount === 0) {
            Toast().fire({
                icon: 'warning',
                title: 'Harap isi minimal 1 Pilar pada Bagian B terlebih dahulu sebelum melanjutkan ke Bagian C.',
            });
            return;
        }
        const ok = await confirmAction({
            title: 'Simpan & Lanjut ke Bagian C?',
            text: `Anda telah mengisi ${filledPilarCount} dari 5 Pilar pada Bagian B. Apakah Anda yakin dengan informasi tersebut untuk melanjutkan ke Langkah 3 (Bagian C)?`,
            confirmText: 'Ya, Simpan & Lanjut',
        });
        if (!ok) return;
        const saved = await saveAnalysisData();
        if (saved) {
            Toast().fire({ icon: 'success', title: 'Diagnosis Kebutuhan (Bagian B) tersimpan' });
            setActiveStep(3);
        }
    };

    const activeRumpun = RUMPUN_JABATAN_EXAMPLES.find((r) => r.id === selectedRumpunId) || RUMPUN_JABATAN_EXAMPLES[0];

    const handleStepTransition = async (targetStep) => {
        if (targetStep === activeStep) return;

        // 1. Gerbang ketat: Langkah 5 hanya terbuka setelah disahkan CLO
        if (targetStep === 5 && !isStep5Unlocked) {
            Toast().fire({
                icon: 'warning',
                title: 'Langkah 5 (Bagian D–E: SKP & Triwulan) baru terbuka setelah IDP disetujui Atasan, diverifikasi Kelompok Keahlian, dan disahkan oleh CLO.',
            });
            return;
        }

        // 2. Izinkan mundur ke langkah sebelumnya yang sudah terbuka
        if (targetStep < activeStep) {
            setActiveStep(targetStep);
            return;
        }

        // 3. Cegah lompat lebih dari 1 langkah ke depan jika langkah tujuan belum terbuka
        if (targetStep === 2 && activeStep === 1) {
            setStep1Confirmed(true);
            setActiveStep(2);
            return;
        }
        if (targetStep === 3 && !isStep3Unlocked) {
            if (activeStep !== 2) {
                Toast().fire({
                    icon: 'warning',
                    title: 'Harap selesaikan Langkah 1 (Bagian A) dan simpan Langkah 2 (Bagian B) terlebih dahulu sebelum membuka Langkah 3.',
                });
                return;
            }
            if (filledPilarCount === 0) {
                Toast().fire({
                    icon: 'warning',
                    title: 'Harap isi minimal 1 Pilar pada Bagian B terlebih dahulu sebelum melanjutkan ke Bagian C.',
                });
                return;
            }
            const ok = await confirmAction({
                title: 'Lanjut ke Langkah 3 (Bagian C)?',
                text: `Anda telah mengisi ${filledPilarCount} dari 5 Pilar pada Bagian B. Apakah Anda sudah yakin dengan informasi ini? Data Bagian B akan disimpan.`,
                confirmText: 'Ya, Simpan & Lanjut',
            });
            if (!ok) return;
            const saved = await saveAnalysisData();
            if (!saved) return;
            setActiveStep(3);
            return;
        }
        if (targetStep === 4 && !isStep4Unlocked) {
            if (activeStep !== 3) {
                Toast().fire({
                    icon: 'warning',
                    title: 'Harap selesaikan Langkah 2 (Bagian B) dan susun minimal 1 rencana pada Langkah 3 (Bagian C) sebelum membuka Langkah 4.',
                });
                return;
            }
            if (planItems.length === 0) {
                Toast().fire({
                    icon: 'warning',
                    title: 'Tambahkan minimal 1 butir rencana pengembangan kompetensi pada Bagian C sebelum melanjutkan.',
                });
                return;
            }
        }

        // 4. Konfirmasi sebelum melangkah maju saat draf/revisi masih dapat diedit
        if (isEditable && activeStep === 2 && targetStep === 3) {
            if (filledPilarCount === 0) {
                Toast().fire({
                    icon: 'warning',
                    title: 'Harap isi minimal 1 Pilar pada Bagian B terlebih dahulu sebelum melanjutkan ke Bagian C.',
                });
                return;
            }
            const ok = await confirmAction({
                title: 'Simpan & Lanjut ke Langkah 3 (Bagian C)?',
                text: `Anda telah mengisi ${filledPilarCount} dari 5 Pilar pada Bagian B. Apakah Anda sudah yakin dengan informasi ini?`,
                confirmText: 'Ya, Simpan & Lanjut',
            });
            if (!ok) return;
            const saved = await saveAnalysisData();
            if (!saved) return;
        } else if (isEditable && activeStep === 3 && targetStep === 4) {
            if (planItems.length === 0) {
                Toast().fire({
                    icon: 'warning',
                    title: 'Tambahkan minimal 1 butir rencana pengembangan kompetensi pada Bagian C sebelum melanjutkan.',
                });
                return;
            }
            const ok = await confirmAction({
                title: 'Lanjut ke Langkah 4 (Dialog Kinerja & Ajukan)?',
                text: `Anda telah menyusun ${planItems.length} butir rencana (${totalTargetJp} JP). Apakah Anda sudah yakin dengan usulan rencana ini?`,
                confirmText: 'Ya, Lanjutkan',
            });
            if (!ok) return;
        }

        setActiveStep(targetStep);
    };

    const handleApplyRumpunBagianB = () => {
        const ex = activeRumpun.bagianB;
        setAnalysisForm((prev) => ({
            ...prev,
            analysis_1_1_org_learning: prev.analysis_1_1_org_learning || ex.analysis_1_1_org_learning || '',
            analysis_3_1_current_skp: prev.analysis_3_1_current_skp || ex.analysis_3_1_current_skp || '',
            analysis_3_2_last_eval: prev.analysis_3_2_last_eval || ex.analysis_3_2_last_eval || '',
            self_manajerial: prev.self_manajerial || ex.self_manajerial || '',
            self_soskul: prev.self_soskul || ex.self_soskul || '',
            self_teknis: prev.self_teknis || ex.self_teknis || '',
            analysis_5_1_career_overview: prev.analysis_5_1_career_overview || ex.analysis_5_1_career_overview || '',
            analysis_5_3_career_comp_need: prev.analysis_5_3_career_comp_need || ex.analysis_5_3_career_comp_need || '',
        }));
        Toast().fire({ icon: 'success', title: `Contoh ${activeRumpun.code} diterapkan ke kolom kosong Bagian B` });
    };

    const handleAskAI = async () => {
        if (!workspace?.idp?.id) return;
        setAiLoading(true);
        try {
            const res = await api.post(`corpu/idp/documents/${workspace.idp.id}/ai-recommend/`);
            setAiResult(res.data);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menjalankan analisis Manta AI' });
        } finally {
            setAiLoading(false);
        }
    };

    const resetItemForm = (cycleYear) => {
        setEditingItemId(null);
        setCustomTimeframeMode(false);
        setItemForm({
            relevance_code: '4.2',
            learning_goal: '',
            learning_output: '',
            competency_category: 'TEKNIS',
            competency: '',
            competency_description: '',
            hcdp_program: '',
            method: 'FORMAL',
            pathway: 'E_LEARNING',
            learning_source: 'LMSetjen DPD RI',
            linked_course: '',
            linked_forum_topic: '',
            planned_timeframe: getDefaultTimeframe(cycleYear || workspace?.selected_period?.year),
            proposed_level: 'TEKNIS',
            proposed_executor: '',
            target_jp: 20,
        });
    };

    const handleEditPlanItem = (it) => {
        setEditingItemId(it.id);
        const tf = it.planned_timeframe || getDefaultTimeframe(workspace?.selected_period?.year);
        setCustomTimeframeMode(!timeframeOptions.includes(tf));
        setItemForm({
            relevance_code: it.relevance_code || '4.2',
            learning_goal: it.learning_goal || '',
            learning_output: it.learning_output || '',
            competency_category: it.competency_category || 'TEKNIS',
            competency: it.competency ? String(it.competency) : '',
            competency_description: it.competency_description || '',
            hcdp_program: it.hcdp_program ? String(it.hcdp_program) : '',
            method: it.method || 'FORMAL',
            pathway: it.pathway || 'E_LEARNING',
            learning_source: it.learning_source || 'LMSetjen DPD RI',
            linked_course: it.linked_course ? String(it.linked_course) : '',
            linked_forum_topic: it.linked_forum_topic ? String(it.linked_forum_topic) : '',
            planned_timeframe: it.planned_timeframe || getDefaultTimeframe(workspace?.selected_period?.year),
            proposed_level: it.proposed_level || 'TEKNIS',
            proposed_executor: it.proposed_executor || '',
            target_jp: it.target_jp ?? 20,
        });
    };

    const handleAddPlanItem = async (e) => {
        e.preventDefault();
        if (!workspace?.idp?.id) return;
        setSaving(true);
        const payload = {
            ...itemForm,
            idp: workspace.idp.id,
            competency: itemForm.competency || null,
            hcdp_program: itemForm.hcdp_program || null,
            linked_course: itemForm.linked_course || null,
            linked_forum_topic: itemForm.linked_forum_topic || null,
            target_jp: Number(itemForm.target_jp || 0),
        };
        try {
            if (editingItemId) {
                await api.patch(`corpu/idp/plan-items/${editingItemId}/`, payload);
                Toast().fire({ icon: 'success', title: 'Butir rencana pembelajaran diperbarui' });
            } else {
                await api.post('corpu/idp/plan-items/', payload);
                Toast().fire({ icon: 'success', title: 'Butir rencana pembelajaran ditambahkan' });
            }
            resetItemForm(workspace?.selected_period?.year);
            loadWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: editingItemId ? 'Gagal memperbarui butir rencana IDP' : 'Gagal menambah butir rencana IDP' });
        } finally {
            setSaving(false);
        }
    };

    const handleDeletePlanItem = async (id) => {
        const ok = await confirmAction({
            title: 'Hapus Butir Rencana?',
            text: 'Butir rencana pengembangan kompetensi ini akan dihapus dari draf IDP Anda.',
            confirmText: 'Ya, Hapus',
        });
        if (!ok) return;
        try {
            await api.delete(`corpu/idp/plan-items/${id}/`);
            Toast().fire({ icon: 'success', title: 'Butir rencana dihapus' });
            loadWorkspace(selectedPeriodId);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menghapus butir rencana' });
        }
    };

    const handleSubmitToSupervisor = async () => {
        if (!workspace?.idp?.id) return;
        if (!snap.atasan_nama) {
            Toast().fire({
                icon: 'warning',
                title: 'Atasan Langsung belum diatur. Perbarui di Edit Profil → Tab Kepegawaian DPD RI terlebih dahulu.',
            });
            return;
        }
        if (diagnosisPilarsFilled === 0) {
            Toast().fire({
                icon: 'warning',
                title: 'Lengkapi minimal 1 pilar Diagnosis Kebutuhan (Bagian B) sebelum mengajukan.',
            });
            setActiveStep(2);
            return;
        }
        if (planItems.length === 0) {
            Toast().fire({
                icon: 'warning',
                title: 'Tambahkan minimal 1 butir rencana belajar di Bagian C sebelum mengajukan.',
            });
            setActiveStep(3);
            return;
        }
        if (totalTargetJp < 20) {
            Toast().fire({
                icon: 'warning',
                title: `Total target belajar baru ${totalTargetJp} JP (minimal 20 JP/tahun). Lengkapi di Bagian C.`,
            });
            setActiveStep(3);
            return;
        }

        const warnings = [];
        if (!(formalCount > 0 && (socialCount > 0 || experientialCount > 0))) {
            warnings.push('Komposisi Model 10–20–70 belum beragam (disarankan memadukan Formal dengan Social/Experiential).');
        }
        if (diagnosisPilarsFilled < 3) {
            warnings.push(`Diagnosis Bagian B baru terisi ${diagnosisPilarsFilled}/5 pilar.`);
        }
        const warningText = warnings.length > 0
            ? `Catatan pengingat: ${warnings.join(' ')} Setelah diajukan, draf dikunci selama proses Dialog Kinerja hingga disetujui atau dikembalikan untuk revisi.`
            : 'Setelah diajukan, draf dikunci selama proses Dialog Kinerja hingga disetujui atau dikembalikan untuk revisi.';

        const ok = await confirmAction({
            title: 'Ajukan IDP ke Atasan Langsung?',
            text: warningText,
            confirmText: 'Ya, Ajukan Sekarang',
            icon: warnings.length > 0 ? 'warning' : 'question',
            confirmButtonColor: '#198754',
        });
        if (!ok) return;
        setSaving(true);
        try {
            await api.post(`corpu/idp/documents/${workspace.idp.id}/submit-supervisor/`);
            Toast().fire({ icon: 'success', title: 'IDP diajukan ke Atasan Langsung untuk Dialog Kinerja!' });
            loadWorkspace(selectedPeriodId);
        } catch (err) {
            Toast().fire({ icon: 'error', title: err?.response?.data?.error || 'Gagal mengajukan IDP' });
        } finally {
            setSaving(false);
        }
    };

    const handleExportIDPExcel = async () => {
        if (!workspace?.idp?.id) return;
        try {
            const res = await api.get(`corpu/idp/documents/${workspace.idp.id}/skp-export/`, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `Formulir_1_IDP_${workspace.selected_period?.year || ''}.xlsx`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal mengekspor Formulir 1 IDP' });
        }
    };

    const handleUploadEvidence = async (itemId, file, notes = '') => {
        if (!file) return;
        const ext = (file.name || '').split('.').pop()?.toLowerCase();
        if (!['pdf', 'jpg', 'jpeg', 'png'].includes(ext)) {
            Toast().fire({ icon: 'warning', title: 'Format file harus PDF, JPG, JPEG, atau PNG.' });
            return;
        }
        if (file.size > 5 * 1024 * 1024) {
            Toast().fire({ icon: 'warning', title: 'Ukuran file maksimal 5 MB.' });
            return;
        }
        const formData = new FormData();
        formData.append('evidence_file', file);
        if (notes !== undefined) {
            formData.append('evidence_notes', notes);
        }
        setSaving(true);
        try {
            await api.post(`corpu/idp/plan-items/${itemId}/upload-evidence/`, formData, {
                headers: { 'Content-Type': 'multipart/form-data' },
            });
            Toast().fire({ icon: 'success', title: 'Bukti pembelajaran berhasil diunggah (menunggu verifikasi KK/CLO)' });
            setUploadEvidenceTarget(null);
            setUploadEvidenceFile(null);
            setUploadEvidenceNotes('');
            window.dispatchEvent(new Event('corpu-alerts-updated'));
            loadWorkspace(selectedPeriodId);
        } catch (err) {
            Toast().fire({ icon: 'error', title: err?.response?.data?.error || 'Gagal mengunggah bukti pembelajaran' });
        } finally {
            setSaving(false);
        }
    };

    const handleDeleteEvidence = async (item) => {
        if (!item?.id) return;
        const ok = await confirmAction({
            title: 'Hapus File Bukti / RPL?',
            text: `File bukti untuk "${item.competency_description}" akan dihapus permanen dari server. Anda dapat mengunggah ulang bukti yang baru setelahnya.`,
            confirmText: 'Ya, Hapus Permanen',
            cancelText: 'Batal',
            icon: 'warning',
        });
        if (!ok) return;
        setSaving(true);
        try {
            await api.delete(`corpu/idp/plan-items/${item.id}/delete-evidence/`);
            Toast().fire({ icon: 'success', title: 'File bukti berhasil dihapus dari server' });
            setPreviewEvidenceItem(null);
            window.dispatchEvent(new Event('corpu-alerts-updated'));
            loadWorkspace(selectedPeriodId);
        } catch (err) {
            Toast().fire({ icon: 'error', title: err?.response?.data?.error || 'Gagal menghapus file bukti' });
        } finally {
            setSaving(false);
        }
    };

    const handlePrintPDF = () => {
        if (!idp) return;
        const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
        const pageW = 297;
        const margin = 12;
        const usableW = pageW - margin * 2;
        let y = 14;

        const ensureSpace = (neededH) => {
            if (y + neededH > 194) {
                doc.addPage();
                y = 14;
            }
        };

        // Kop Resmi
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(12);
        doc.setTextColor(30, 58, 138);
        doc.text('SEKRETARIAT JENDERAL DEWAN PERWAKILAN DAERAH REPUBLIK INDONESIA', pageW / 2, y, { align: 'center' });
        y += 5.5;
        doc.setFontSize(10.5);
        doc.setTextColor(15, 23, 42);
        doc.text('FORMULIR 1 — RENCANA PENGEMBANGAN KOMPETENSI ASN (IDP)', pageW / 2, y, { align: 'center' });
        y += 4.5;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(71, 85, 105);
        doc.text('Mengacu Kepka LAN Nomor 605/K.1/HKM.02.2/2025, SE Kepala LAN Nomor 9/K.1/HKM.02.2/2025, & Persesjen HCDP Setjen DPD RI', pageW / 2, y, { align: 'center' });
        y += 3.5;
        doc.setDrawColor(30, 58, 138);
        doc.setLineWidth(0.6);
        doc.line(margin, y, pageW - margin, y);
        y += 5;

        // Identitas Pegawai (2 kolom sejajar)
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        const leftMeta = [
            `Nama / NIP      : ${snap.nama || '-'} (${snap.nip || '-'})`,
            `Jabatan / Gol   : ${snap.jabatan || '-'} / ${snap.pangkat_golongan || '-'}`,
            `Unit Kerja      : ${snap.unit_kerja || '-'}`,
        ];
        const rightMeta = [
            `Periode IDP     : ${workspace?.selected_period?.title || '-'}`,
            `Status Dokumen  : ${idp.status_display || '-'}`,
            `Atasan Langsung : ${snap.atasan_nama || '-'} (${snap.atasan_nip || '-'})`,
        ];
        leftMeta.forEach((txt, i) => {
            doc.text(doc.splitTextToSize(txt, 132), margin, y + i * 4.5);
        });
        rightMeta.forEach((txt, i) => {
            doc.text(doc.splitTextToSize(txt, 132), margin + 138, y + i * 4.5);
        });
        y += 16;

        // Tabel Bagian C: Rencana Pengembangan Kompetensi
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(30, 58, 138);
        doc.text('BAGIAN C — RENCANA PENGEMBANGAN KOMPETENSI INDIVIDU', margin, y);
        y += 3.5;

        const cols = [
            { label: 'No', w: 9, align: 'center' },
            { label: 'Kode', w: 13, align: 'center' },
            { label: 'Kompetensi & Tujuan Pembelajaran', w: 80, align: 'left' },
            { label: 'Klasifikasi', w: 24, align: 'center' },
            { label: 'Metode & Jalur', w: 40, align: 'left' },
            { label: 'Sumber / Kursus LMS', w: 44, align: 'left' },
            { label: 'Jadwal', w: 24, align: 'center' },
            { label: 'Level & Prioritas', w: 23, align: 'center' },
            { label: 'JP (Tgt/Real)', w: 16, align: 'center' },
        ];

        const drawTableHeader = () => {
            doc.setFillColor(30, 58, 138);
            doc.setDrawColor(203, 213, 225);
            doc.setLineWidth(0.2);
            doc.rect(margin, y, usableW, 8, 'F');
            doc.setFont('helvetica', 'bold');
            doc.setFontSize(8);
            doc.setTextColor(255, 255, 255);
            let x = margin;
            cols.forEach((col) => {
                doc.rect(x, y, col.w, 8);
                doc.text(col.label, x + col.w / 2, y + 5.2, { align: 'center' });
                x += col.w;
            });
            y += 8;
        };

        drawTableHeader();

        const items = idp.plan_items || [];
        let sumTargetJp = 0;
        let sumRealJp = 0;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);

        items.forEach((it, idx) => {
            const tJp = Number(it.target_jp || 0);
            const rJp = Number(it.realized_jp || 0);
            sumTargetJp += tJp;
            sumRealJp += rJp;
            const cellTexts = [
                String(idx + 1),
                it.relevance_code || '-',
                `${it.competency_description || '-'}\nTujuan: ${it.learning_goal || '-'}${it.learning_output ? `\nOutput: ${it.learning_output}` : ''}`,
                it.competency_category === 'TEKNIS' ? 'Teknis' : it.competency_category === 'MANAJERIAL' ? 'Manajerial' : 'Sosio-Kultural',
                `${it.verified_method || it.method}\n${it.pathway_display || '-'}`,
                it.linked_course_title || it.learning_source || '-',
                it.planned_timeframe || '-',
                `${it.verified_level || it.proposed_level || '-'}\n(${it.priority || '-'})`,
                `${tJp} / ${rJp} JP`,
            ];
            const wrapped = cellTexts.map((txt, cIdx) => doc.splitTextToSize(String(txt), cols[cIdx].w - 3));
            const maxLines = Math.max(...wrapped.map((arr) => arr.length));
            const rowH = Math.max(8, maxLines * 3.8 + 3);
            if (y + rowH > 192) {
                doc.addPage();
                y = 14;
                drawTableHeader();
                doc.setFont('helvetica', 'normal');
                doc.setFontSize(7.8);
            }
            if (idx % 2 === 1) {
                doc.setFillColor(248, 250, 252);
                doc.rect(margin, y, usableW, rowH, 'F');
            }
            doc.setDrawColor(203, 213, 225);
            doc.setTextColor(15, 23, 42);
            let x = margin;
            wrapped.forEach((lines, cIdx) => {
                doc.rect(x, y, cols[cIdx].w, rowH);
                const align = cols[cIdx].align;
                const textX = align === 'center' ? x + cols[cIdx].w / 2 : x + 1.5;
                doc.text(lines, textX, y + 4.2, { align });
                x += cols[cIdx].w;
            });
            y += rowH;
        });

        // Baris Total JP
        ensureSpace(9);
        doc.setFillColor(226, 232, 240);
        doc.rect(margin, y, usableW, 7.5, 'FD');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.2);
        doc.text(`TOTAL (${items.length} BUTIR RENCANA)`, margin + usableW - 22, y + 5, { align: 'right' });
        doc.text(`${sumTargetJp} / ${sumRealJp} JP`, margin + usableW - 8, y + 5, { align: 'center' });
        y += 12;

        // Bagian D: Cascading SKP & Ekspektasi Pimpinan
        const expLines = doc.splitTextToSize(`Ekspektasi Khusus Pimpinan (Nilai Kompeten): ${idp.skp_expectation_notes || '-'}`, usableW - 6);
        const boxH = Math.max(14, expLines.length * 4 + 9);
        ensureSpace(boxH + 34);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(30, 58, 138);
        doc.text('BAGIAN D — RINGKASAN CASCADING SKP (e-KINERJA BKN)', margin, y);
        y += 3;
        doc.setFillColor(241, 245, 249);
        doc.setDrawColor(203, 213, 225);
        doc.rect(margin, y, usableW, boxH, 'FD');
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.2);
        doc.setTextColor(15, 23, 42);
        doc.text(`RHK: Pelaksanaan Pengembangan Kompetensi  |  Kuantitas: ${items.length} Program (${sumTargetJp} JP)  |  Kualitas: 100% Sesuai Rencana`, margin + 3, y + 5);
        doc.text(expLines, margin + 3, y + 10);
        y += boxH + 8;

        // Blok Tanda Tangan 2 Kolom Sejajar
        ensureSpace(28);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.text('Pegawai ASN,', margin + 30, y, { align: 'center' });
        doc.text('Atasan Langsung,', pageW - margin - 45, y, { align: 'center' });
        y += 16;
        doc.setFont('helvetica', 'bold');
        doc.text(snap.nama || '-', margin + 30, y, { align: 'center' });
        doc.text(snap.atasan_nama || '-', pageW - margin - 45, y, { align: 'center' });
        y += 4;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        doc.text(`NIP. ${snap.nip || '-'}`, margin + 30, y, { align: 'center' });
        doc.text(`NIP. ${snap.atasan_nip || '-'}`, pageW - margin - 45, y, { align: 'center' });

        doc.save(`Formulir_1_IDP_${workspace?.selected_period?.year || ''}_${snap.nip || idp.id}.pdf`);
    };

    const handleActivateSKP = async () => {
        if (!workspace?.idp?.id) return;
        setSaving(true);
        try {
            await api.post(`corpu/idp/documents/${workspace.idp.id}/skp-export/`);
            Toast().fire({ icon: 'success', title: 'IDP telah diaktifkan & dituangkan ke SKP!' });
            window.dispatchEvent(new Event('corpu-alerts-updated'));
            loadWorkspace(selectedPeriodId);
        } catch (err) {
            Toast().fire({ icon: 'error', title: err?.response?.data?.error || 'Gagal mengaktifkan SKP' });
        } finally {
            setSaving(false);
        }
    };

    const handleSaveTriwulan = async (e) => {
        e.preventDefault();
        if (!workspace?.idp?.id) return;
        const evals = workspace.idp.quarterly_evaluations || [];
        const maxScoredQ = Math.max(
            0,
            ...evals
                .filter((ev) => ev.kirkpatrick_l3_behavior_score || ev.kirkpatrick_l4_impact_score)
                .map((ev) => Number(ev.quarter || 0))
        );
        const visibleQs = [1, 2, 3, 4].filter((q) => evals.some((x) => Number(x.quarter) === q) || q >= maxScoredQ);
        const targetQuarter = visibleQs.includes(Number(triwulanForm.quarter))
            ? Number(triwulanForm.quarter)
            : (visibleQs[visibleQs.length - 1] || 1);
        const existingQ = evals.find((x) => Number(x.quarter) === targetQuarter);
        if (existingQ?.kirkpatrick_l3_behavior_score || existingQ?.kirkpatrick_l4_impact_score) {
            Toast().fire({
                icon: 'warning',
                title: `Evaluasi Triwulan ${targetQuarter} sudah dinilai Atasan dan dikunci.`,
            });
            return;
        }
        const isUpdateQ = Boolean(existingQ);
        const currentItems = workspace.idp.plan_items || [];
        const hasAnyRealization = currentItems.some(
            (x) => x.is_completed || x.evidence_verified || x.evidence_file || x.evidence_url
        );
        const ok = await confirmAction({
            title: isUpdateQ
                ? `Kirim Update Evaluasi Triwulan ${targetQuarter} ke Atasan?`
                : `Kirim Evaluasi Triwulan ${targetQuarter} ke Atasan?`,
            text: hasAnyRealization
                ? `Laporan kemajuan Bagian E untuk Triwulan ${targetQuarter} akan disimpan dan diteruskan ke Atasan Langsung untuk penilaian Kirkpatrick L3–L4.`
                : `Perhatian: Anda belum menyelesaikan kursus LMS atau mengunggah bukti/RPL di Bagian C (0 JP). Disarankan mengunggah bukti di Bagian C terlebih dahulu agar laporan Triwulan ${targetQuarter} berbasis bukti, atau lanjutkan jika hanya melaporkan kendala/penjadwalan.`,
            confirmText: isUpdateQ ? 'Ya, Kirim Update' : 'Ya, Kirim ke Atasan',
            cancelText: 'Periksa Lagi',
            icon: hasAnyRealization ? 'question' : 'warning',
        });
        if (!ok) return;
        setSaving(true);
        try {
            await api.post('corpu/idp/quarterly-evaluations/', {
                idp: workspace.idp.id,
                ...triwulanForm,
                quarter: targetQuarter,
            });
            Toast().fire({
                icon: 'success',
                title: isUpdateQ
                    ? `Update Evaluasi Triwulan ${targetQuarter} berhasil dikirim ke Atasan`
                    : `Evaluasi Triwulan ${targetQuarter} berhasil dikirim ke Atasan`,
            });
            window.dispatchEvent(new Event('corpu-alerts-updated'));
            loadWorkspace(selectedPeriodId);
        } catch (err) {
            Toast().fire({ icon: 'error', title: err?.response?.data?.error || 'Gagal menyimpan evaluasi triwulanan' });
        } finally {
            setSaving(false);
        }
    };

    const idp = workspace?.idp;
    const isPeriodArchived = Boolean(
        workspace?.is_period_archived || (workspace?.selected_period && workspace.selected_period.is_active === false)
    );
    const previousIdpSummary = workspace?.previous_idp_summary || null;
    const isEditable = !isPeriodArchived && (!idp || idp.status === 'DRAFT' || idp.status === 'REVISION_REQUESTED');
    const snap = idp?.profile_snapshot || workspace?.profile_snapshot || {};
    const liveStats = workspace?.live_stats || {};
    const simantap = workspace?.simantap_report || {};
    const manSosList = Array.isArray(simantap.manajerial_soskul)
        ? simantap.manajerial_soskul
        : (simantap.manajerial_soskul?.items || []);
    const potTalList = Array.isArray(simantap.potensi_talenta)
        ? simantap.potensi_talenta
        : (simantap.potensi_talenta?.items || []);
    const simantapItems = [...manSosList, ...potTalList];
    const deficitItems = simantapItems.filter((x) => x.status === 'kurang' || (x.gap !== null && x.gap < 0));
    const simantapEvaluated = simantap.summary?.dinilai ?? simantapItems.length;
    const simantapMet = simantap.summary?.memenuhi ?? simantapItems.filter((x) => x.status === 'memenuhi').length;
    const isSimantapSynced = Boolean(simantap.found_in_simantap || simantapItems.length > 0);
    const savedSelfAss = idp?.analysis_4_2_self_assessment || {};
    const savedPilarCount = idp ? [
        Boolean((idp.analysis_1_1_org_learning || '').trim() || (idp.analysis_1_2_hcdp_ref || '').trim()),
        Boolean((idp.analysis_2_1_strategic_goal || '').trim() || (idp.analysis_2_2_program_goal || '').trim() || (idp.analysis_2_3_activity_goal || '').trim()),
        Boolean((idp.analysis_3_1_current_skp || '').trim() || (idp.analysis_3_2_last_eval || '').trim()),
        Boolean(isSimantapSynced || (savedSelfAss.manajerial || '').trim() || (savedSelfAss.soskul || '').trim() || (savedSelfAss.teknis || '').trim()),
        Boolean((idp.analysis_5_1_career_overview || '').trim() || (idp.analysis_5_2_talent_info || '').trim() || (idp.analysis_5_3_career_comp_need || '').trim()),
    ].filter(Boolean).length : 0;
    const isStep1Done = Boolean(idp && (step1Confirmed || savedPilarCount > 0 || (idp.plan_items || []).length > 0 || !isEditable));
    const isStep2Unlocked = Boolean(idp && isStep1Done);
    const isStep2Done = Boolean(idp && (savedPilarCount > 0 || !isEditable));
    const isStep3Unlocked = Boolean(idp && isStep2Unlocked && isStep2Done);
    const isStep3Done = Boolean(idp && (idp.plan_items || []).length > 0);
    const isStep4Unlocked = Boolean(idp && isStep3Unlocked && isStep3Done);
    const isStep4Done = Boolean(idp && idp.status !== 'DRAFT' && idp.status !== 'REVISION_REQUESTED');
    const isStep5Unlocked = Boolean(
        idp && (['APPROVED_CLO', 'ACTIVE_SKP'].includes(idp.status) || (idp.quarterly_evaluations || []).length > 0)
    );

    useEffect(() => {
        if (!idp) return;
        if (activeStep === 5 && !isStep5Unlocked) {
            setActiveStep(isStep4Unlocked ? 4 : isStep3Unlocked ? 3 : isStep2Unlocked ? 2 : 1);
        } else if (activeStep === 4 && !isStep4Unlocked) {
            setActiveStep(isStep3Unlocked ? 3 : isStep2Unlocked ? 2 : 1);
        } else if (activeStep === 3 && !isStep3Unlocked) {
            setActiveStep(isStep2Unlocked ? 2 : 1);
        } else if (activeStep === 2 && !isStep2Unlocked) {
            setActiveStep(1);
        }
    }, [idp?.id, idp?.status, activeStep, isStep2Unlocked, isStep3Unlocked, isStep4Unlocked, isStep5Unlocked]);
    const kinerjaTalenta = simantap.kinerja_talenta || {};
    const jobSkj = workspace?.job_skj_standard || null;
    const skjTeknisList = (jobSkj?.competency_levels || []).filter((c) => c.category === 'TEKNIS');
    const rumpunCodeMatch = String(jobSkj?.job_group || '').match(/\((T\.\d+)\)/i);
    const primarySkjCode = rumpunCodeMatch ? rumpunCodeMatch[1].toUpperCase() : '';
    const coreSkjTeknis = skjTeknisList.filter(
        (tc) => (primarySkjCode && String(tc.code || '').toUpperCase() === primarySkjCode) || Number(tc.level || 0) >= 2
    );
    const primarySkjList = coreSkjTeknis.length > 0 ? coreSkjTeknis : skjTeknisList;
    const secondarySkjList = coreSkjTeknis.length > 0 ? skjTeknisList.filter((tc) => !coreSkjTeknis.includes(tc)) : [];
    const hcdpMandates = workspace?.hcdp_mandates || [];
    const rawIkus = workspace?.ikus || [];
    const orgUnitId = idp?.organization_unit;
    const relevantUnitIds = (workspace?.relevant_unit_ids && workspace.relevant_unit_ids.length > 0
        ? workspace.relevant_unit_ids
        : (orgUnitId ? [orgUnitId] : [])
    ).map((id) => String(id));
    const matchedUnitIkus = rawIkus
        .filter((x) => x.organization_unit && relevantUnitIds.includes(String(x.organization_unit)))
        .sort((a, b) => relevantUnitIds.indexOf(String(a.organization_unit)) - relevantUnitIds.indexOf(String(b.organization_unit)));
    const unitIkus = (matchedUnitIkus.length > 0
        ? matchedUnitIkus
        : rawIkus.filter((x) => x.level === 'STRATEGIS')
    ).slice(0, 4);
    const simantapSkpLine = kinerjaTalenta.skp?.predikat && kinerjaTalenta.skp.predikat !== 'Belum Dinilai'
        ? `Predikat SKP Terakhir (SIMANTAP): ${kinerjaTalenta.skp.predikat}${kinerjaTalenta.skp.nilai !== null && kinerjaTalenta.skp.nilai !== undefined ? ` (Skor SKP ${kinerjaTalenta.skp.nilai})` : ''}${kinerjaTalenta.nilai_kinerja !== null && kinerjaTalenta.nilai_kinerja !== undefined ? ` | Nilai Kinerja SIMANTAP: ${kinerjaTalenta.nilai_kinerja}` : ''}`
        : (kinerjaTalenta.nilai_kinerja !== null && kinerjaTalenta.nilai_kinerja !== undefined ? `Nilai Kinerja SIMANTAP: ${kinerjaTalenta.nilai_kinerja} (Predikat SKP belum dinilai)` : '');
    const simantapTalentLine = (() => {
        const kotakRaw = String(kinerjaTalenta.kotak_talenta ?? '').trim();
        const kotakMatch = kotakRaw.match(/\d+/);
        const kotakNum = kotakMatch ? Number(kotakMatch[0]) : null;
        const isMapped = Boolean(kinerjaTalenta.is_mapped);
        const pot = kinerjaTalenta.nilai_potensial;
        if (!isMapped || kotakNum === null || pot === null || pot === undefined) {
            return 'Belum Pemetaan';
        }
        if (kotakNum === 9) {
            return 'Talent Pool / Suksesor';
        }
        if (kotakNum === 7 || kotakNum === 8) {
            return 'Kinerja Optimal';
        }
        return `Sudah Pemetaan (Kotak ${kotakNum})`;
    })();
    const planItems = idp?.plan_items || [];
    const getDialogSenderRole = (d) => {
        const summary = (d?.agreed_summary || '').toLowerCase();
        if (summary.includes('clo')) return 'CLO';
        if (summary.includes('kelompok keahlian')) return 'Kelompok Keahlian';
        return 'Atasan Langsung';
    };
    const latestRevisionDialog = idp?.status === 'REVISION_REQUESTED'
        ? ((idp.dialogs || []).find((d) => (d.agreed_summary || '').toLowerCase().includes('revisi')) || (idp.dialogs || [])[0] || null)
        : null;
    const latestRevisionRole = latestRevisionDialog ? getDialogSenderRole(latestRevisionDialog) : 'Atasan Langsung';
    const totalTargetJp = planItems.reduce((acc, x) => acc + Number(x.target_jp || 0), 0);
    const scheduledQuarters = (() => {
        const set = new Set();
        planItems.forEach((it) => {
            const tf = String(it.planned_timeframe || '').toUpperCase();
            if (tf.includes('IV') || tf.includes('TRIWULAN 4') || tf.includes('TW 4')) set.add(4);
            else if (tf.includes('III') || tf.includes('TRIWULAN 3') || tf.includes('TW 3')) set.add(3);
            else if (tf.includes('II') || tf.includes('TRIWULAN 2') || tf.includes('TW 2')) set.add(2);
            else if (tf.includes('TRIWULAN I') || tf.includes('TRIWULAN 1') || tf.includes('TW 1')) set.add(1);
        });
        return set;
    })();
    const totalRealizedPlanJp = planItems.reduce((acc, x) => acc + Number(x.realized_jp || 0), 0);
    const pendingEvidenceCount = planItems.filter((x) => (x.evidence_file || x.evidence_url) && !x.evidence_verified).length;
    const realizedJpPct = Math.min(100, Math.round((totalRealizedPlanJp / 20) * 100));
    const verifiedOrDoneCount = planItems.filter((x) => x.is_verified || x.is_completed || x.evidence_verified).length;
    const realizedDoneCount = planItems.filter((x) => x.is_completed || x.evidence_verified).length;
    const scoredQuarterCount = (idp?.quarterly_evaluations || []).filter((ev) => ev.kirkpatrick_l3_behavior_score && ev.kirkpatrick_l4_impact_score).length;
    const maxScoredQuarter = Math.max(
        0,
        ...((idp?.quarterly_evaluations || [])
            .filter((ev) => ev.kirkpatrick_l3_behavior_score || ev.kirkpatrick_l4_impact_score)
            .map((ev) => Number(ev.quarter || 0)))
    );
    const visibleTriwulanQuarters = [1, 2, 3, 4].filter((q) => {
        const hasEv = (idp?.quarterly_evaluations || []).some((x) => Number(x.quarter) === q);
        return hasEv || q >= maxScoredQuarter;
    });
    const effectiveTriwulanQuarter = visibleTriwulanQuarters.includes(Number(triwulanForm.quarter))
        ? Number(triwulanForm.quarter)
        : (visibleTriwulanQuarters[visibleTriwulanQuarters.length - 1] || 1);
    const selectedTriwulanEval = (idp?.quarterly_evaluations || []).find((x) => Number(x.quarter) === effectiveTriwulanQuarter);
    const isSelectedTriwulanSubmitted = Boolean(selectedTriwulanEval);
    const isSelectedTriwulanScored = Boolean(selectedTriwulanEval?.kirkpatrick_l3_behavior_score || selectedTriwulanEval?.kirkpatrick_l4_impact_score);
    const qualityPct = planItems.length > 0 ? Math.round((verifiedOrDoneCount / planItems.length) * 100) : 0;
    const handleCopyText = async (text, label = 'Teks') => {
        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(text);
                Toast().fire({ icon: 'success', title: `${label} disalin ke clipboard (siap tempel ke e-Kinerja BKN)` });
            }
        } catch {
            Toast().fire({ icon: 'info', title: 'Silakan salin teks secara manual dari kotak yang tersedia.' });
        }
    };
    const activeCycleYear = workspace?.selected_period?.year || Math.max(2027, new Date().getFullYear());
    const timeframeOptions = ['I', 'II', 'III', 'IV'].map((q) => `Triwulan ${q} ${activeCycleYear}`);
    const formalCount = planItems.filter((x) => x.method === 'FORMAL').length;
    const socialCount = planItems.filter((x) => x.method === 'SOCIAL').length;
    const experientialCount = planItems.filter((x) => x.method === 'EXPERIENTIAL').length;
    const jpProgressPct = Math.min(100, Math.round((totalTargetJp / 20) * 100));
    const filteredPathwayOptions = PATHWAY_OPTIONS.filter((o) =>
        (PATHWAYS_BY_METHOD[itemForm.method] || []).includes(o.value)
    );

    const getRelevancePreview = (code) => {
        const map = {
            '1.1': analysisForm.analysis_1_1_org_learning,
            '1.2': analysisForm.analysis_1_2_hcdp_ref,
            '2.1': analysisForm.analysis_2_1_strategic_goal,
            '2.2': analysisForm.analysis_2_2_program_goal,
            '2.3': analysisForm.analysis_2_3_activity_goal,
            '3.1': analysisForm.analysis_3_1_current_skp,
            '3.2': analysisForm.analysis_3_2_last_eval,
            '4.1': isSimantapSynced ? `SIMANTAP: ${simantapMet}/${simantapEvaluated} memenuhi (${deficitItems.length} gap)` : '',
            '4.2': [analysisForm.self_manajerial, analysisForm.self_soskul, analysisForm.self_teknis].filter(Boolean).join(' | '),
            '5.1': analysisForm.analysis_5_1_career_overview,
            '5.2': analysisForm.analysis_5_2_talent_info,
            '5.3': analysisForm.analysis_5_3_career_comp_need,
        };
        const raw = (map[code] || '').trim();
        if (!raw) return 'Belum diisi di Bagian B (opsional)';
        return raw;
    };

    const appendTextLine = (field, textToAdd) => {
        if (!textToAdd) return;
        setAnalysisForm((prev) => {
            const current = (prev[field] || '').trim();
            if (current.includes(textToAdd)) return prev;
            return { ...prev, [field]: current ? `${current}\n${textToAdd}` : textToAdd };
        });
    };

    const removeTextLine = (field, lineIndex) => {
        setAnalysisForm((prev) => {
            const lines = String(prev[field] || '').split('\n').map((s) => s.trim()).filter(Boolean);
            lines.splice(lineIndex, 1);
            return { ...prev, [field]: lines.join('\n') };
        });
    };

    const renderOptionChipsField = (field, emptyHint = 'Belum ada opsi dipilih — pilih dari opsi di atas') => {
        const lines = String(analysisForm[field] || '').split('\n').map((s) => s.trim()).filter(Boolean);
        return (
            <div className="rounded border bg-white p-2" style={{ minHeight: '54px' }}>
                {lines.length === 0 ? (
                    <span className="text-muted fst-italic" style={{ fontSize: '0.72rem' }}>{emptyHint}</span>
                ) : (
                    <div className="d-flex flex-wrap gap-1 align-items-start">
                        {lines.map((line, idx) => (
                            <span
                                key={`${field}-${idx}`}
                                className="badge bg-primary-subtle text-dark border border-primary-subtle d-inline-flex align-items-center gap-1 text-start text-wrap fw-normal py-1 px-2"
                                style={{ fontSize: '0.72rem', lineHeight: 1.3 }}
                            >
                                <span>{line}</span>
                                {isEditable && (
                                    <button
                                        type="button"
                                        className="btn-close ms-1"
                                        style={{ fontSize: '0.52rem' }}
                                        aria-label="Hapus pilihan"
                                        onClick={() => removeTextLine(field, idx)}
                                    />
                                )}
                            </span>
                        ))}
                        {isEditable && lines.length > 1 && (
                            <button
                                type="button"
                                className="btn btn-link btn-sm text-danger p-0 ms-auto"
                                style={{ fontSize: '0.68rem', textDecoration: 'none' }}
                                onClick={() => setAnalysisForm((prev) => ({ ...prev, [field]: '' }))}
                            >
                                Kosongkan
                            </button>
                        )}
                    </div>
                )}
            </div>
        );
    };

    const ikusList = workspace?.ikus || [];
    const ikuById = useMemo(() => {
        const map = {};
        ikusList.forEach((x) => { map[x.id] = x; });
        return map;
    }, [ikusList]);
    const getUnitPriority = (unitId) => {
        if (!unitId) return 999;
        const idx = relevantUnitIds.indexOf(String(unitId));
        return idx >= 0 ? idx : 998;
    };
    const strategicIkus = ikusList.filter((x) => x.level === 'STRATEGIS');
    const programIkus = [...ikusList.filter((x) => x.level === 'PROGRAM')].sort(
        (a, b) => getUnitPriority(a.organization_unit) - getUnitPriority(b.organization_unit)
    );
    const activityIkus = [...ikusList.filter((x) => x.level === 'KEGIATAN')].sort(
        (a, b) => getUnitPriority(a.organization_unit) - getUnitPriority(b.organization_unit)
    );
    const hcdpPrograms = workspace?.hcdp_programs || [];
    const sortedHcdpMandates = useMemo(() => {
        const unitTokens = [
            (snap.unit_kerja || '').toLowerCase(),
            (snap.unit_organisasi_induk || '').toLowerCase(),
        ].filter(Boolean);
        return [...hcdpMandates].sort((a, b) => {
            const aMatch = (a.responsible_unit && relevantUnitIds.includes(String(a.responsible_unit)))
                || unitTokens.some((t) => (a.responsible_unit_name || '').toLowerCase().includes(t));
            const bMatch = (b.responsible_unit && relevantUnitIds.includes(String(b.responsible_unit)))
                || unitTokens.some((t) => (b.responsible_unit_name || '').toLowerCase().includes(t));
            return (bMatch ? 1 : 0) - (aMatch ? 1 : 0);
        });
    }, [hcdpMandates, relevantUnitIds, snap.unit_kerja, snap.unit_organisasi_induk]);
    const sortedHcdpPrograms = useMemo(() => {
        const rumpunTokens = (jobSkj?.rumpun_nama || '').toLowerCase().split(/[\s,/&()-]+/).filter((t) => t.length >= 4);
        const deficitNames = deficitItems.map((d) => (d.name || d.competency_name || '').toLowerCase());
        const scoreProg = (p) => {
            const text = `${p.competency_name || ''} ${p.mandate_title || ''}`.toLowerCase();
            let s = 0;
            if (deficitNames.some((dn) => dn && text.includes(dn))) s += 3;
            if (rumpunTokens.some((rt) => text.includes(rt))) s += 2;
            return s;
        };
        return [...hcdpPrograms].sort((a, b) => scoreProg(b) - scoreProg(a));
    }, [hcdpPrograms, jobSkj, deficitItems]);
    const competenciesList = workspace?.competencies || [];
    const colCompetencies = competenciesList.filter((c) => c.is_critical_col);
    const colCompetencyCodes = new Set(colCompetencies.map((c) => c.code));
    const SE_LAN_PRIORITY_MAP = {
        'GEN-DIG-01': '50% ASN',
        'GEN-DIG-02': '50% ASN',
        'GEN-SIS-01': '50% ASN',
        'GEN-LAY-01': '50% ASN',
        'GEN-AKR-01': '50% ASN',
        'GEN-INO-01': '6% ASN',
        'GEN-ENV-01': '6% ASN',
    };

    const isCompetencyForUserRumpun = useCallback((c) => {
        if (!c) return false;
        const userRumpun = (jobSkj?.rumpun_nama || '').trim().toLowerCase();
        const userRumpunCode = (jobSkj?.rumpun_kode || '').trim().toLowerCase();
        const userJobTitle = (jobSkj?.nama_jabatan || '').trim().toLowerCase();
        const rNames = (c.target_rumpun_names || []).map((x) => String(x || '').trim().toLowerCase());
        const jTitles = (c.target_job_standard_titles || []).map((x) => String(x || '').trim().toLowerCase());
        if (userRumpun && rNames.some((r) => r === userRumpun || r.includes(userRumpun) || userRumpun.includes(r))) {
            return true;
        }
        if (userRumpunCode && rNames.some((r) => r.includes(userRumpunCode))) {
            return true;
        }
        if (userJobTitle && jTitles.some((jt) => jt === userJobTitle)) {
            return true;
        }
        return false;
    }, [jobSkj?.rumpun_nama, jobSkj?.rumpun_kode, jobSkj?.nama_jabatan]);

    const sortedCompetenciesList = useMemo(() => {
        return [...competenciesList].sort((a, b) => {
            const aMatch = isCompetencyForUserRumpun(a) ? 0 : 1;
            const bMatch = isCompetencyForUserRumpun(b) ? 0 : 1;
            if (aMatch !== bMatch) return aMatch - bMatch;
            return 0;
        });
    }, [competenciesList, isCompetencyForUserRumpun]);

    // Smart Course & Program HCDP Recommendation berbasis target_rumpuns, SKJ, Gap SIMANTAP, & SE LAN 9/2025
    const skjSmartRecommendations = useMemo(() => {
        const lmsCourses = workspace?.courses || [];
        const rumpunCode = (jobSkj?.rumpun_kode || '').toUpperCase();
        const compLookupById = new Map(competenciesList.map((c) => [String(c.id), c]));
        const compLookupByCode = new Map(competenciesList.map((c) => [String(c.code || '').toUpperCase(), c]));
        const skjText = [
            jobSkj?.nama_jabatan || '',
            jobSkj?.rumpun_nama || '',
            ...(jobSkj?.core_competencies || []).map((c) => `${c.code || ''} ${c.name || ''}`),
        ].join(' ').toLowerCase();
        const deficitNames = (deficitItems || []).map((d) => (d.nama || '').toLowerCase()).filter(Boolean);
        const bagianBText = [
            analysisForm.self_manajerial || '',
            analysisForm.self_soskul || '',
            analysisForm.self_teknis || '',
            analysisForm.analysis_5_3_career_comp_need || '',
        ].join(' ').toLowerCase();
        const tokens = Array.from(new Set(
            `${skjText} ${deficitNames.join(' ')} ${bagianBText}`
                .split(/[\s,;/()\-–—]+/)
                .filter((t) => t.length >= 4 && !['yang', 'dan', 'atau', 'untuk', 'pada', 'dengan', 'level', 'target', 'pengelolaan', 'layanan', 'simantap', 'prioritas'].includes(t))
        ));

        const recs = [];
        const addedCourseIds = new Set();
        (jobSkj?.recommended_courses || []).forEach((crs) => {
            if (!crs?.id || addedCourseIds.has(crs.id)) return;
            addedCourseIds.add(crs.id);
            recs.push({
                key: `skj-course-${crs.id}`,
                kind: 'COURSE',
                score: 12,
                title: crs.title,
                subtitle: `Kursus LMS • Terhubung langsung ke SKJ ${jobSkj?.job_title || 'Jabatan'}`,
                jp: crs.total_jam_pelatihan ? Number(crs.total_jam_pelatihan) : 8,
                reasons: ['Rekomendasi Jabatan SKJ', 'Kursus LMS Siap'],
                course: crs,
            });
        });
        hcdpPrograms.forEach((p) => {
            const hay = `${p.competency_name || ''} ${p.learning_objective || ''} ${p.linked_course_title || ''}`.toLowerCase();
            let score = 0;
            const reasons = [];
            const linkedComp = compLookupById.get(String(p.competency || '')) || compLookupByCode.get(String(p.competency_code || '').toUpperCase());
            if (linkedComp && isCompetencyForUserRumpun(linkedComp)) {
                score += 6;
                reasons.push('Sesuai Rumpun SKJ');
            }
            const seLanTarget = SE_LAN_PRIORITY_MAP[p.competency_code];
            if (seLanTarget) {
                score += seLanTarget === '50% ASN' ? 4 : 2;
                reasons.push(`Prioritas SE LAN (${seLanTarget})`);
            }
            if (rumpunCode && p.competency_code && String(p.competency_code).toUpperCase().includes(rumpunCode)) {
                score += 5;
                if (!reasons.includes('Sesuai Rumpun SKJ')) reasons.push(`Cocok SKJ ${rumpunCode}`);
            }
            const matchedToks = tokens.filter((t) => hay.includes(t));
            if (matchedToks.length > 0) {
                score += Math.min(4, matchedToks.length * 2);
                if (!reasons.length && rumpunCode) reasons.push(`Relevan ${rumpunCode}`);
            }
            if (deficitNames.some((dn) => hay.includes(dn) || dn.split(' ').some((w) => w.length >= 5 && hay.includes(w)))) {
                score += 4;
                reasons.push('Tutup Gap SIMANTAP');
            }
            if (p.linked_course) {
                score += 3;
                reasons.push('Kursus LMS Siap');
            }
            if (score >= 3) {
                recs.push({
                    key: `hcdp-${p.id}`,
                    kind: 'HCDP',
                    score,
                    title: p.competency_name,
                    subtitle: `${p.method} • ${p.pathway_display}${p.linked_course_title ? ` • ${p.linked_course_title}` : ''}`,
                    jp: p.linked_course_jp ? Number(p.linked_course_jp) : (p.method === 'FORMAL' ? 8 : p.method === 'SOCIAL' ? 6 : 10),
                    reasons: reasons.slice(0, 2),
                    program: p,
                });
            }
        });

        const linkedCourseIds = new Set(hcdpPrograms.map((p) => p.linked_course).filter(Boolean));
        lmsCourses.forEach((c) => {
            if (linkedCourseIds.has(c.id)) return;
            const hay = `${c.title || ''} ${c.category_title || ''}`.toLowerCase();
            const matchedToks = tokens.filter((t) => hay.includes(t));
            if (matchedToks.length > 0) {
                recs.push({
                    key: `crs-${c.id}`,
                    kind: 'LMS',
                    score: 2 + Math.min(4, matchedToks.length * 2),
                    title: c.title,
                    subtitle: `Kursus LMS • ${c.total_jam_pelatihan || 4} JP`,
                    jp: Number(c.total_jam_pelatihan || 4),
                    reasons: [rumpunCode ? `Relevan SKJ ${rumpunCode}` : 'Sesuai Profil', 'Kursus LMS Siap'],
                    course: c,
                });
            }
        });

        return recs.sort((a, b) => b.score - a.score).slice(0, 6);
    }, [
        workspace?.courses,
        hcdpPrograms,
        jobSkj,
        deficitItems,
        competenciesList,
        isCompetencyForUserRumpun,
        analysisForm.self_manajerial,
        analysisForm.self_soskul,
        analysisForm.self_teknis,
        analysisForm.analysis_5_3_career_comp_need,
    ]);

    const bagianBDiagnosisItems = useMemo(() => {
        const items = [];
        const addLines = (rawText, category, relevanceCode, badgeLabel) => {
            String(rawText || '')
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean)
                .forEach((line) => {
                    const codeMatch = line.match(/^\[([^\]]+)\]/);
                    const code = codeMatch ? codeMatch[1].trim() : '';
                    const compMatch = competenciesList.find(
                        (c) => (code && String(c.code || '').toUpperCase() === code.toUpperCase())
                            || line.toLowerCase().includes((c.name || '').toLowerCase())
                    );
                    items.push({
                        key: `${relevanceCode}-${category}-${line}`,
                        label: line.length > 52 ? `${line.slice(0, 52)}…` : line,
                        fullText: line,
                        category: compMatch?.category || category,
                        relevanceCode,
                        badgeLabel,
                        competencyId: compMatch ? String(compMatch.id) : '',
                    });
                });
        };
        addLines(analysisForm.self_teknis, 'TEKNIS', '4.2', '4.2 Teknis');
        addLines(analysisForm.self_manajerial, 'MANAJERIAL', '4.2', '4.2 Manajerial');
        addLines(analysisForm.self_soskul, 'SOSIO_KULTURAL', '4.2', '4.2 Soskul');
        addLines(analysisForm.analysis_5_3_career_comp_need, 'TEKNIS', '5.3', '5.3 Karier');
        return items.slice(0, 10);
    }, [
        analysisForm.self_teknis,
        analysisForm.self_manajerial,
        analysisForm.self_soskul,
        analysisForm.analysis_5_3_career_comp_need,
        competenciesList,
    ]);

    const diagnosisPilarsFilled = [
        Boolean(analysisForm.analysis_1_1_org_learning.trim() || analysisForm.analysis_1_2_hcdp_ref.trim()),
        Boolean(analysisForm.analysis_2_1_strategic_goal.trim() || analysisForm.analysis_2_2_program_goal.trim() || analysisForm.analysis_2_3_activity_goal.trim()),
        Boolean(analysisForm.analysis_3_1_current_skp.trim() || analysisForm.analysis_3_2_last_eval.trim()),
        Boolean(isSimantapSynced || analysisForm.self_manajerial.trim() || analysisForm.self_soskul.trim() || analysisForm.self_teknis.trim()),
        Boolean(analysisForm.analysis_5_1_career_overview.trim() || analysisForm.analysis_5_2_talent_info.trim() || analysisForm.analysis_5_3_career_comp_need.trim()),
    ].filter(Boolean).length;
    const filledPilarCount = diagnosisPilarsFilled;

    const handleConvertDiagnosisToPlan = (category, descriptionText, relevanceCode = '4.2') => {
        setItemForm((prev) => ({
            ...prev,
            relevance_code: relevanceCode,
            competency_category: category,
            competency_description: descriptionText || prev.competency_description,
        }));
        setActiveStep(3);
        Toast().fire({ icon: 'info', title: 'Data diagnosis disalin ke form 3. Bagian C' });
    };

    const handleSelectProgramIku = (progObj) => {
        if (!progObj) return;
        const progLine = `[${progObj.code}] ${progObj.title}`;
        const stratObj = progObj.parent_iku ? ikuById[progObj.parent_iku] : null;
        const stratLine = stratObj ? `[${stratObj.code}] ${stratObj.title}` : '';
        setAnalysisForm((prev) => {
            const nextProg = (prev.analysis_2_2_program_goal || '').includes(progLine)
                ? prev.analysis_2_2_program_goal
                : (prev.analysis_2_2_program_goal ? `${prev.analysis_2_2_program_goal}\n${progLine}` : progLine);
            const nextStrat = stratLine && !(prev.analysis_2_1_strategic_goal || '').includes(stratLine)
                ? (prev.analysis_2_1_strategic_goal ? `${prev.analysis_2_1_strategic_goal}\n${stratLine}` : stratLine)
                : prev.analysis_2_1_strategic_goal;
            return {
                ...prev,
                analysis_2_2_program_goal: nextProg,
                analysis_2_1_strategic_goal: nextStrat,
            };
        });
        if (stratObj) {
            Toast().fire({ icon: 'info', title: `Program 2.2 dipilih — Sasaran Strategis 2.1 (${stratObj.code}) otomatis ditautkan` });
        }
    };

    const handleSelectActivityIku = (actObj) => {
        if (!actObj) return;
        const actLine = `[${actObj.code}] ${actObj.title}`;
        const progObj = actObj.parent_iku ? ikuById[actObj.parent_iku] : null;
        const progLine = progObj ? `[${progObj.code}] ${progObj.title}` : '';
        const stratObj = progObj && progObj.parent_iku ? ikuById[progObj.parent_iku] : null;
        const stratLine = stratObj ? `[${stratObj.code}] ${stratObj.title}` : '';
        setAnalysisForm((prev) => {
            const nextAct = (prev.analysis_2_3_activity_goal || '').includes(actLine)
                ? prev.analysis_2_3_activity_goal
                : (prev.analysis_2_3_activity_goal ? `${prev.analysis_2_3_activity_goal}\n${actLine}` : actLine);
            const nextProg = progLine && !(prev.analysis_2_2_program_goal || '').includes(progLine)
                ? (prev.analysis_2_2_program_goal ? `${prev.analysis_2_2_program_goal}\n${progLine}` : progLine)
                : prev.analysis_2_2_program_goal;
            const nextStrat = stratLine && !(prev.analysis_2_1_strategic_goal || '').includes(stratLine)
                ? (prev.analysis_2_1_strategic_goal ? `${prev.analysis_2_1_strategic_goal}\n${stratLine}` : stratLine)
                : prev.analysis_2_1_strategic_goal;
            return {
                ...prev,
                analysis_2_3_activity_goal: nextAct,
                analysis_2_2_program_goal: nextProg,
                analysis_2_1_strategic_goal: nextStrat,
            };
        });
        if (progObj || stratObj) {
            Toast().fire({ icon: 'success', title: 'IKK 2.3 dipilih — Program 2.2 & Sasaran Strategis 2.1 otomatis ter-cascade' });
        }
    };

    const handleCopySimantapGapsTo42 = () => {
        if (!deficitItems.length) return;
        const manajerialLines = [];
        const soskulLines = [];
        const teknisLines = [];
        deficitItems.forEach((d) => {
            const cat = String(d.category || d.jenis || '').toUpperCase();
            const label = `${d.name || d.competency_name || 'Kompetensi'} (Gap SIMANTAP${d.target_level ? ` Target Lv.${d.target_level}` : ''})`;
            if (cat.includes('MANAJERIAL')) manajerialLines.push(label);
            else if (cat.includes('SOS')) soskulLines.push(label);
            else teknisLines.push(label);
        });
        setAnalysisForm((prev) => {
            const mergeLines = (cur, addList) => {
                let out = (cur || '').trim();
                addList.forEach((l) => {
                    if (!out.includes(l)) out = out ? `${out}\n${l}` : l;
                });
                return out;
            };
            return {
                ...prev,
                self_manajerial: mergeLines(prev.self_manajerial, manajerialLines),
                self_soskul: mergeLines(prev.self_soskul, soskulLines),
                self_teknis: mergeLines(prev.self_teknis, teknisLines),
            };
        });
        Toast().fire({ icon: 'success', title: `${deficitItems.length} gap SIMANTAP disalin ke Self-Assessment 4.2` });
    };

    const handleAutoFillFromRenstra = () => {
        const period = workspace?.selected_period;
        const sk = activityIkus[0] || null;
        const sp = (sk?.parent_iku && ikuById[sk.parent_iku]) || programIkus[0] || null;
        const ss = (sp?.parent_iku && ikuById[sp.parent_iku]) || strategicIkus[0] || null;
        const topMandate = sortedHcdpMandates[0] || null;
        const hcdpRefDefault = period
            ? `HCDP Setjen DPD RI 2025-2029 (${period.title})${topMandate ? `\n[Mandat HCDP] ${topMandate.mandate_text} (${topMandate.responsible_unit_name})` : ''}`
            : '';
        const defaultTeknis = deficitItems.length > 0
            ? deficitItems.slice(0, 3).map((d) => `${d.name || d.competency_name} (Gap SIMANTAP)`).join('\n')
            : skjTeknisList.slice(0, 2).map((tc) => `[${tc.code}] ${tc.name} (Target Level ${tc.level})`).join('\n');
        setAnalysisForm((prev) => ({
            ...prev,
            analysis_1_1_org_learning: prev.analysis_1_1_org_learning || period?.priority_direction || '',
            analysis_1_2_hcdp_ref: prev.analysis_1_2_hcdp_ref || hcdpRefDefault,
            analysis_2_1_strategic_goal: prev.analysis_2_1_strategic_goal || (ss ? `[${ss.code}] ${ss.title}` : ''),
            analysis_2_2_program_goal: prev.analysis_2_2_program_goal || (sp ? `[${sp.code}] ${sp.title}` : ''),
            analysis_2_3_activity_goal: prev.analysis_2_3_activity_goal || (sk ? `[${sk.code}] ${sk.title}` : ''),
            analysis_3_2_last_eval: prev.analysis_3_2_last_eval || simantapSkpLine || '',
            self_teknis: prev.self_teknis || defaultTeknis,
            analysis_5_2_talent_info: prev.analysis_5_2_talent_info || simantapTalentLine || '',
        }));
        Toast().fire({ icon: 'success', title: 'Rujukan Renstra (berjenjang), HCDP, SKJ & SIMANTAP berhasil diisi ke kolom kosong Bagian B' });
    };

    const formatDeadline = (startStr, endStr) => {
        if (!startStr && !endStr) return 'Jadwal belum ditetapkan';
        const fmt = (s) => (s ? new Date(s).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }) : '-');
        return `${fmt(startStr)} s.d. ${fmt(endStr)}`;
    };

    useEffect(() => {
        if (!idp) return;
        if (activeStep === 5 && !isStep5Unlocked) {
            setActiveStep(isStep4Unlocked ? 4 : isStep3Unlocked ? 3 : isStep2Unlocked ? 2 : 1);
        } else if (activeStep === 4 && !isStep4Unlocked) {
            setActiveStep(isStep3Unlocked ? 3 : isStep2Unlocked ? 2 : 1);
        } else if (activeStep === 3 && !isStep3Unlocked) {
            setActiveStep(isStep2Unlocked ? 2 : 1);
        } else if (activeStep === 2 && !isStep2Unlocked) {
            setActiveStep(1);
        }
    }, [idp?.id, idp?.status, activeStep, isStep2Unlocked, isStep3Unlocked, isStep4Unlocked, isStep5Unlocked]);

    return (
        <>
            <BaseHeader />
            <section className="dashboard-page modern-dashboard-page bg-light">
                <div className="container">
                    <Header />
                    <div className="row mt-0">
                        <Sidebar />
                        <div className={`col-lg-9 col-md-8 col-12 ${isCollapsed ? 'sidebar-collapsed-adapted' : ''}`}>
                            {/* Pengingat Wajib Teratas sampai Peserta Mengajukan IDP */}
                            {(!loading && !isPeriodArchived && mainTab === 'my-idp' && (!idp || idp.status === 'DRAFT' || idp.status === 'REVISION_REQUESTED')) && (
                                <div className={`alert ${idp?.status === 'REVISION_REQUESTED' ? 'alert-danger border-danger' : 'alert-warning border-warning'} shadow-sm py-2 px-3 mb-2 d-flex flex-wrap justify-content-between align-items-center gap-2 small`}>
                                    <div className="d-flex align-items-start gap-2 flex-grow-1" style={{ minWidth: '240px' }}>
                                        <i className={`fas ${idp?.status === 'REVISION_REQUESTED' ? 'fa-undo-alt text-danger' : 'fa-exclamation-triangle text-warning'} fs-5 mt-1`}></i>
                                        <div>
                                            <div>
                                                <strong>
                                                    {idp?.status === 'REVISION_REQUESTED'
                                                        ? `IDP Tahun ${activeCycleYear} Dikembalikan untuk Revisi`
                                                        : `Pengingat Wajib IDP (${activeCycleYear}):`}
                                                </strong>{' '}
                                                {idp?.status === 'REVISION_REQUESTED' && (
                                                    <span className="badge bg-danger text-white ms-1">
                                                        Dikembalikan oleh: {latestRevisionRole}
                                                    </span>
                                                )}
                                            </div>
                                            {!idp ? (
                                                <span>Anda belum membuat &amp; mengajukan IDP tahun ini. Pengingat ini akan tetap muncul hingga Anda mengajukan IDP ke Atasan Langsung.</span>
                                            ) : idp.status === 'REVISION_REQUESTED' ? (
                                                <div className="mt-1">
                                                    {latestRevisionDialog?.supervisor_notes ? (
                                                        <div className="p-2 rounded bg-white border border-danger-subtle text-dark mb-1">
                                                            <strong>Catatan {latestRevisionRole}</strong>
                                                            {latestRevisionDialog.created_by_name ? ` (${latestRevisionDialog.created_by_name})` : ''}:{' '}
                                                            {latestRevisionDialog.supervisor_notes}
                                                        </div>
                                                    ) : null}
                                                    <span>Segera perbaiki usulan IDP Anda dan ajukan kembali ke Atasan Langsung.</span>
                                                </div>
                                            ) : (
                                                <span>IDP Anda masih berstatus Draf. Selesaikan Langkah 1–4 lalu klik &quot;Ajukan ke Atasan Langsung&quot; agar pengingat ini selesai.</span>
                                            )}
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        className={`btn btn-sm fw-semibold py-1 px-2 ms-auto flex-shrink-0 ${idp?.status === 'REVISION_REQUESTED' ? 'btn-danger text-white' : 'btn-warning text-dark'}`}
                                        onClick={() => {
                                            if (!idp) {
                                                handleCreateDraft();
                                            } else if (filledPilarCount === 0) {
                                                setActiveStep(2);
                                            } else if (planItems.length === 0) {
                                                setActiveStep(3);
                                            } else {
                                                setActiveStep(4);
                                            }
                                        }}
                                    >
                                        {!idp ? 'Mulai Buat Draf IDP' : filledPilarCount === 0 ? 'Isi Bagian B' : planItems.length === 0 ? 'Isi Bagian C' : 'Ajukan di Langkah 4'}
                                        <i className="fas fa-arrow-right ms-1"></i>
                                    </button>
                                </div>
                            )}

                            {/* Pengingat Langkah Lanjutan Pasca-Pengesahan CLO */}
                            {(!loading && mainTab === 'my-idp' && idp?.status === 'APPROVED_CLO') && (
                                <div className="alert alert-info border-info shadow-sm py-2 px-3 mb-2 d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                    <div className="d-flex align-items-start gap-2 flex-grow-1" style={{ minWidth: '240px' }}>
                                        <i className="fas fa-stamp text-primary fs-5 mt-1"></i>
                                        <div>
                                            <strong>IDP Tahun {activeCycleYear} Disetujui CLO — Langkah Selanjutnya:</strong>{' '}
                                            <span>
                                                Unduh Formulir 1 / SKP pada <strong>Langkah 5 (Bagian D)</strong>, tuangkan ke <strong>e-Kinerja BKN</strong>, lalu klik <strong>&quot;Tandai Aktif di SKP&quot;</strong> agar Anda dapat mengunggah bukti belajar/RPL dan melaporkan evaluasi triwulanan.
                                            </span>
                                        </div>
                                    </div>
                                    <button
                                        type="button"
                                        className="btn btn-primary btn-sm fw-semibold py-1 px-2 ms-auto flex-shrink-0"
                                        onClick={() => setActiveStep(5)}
                                    >
                                        Buka Bagian D–E &amp; Aktifkan SKP <i className="fas fa-arrow-right ms-1"></i>
                                    </button>
                                </div>
                            )}

                            {(!loading && mainTab === 'my-idp' && isPeriodArchived) && (
                                <div className="alert alert-secondary border-secondary shadow-sm py-2 px-3 mb-2 d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                    <div className="d-flex align-items-start gap-2">
                                        <i className="fas fa-archive text-secondary fs-5 mt-1"></i>
                                        <div>
                                            <strong>Arsip Siklus IDP Tahun {workspace?.selected_period?.year} (Read-Only):</strong>{' '}
                                            Periode ini telah ditutup sehingga seluruh data bersifat historis dan tidak dapat diubah. Gunakan dropdown tahun di sebelah kanan untuk beralih ke siklus tahun aktif.
                                        </div>
                                    </div>
                                </div>
                            )}

                            {(!loading && mainTab === 'my-idp' && !isPeriodArchived && idp?.status === 'ACTIVE_SKP') && (
                                <div className="alert alert-success border-success shadow-sm py-2 px-3 mb-2 d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                    <div className="d-flex align-items-start gap-2 flex-grow-1" style={{ minWidth: '240px' }}>
                                        <i className="fas fa-running text-success fs-5 mt-1"></i>
                                        <div>
                                            <strong>Pelaksanaan IDP Aktif di SKP ({activeCycleYear}):</strong>{' '}
                                            <span>
                                                Realisasi JP Live: <strong>{liveStats.total_jp || 0} / 20 JP</strong>
                                                {' • '}
                                                Laporan Triwulan Terisi: <strong>{(idp.quarterly_evaluations || []).length} / 4</strong>.{' '}
                                                {(liveStats.total_jp || 0) < 20
                                                    ? 'Selesaikan kursus LMS atau unggah bukti/RPL di Bagian C dan laporkan kemajuan triwulan di Bagian E.'
                                                    : 'Target ≥ 20 JP terpenuhi. Jangan lupa laporkan evaluasi triwulanan di Bagian E untuk penilaian L3–L4 Atasan.'}
                                            </span>
                                        </div>
                                    </div>
                                    <div className="d-flex flex-wrap gap-1 ms-auto flex-shrink-0">
                                        {(liveStats.total_jp || 0) < 20 && (
                                            <button
                                                type="button"
                                                className="btn btn-light text-success border-success btn-sm fw-semibold py-1 px-2"
                                                onClick={() => {
                                                    setActiveStep(3);
                                                    setTimeout(() => {
                                                        document.getElementById('idp-bagian-c-table')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                                    }, 80);
                                                }}
                                            >
                                                <i className="fas fa-upload me-1"></i>Unggah Bukti (Bagian C)
                                            </button>
                                        )}
                                        <button
                                            type="button"
                                            className="btn btn-success btn-sm fw-semibold py-1 px-2"
                                            onClick={() => {
                                                setActiveStep(5);
                                                setTimeout(() => {
                                                    document.getElementById('idp-bagian-e-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                                                }, 80);
                                            }}
                                        >
                                            <i className="fas fa-clipboard-list me-1"></i>Lapor Triwulan (Bagian E)
                                        </button>
                                    </div>
                                </div>
                            )}

                            {/* Compact Eye-Catching Hero Strip */}
                            <div className="idp-hero-strip">
                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                    <div>
                                        <div className="d-flex align-items-center gap-2 ms-auto">
                                            <h5 className="fw-bold text-white mb-0">
                                                <i className="fas fa-user-graduate me-2"></i>
                                                IDP Pegawai ASN (Kepka LAN 605/2025)
                                            </h5>
                                            {idp && (
                                                <span className={`badge ${idp.status === 'APPROVED_CLO' || idp.status === 'ACTIVE_SKP' ? 'bg-success' : 'bg-light text-dark'}`}>
                                                    {idp.status_display}
                                                </span>
                                            )}
                                        </div>
                                        <div className="small opacity-75 mt-1">
                                            Tenggat Pengajuan: <strong>{formatDeadline(workspace?.selected_period?.submission_start, workspace?.selected_period?.submission_end)}</strong>
                                        </div>
                                    </div>
                                    <div className="d-flex align-items-center gap-2 ms-auto">
                                        <select
                                            className="form-select form-select-sm bg-white border-0"
                                            style={{ minWidth: '295px', maxWidth: '100%', width: 'auto' }}
                                            value={selectedPeriodId}
                                            onChange={(e) => {
                                                setSelectedPeriodId(e.target.value);
                                                loadWorkspace(e.target.value);
                                            }}
                                        >
                                            {(workspace?.periods || []).map((p) => (
                                                <option key={p.id} value={p.id}>
                                                    {p.title}{!p.is_active ? ' (Arsip Read-Only)' : ''}
                                                </option>
                                            ))}
                                        </select>
                                    </div>
                                </div>

                                <div className="idp-hero-kpi-grid">
                                    <div className="idp-kpi-pill">
                                        <div className="idp-kpi-label">Realisasi JP Live ({liveStats.year || workspace?.selected_period?.year || new Date().getFullYear()})</div>
                                        <div className="idp-kpi-value">{liveStats.total_jp ?? 0} / {liveStats.target_min_jp || 20} JP</div>
                                        <div className="progress mt-1" style={{ height: '4px', background: 'rgba(255,255,255,0.2)' }}>
                                            <div className="progress-bar bg-warning" style={{ width: `${liveStats.jp_progress_pct || 0}%` }} />
                                        </div>
                                        <div className="idp-kpi-sub">LMS: {liveStats.cert_jp || 0} JP • Eksternal: {liveStats.external_idp_jp || 0} JP</div>
                                    </div>
                                    <div className="idp-kpi-pill">
                                        <div className="idp-kpi-label">Rencana Pengembangan</div>
                                        <div className="idp-kpi-value">
                                            {!idp ? 'Belum Ada Draf' : `${planItems.length} Butir • ${totalTargetJp} JP`}
                                        </div>
                                        <div className="idp-kpi-sub">
                                            {!idp
                                                ? 'Klik "Buat Draf Formulir 1 IDP"'
                                                : `Realisasi butir: ${totalRealizedPlanJp} JP (${verifiedOrDoneCount} selesai)`}
                                        </div>
                                    </div>
                                    <div className="idp-kpi-pill">
                                        <div className="idp-kpi-label">Pemetaan SIMANTAP</div>
                                        <div className="idp-kpi-value">
                                            {!isSimantapSynced
                                                ? 'Belum Tersinkron'
                                                : deficitItems.length === 0
                                                    ? 'Optimal (0 Gap)'
                                                    : `${deficitItems.length} Aspek Gap`}
                                        </div>
                                        <div className="idp-kpi-sub">
                                            {isSimantapSynced
                                                ? `${simantapEvaluated} indikator (${simantapMet} memenuhi)`
                                                : 'Data SIMANTAP belum tersedia'}
                                        </div>
                                    </div>
                                    <div className="idp-kpi-pill">
                                        <div className="idp-kpi-label">Atasan Langsung</div>
                                        <div className="idp-kpi-value text-truncate" title={snap.atasan_nama || 'Belum diatur'}>
                                            {snap.atasan_nama || 'Belum Disetel'}
                                        </div>
                                        <div className="idp-kpi-sub">
                                            {liveStats.subordinate_count > 0 ? `Membawahi ${liveStats.subordinate_count} pegawai` : (snap.atasan_nip || 'Lengkapi di Profil')}
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Compact Top-level Tabs */}
                            <div className="idp-compact-tabs">
                                <button
                                    className={`idp-compact-tab-btn ${mainTab === 'my-idp' ? 'active' : ''}`}
                                    onClick={() => {
                                        setMainTab('my-idp');
                                        setSearchParams({});
                                    }}
                                >
                                    <i className="fas fa-user-graduate me-1"></i>
                                    IDP Saya (Pegawai)
                                    {idp?.status === 'APPROVED_CLO' && (
                                        <span
                                            className="badge bg-info text-dark ms-2"
                                            title="IDP sudah disetujui CLO. Segera klik Tandai Aktif di SKP pada Langkah 5."
                                        >
                                            Aktivasi SKP
                                        </span>
                                    )}
                                </button>
                                <button
                                    className={`idp-compact-tab-btn ${mainTab === 'team' ? 'active' : ''}`}
                                    onClick={() => {
                                        setMainTab('team');
                                        setSearchParams({ tab: 'team' });
                                    }}
                                >
                                    <i className="fas fa-comments me-1"></i>
                                    Dialog Kinerja Bawahan (Atasan)
                                    {liveStats.subordinate_pending_count > 0 && (
                                        <span className="badge bg-danger ms-2">{liveStats.subordinate_pending_count}</span>
                                    )}
                                </button>
                            </div>

                            {mainTab === 'team' ? (
                                <SupervisorIDPPanel />
                            ) : loading ? (
                                <div className="idp-compact-card p-4 text-center small text-muted">Memuat data live IDP...</div>
                            ) : !idp ? (
                                <div className="idp-compact-card p-3">
                                    <div className="d-flex flex-wrap align-items-center gap-2 mb-2">
                                        <h6 className="fw-bold mb-0">Mulai Penyusunan IDP Tahun {workspace?.selected_period?.year}</h6>
                                        <span className="badge bg-info-subtle text-dark">
                                            {isSimantapSynced ? `SIMANTAP: ${simantapMet}/${simantapEvaluated} Memenuhi` : 'SIMANTAP: Belum Tersinkron'}
                                        </span>
                                    </div>
                                    <div className="small text-muted mb-2">
                                        <strong className="text-dark d-block mb-1">
                                            Arah Prioritas Pembelajaran Instansi ({workspace?.selected_period?.year}):
                                            {workspace?.selected_period?.hcdp_period_title && (
                                                <span className="badge bg-primary-subtle text-primary ms-2 fw-normal" style={{ fontSize: '0.67rem' }}>
                                                    <i className="fas fa-link me-1"></i>{workspace.selected_period.hcdp_period_title}
                                                </span>
                                            )}
                                        </strong>
                                        {workspace?.selected_period?.hcdp_executive_summary &&
                                            workspace.selected_period.hcdp_executive_summary.trim() !== (workspace?.selected_period?.priority_direction || '').trim() && (
                                            <div className="px-2 py-1 rounded bg-primary-subtle border border-primary-subtle small text-dark mb-2">
                                                <strong className="text-primary">Arah Strategis HCDP 5 Tahunan:</strong>{' '}
                                                {workspace.selected_period.hcdp_executive_summary}
                                            </div>
                                        )}
                                        <div className="row g-1">
                                            {parsePriorityPoints(workspace?.selected_period?.priority_direction).map((pt, idx) => (
                                                <div key={idx} className="col-md-6">
                                                    <div className="px-2 py-1 rounded bg-light border small text-dark h-100">
                                                        {pt}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                    {previousIdpSummary && !isPeriodArchived && (
                                        <div className="p-2 px-3 rounded bg-light border mt-2 small">
                                            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                <div>
                                                    <strong className="text-primary">
                                                        <i className="fas fa-history me-1"></i>
                                                        Riwayat IDP Tahun {previousIdpSummary.year} ({previousIdpSummary.status_display}):
                                                    </strong>{' '}
                                                    Realisasi <strong>{previousIdpSummary.realized_jp} / {previousIdpSummary.target_jp} JP</strong>
                                                    {(previousIdpSummary.avg_l3 !== null || previousIdpSummary.avg_l4 !== null) && (
                                                        <> • Rata-rata L3: <strong>{previousIdpSummary.avg_l3 ?? '-'}</strong>, L4: <strong>{previousIdpSummary.avg_l4 ?? '-'}</strong></>
                                                    )}
                                                    {previousIdpSummary.unfinished_items_count > 0 && (
                                                        <> • <span className="text-danger fw-semibold">{previousIdpSummary.unfinished_items_count} butir belum tuntas</span></>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="text-muted mt-1" style={{ fontSize: '0.73rem' }}>
                                                Ringkasan capaian {previousIdpSummary.year} otomatis diisikan ke Diagnosis <strong>3.2</strong>.
                                            </div>
                                        </div>
                                    )}
                                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mt-2 pt-2 border-top">
                                        {isPeriodArchived ? (
                                            <div className="alert alert-info border-info-subtle small mb-0 py-2 px-3 w-100">
                                                <i className="fas fa-info-circle me-2"></i>
                                                <strong>Siklus IDP Tahun {workspace?.selected_period?.year} (Manual / Referensi HCDP 2025–2029):</strong>{' '}
                                                Dokumen IDP Tahun {workspace?.selected_period?.year} disusun secara manual (luring) sebelum implementasi penuh modul IDP digital, dan telah menjadi referensi penyusunan RAP Unit Kerja serta HCDP 2025–2029. Penyusunan IDP digital penuh dimulai pada siklus tahun aktif berikutnya.
                                            </div>
                                        ) : (
                                            <>
                                                <div className="small text-muted mb-0">
                                                    Atasan langsung (<code>{snap.atasan_nama || 'Belum disetel'}</code>) dan pemetaan kompetensi SIMANTAP akan ditarik otomatis ke Formulir 1.
                                                </div>
                                                <div className="d-flex flex-wrap gap-2 ms-auto flex-shrink-0">
                                                    {previousIdpSummary?.unfinished_items_count > 0 && (
                                                        <button
                                                            className="btn btn-outline-primary btn-sm px-3 py-2 fw-semibold"
                                                            onClick={() => handleCreateDraft(true)}
                                                            disabled={saving}
                                                        >
                                                            <i className="fas fa-level-up-alt me-1"></i>
                                                            Buat Draf + Tarik {previousIdpSummary.unfinished_items_count} Butir ({previousIdpSummary.year})
                                                        </button>
                                                    )}
                                                    <button className="btn btn-primary btn-sm px-3 py-2 fw-semibold" onClick={() => handleCreateDraft(false)} disabled={saving}>
                                                        <i className="fas fa-file-signature me-2"></i>
                                                        Buat Draf Formulir 1 IDP
                                                    </button>
                                                </div>
                                            </>
                                        )}
                                    </div>
                                </div>
                            ) : (
                                <>
                                    {/* Compact 5-Step Bar */}
                                    <div className="idp-stepper-bar align-items-center">
                                        {[
                                            {
                                                step: 1,
                                                title: 'Bagian A',
                                                subtitle: 'Data Diri & SIMANTAP',
                                                unlocked: true,
                                                done: isStep1Done,
                                                tooltip: 'Langkah 1: Sinkronisasi Profil & SIMANTAP',
                                            },
                                            {
                                                step: 2,
                                                title: 'Bagian B',
                                                subtitle: 'Diagnosis (1.1–5.3)',
                                                unlocked: isStep2Unlocked,
                                                done: isStep2Done,
                                                tooltip: !isStep2Unlocked ? 'Simpan Langkah 1 terlebih dahulu' : 'Langkah 2: Diagnosis Kebutuhan',
                                            },
                                            {
                                                step: 3,
                                                title: 'Bagian C',
                                                subtitle: 'Rencana Belajar',
                                                count: planItems.length,
                                                unlocked: isStep3Unlocked,
                                                done: isStep3Done,
                                                tooltip: !isStep3Unlocked ? 'Selesaikan & simpan Langkah 2 (Bagian B) terlebih dahulu' : 'Langkah 3: Rencana Pengembangan Kompetensi',
                                            },
                                            {
                                                step: 4,
                                                title: 'Dialog Kinerja',
                                                subtitle: 'Kesepakatan & Ajukan',
                                                unlocked: isStep4Unlocked,
                                                done: isStep4Done,
                                                tooltip: !isStep4Unlocked ? 'Selesaikan Langkah 2 & tambahkan minimal 1 rencana pada Langkah 3' : 'Langkah 4: Dialog Kinerja & Pengajuan',
                                            },
                                            {
                                                step: 5,
                                                title: 'Bagian D–E',
                                                subtitle: 'SKP & Triwulan',
                                                unlocked: isStep5Unlocked,
                                                done: idp.status === 'ACTIVE_SKP',
                                                badgeText: idp.status === 'APPROVED_CLO' ? 'Perlu Aktivasi' : null,
                                                tooltip: !isStep5Unlocked ? 'Terbuka setelah disahkan oleh CLO' : 'Langkah 5: Bagian D–E: SKP & Triwulan',
                                            },
                                        ].map((st, idx, arr) => {
                                            const isAct = activeStep === st.step;
                                            return (
                                                <React.Fragment key={st.step}>
                                                    <button
                                                        type="button"
                                                        className={`idp-step-pill ${isAct ? 'active' : ''} ${!st.unlocked ? 'opacity-75' : ''}`}
                                                        onClick={() => handleStepTransition(st.step)}
                                                        title={st.tooltip}
                                                    >
                                                        <span className="d-flex align-items-center gap-2" style={{ minWidth: 0 }}>
                                                            <span
                                                                className={`badge rounded-pill flex-shrink-0 ${isAct ? 'bg-white text-dark' : st.done ? 'bg-success-subtle text-success border border-success-subtle' : 'bg-light text-secondary border'}`}
                                                                style={{ fontSize: '0.68rem', minWidth: '22px', padding: '0.28em 0.45em' }}
                                                            >
                                                                {!st.unlocked ? (
                                                                    <i className="fas fa-lock" style={{ fontSize: '0.62rem' }}></i>
                                                                ) : st.done ? (
                                                                    <i className="fas fa-check" style={{ fontSize: '0.62rem' }}></i>
                                                                ) : (
                                                                    st.step
                                                                )}
                                                            </span>
                                                            <span className="d-flex flex-column text-start" style={{ lineHeight: 1.2, minWidth: 0 }}>
                                                                <span className="fw-bold" style={{ fontSize: '0.75rem' }}>{st.title}</span>
                                                                <span className={isAct ? 'opacity-75' : 'text-muted'} style={{ fontSize: '0.67rem', fontWeight: 500 }}>
                                                                    {st.subtitle}
                                                                </span>
                                                            </span>
                                                        </span>
                                                        {st.badgeText && (
                                                            <span className="badge bg-info text-dark ms-1" style={{ fontSize: '0.62rem' }}>
                                                                {st.badgeText}
                                                            </span>
                                                        )}
                                                        {st.count !== undefined && (
                                                            <span
                                                                className={`badge rounded-pill flex-shrink-0 ${isAct ? 'bg-white bg-opacity-25 text-white' : 'bg-secondary-subtle text-dark'}`}
                                                                style={{ fontSize: '0.66rem' }}
                                                            >
                                                                {st.count}
                                                            </span>
                                                        )}
                                                    </button>
                                                    {idx < arr.length - 1 && (
                                                        <i className="fas fa-chevron-right text-muted d-none d-md-inline" style={{ fontSize: '0.68rem' }} aria-hidden="true"></i>
                                                    )}
                                                </React.Fragment>
                                            );
                                        })}
                                    </div>

                                    {/* Info Atasan Langsung Penerima IDP (selalu terlihat di tiap langkah) */}
                                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 px-3 py-2 mb-3 rounded bg-white border small shadow-sm">
                                        <div className="d-flex flex-wrap align-items-center gap-2">
                                            <span className="text-muted">
                                                <i className="fas fa-user-tie text-primary me-1"></i>
                                                Atasan Penerima IDP:
                                            </span>
                                            <strong className={(snap.atasan_nama || idp?.supervisor_detail?.full_name) ? 'text-dark' : 'text-danger'}>
                                                {snap.atasan_nama || idp?.supervisor_detail?.full_name || 'Belum disetel'}
                                            </strong>
                                            {(snap.atasan_nip || idp?.supervisor_detail?.nip) && (
                                                <span className="badge bg-light text-muted border">
                                                    NIP: {snap.atasan_nip || idp?.supervisor_detail?.nip}
                                                </span>
                                            )}
                                            {snap.unit_organisasi && (
                                                <span className="text-muted d-none d-md-inline">• {snap.unit_organisasi}</span>
                                            )}
                                        </div>
                                        {isEditable && (
                                            <Link
                                                to="/student/profile/"
                                                className="btn btn-outline-primary btn-sm d-inline-flex align-items-center justify-content-center gap-1 py-1 px-2"
                                                style={{ fontSize: '0.72rem', lineHeight: 1.2 }}
                                            >
                                                <i className="fas fa-user-edit"></i>
                                                <span>Ubah Atasan di Profil</span>
                                            </Link>
                                        )}
                                    </div>

                                    {/* STEP 1: BAGIAN A + SIMANTAP */}
                                    {activeStep === 1 && (
                                        <div className="idp-compact-card mb-3">
                                            <div className="card-header fw-semibold d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                <span>1. Bagian A — Data Diri Pegawai &amp; Gap Kompetensi SIMANTAP</span>
                                                <div className="d-flex flex-wrap gap-1 align-items-center">
                                                    <button
                                                        type="button"
                                                        className={`btn btn-sm py-0 px-2 ${showPriorityInfo ? 'btn-info text-dark' : 'btn-outline-secondary'}`}
                                                        onClick={() => setShowPriorityInfo(!showPriorityInfo)}
                                                    >
                                                        <i className="fas fa-compass me-1"></i>Arah Prioritas HCDP
                                                    </button>
                                                    {idp.status === 'DRAFT' && (
                                                        <button
                                                            type="button"
                                                            className="btn btn-outline-danger btn-sm py-0 px-2"
                                                            onClick={handleDeleteDraft}
                                                            disabled={saving}
                                                            title="Hapus draf ini dan kembali ke halaman inisial"
                                                        >
                                                            <i className="fas fa-undo me-1"></i>Batalkan Draf
                                                        </button>
                                                    )}
                                                    <button className="btn btn-primary btn-sm py-0 px-2" onClick={() => setActiveStep(2)}>
                                                        Lanjut ke 2. Bagian B <i className="fas fa-arrow-right ms-1"></i>
                                                    </button>
                                                </div>
                                            </div>
                                            <div className="card-body">
                                                {showPriorityInfo && (
                                                    <div className="mb-3 p-2 rounded bg-info-subtle border">
                                                        <div className="small fw-bold text-dark mb-1">
                                                            Arah Prioritas Pembelajaran Instansi ({workspace?.selected_period?.year}):
                                                            {workspace?.selected_period?.hcdp_period_title && (
                                                                <span className="badge bg-primary-subtle text-primary ms-2 fw-normal" style={{ fontSize: '0.67rem' }}>
                                                                    <i className="fas fa-link me-1"></i>{workspace.selected_period.hcdp_period_title}
                                                                </span>
                                                            )}
                                                        </div>
                                                        {workspace?.selected_period?.hcdp_executive_summary &&
                                                            workspace.selected_period.hcdp_executive_summary.trim() !== (workspace?.selected_period?.priority_direction || '').trim() && (
                                                            <div className="px-2 py-1 rounded bg-white border border-primary-subtle small text-dark mb-2">
                                                                <strong className="text-primary">Arah Strategis HCDP 5 Tahunan:</strong>{' '}
                                                                {workspace.selected_period.hcdp_executive_summary}
                                                            </div>
                                                        )}
                                                        <div className="row g-1">
                                                            {parsePriorityPoints(workspace?.selected_period?.priority_direction).map((pt, idx) => (
                                                                <div key={idx} className="col-md-6">
                                                                    <div className="px-2 py-1 rounded bg-white border small text-dark">{pt}</div>
                                                                </div>
                                                            ))}
                                                        </div>
                                                    </div>
                                                )}
                                                <div className="row g-2 small mb-2 bg-light p-2 rounded border">
                                                    <div className="col-md-4"><strong>Nama:</strong> {snap.nama || '-'}</div>
                                                    <div className="col-md-4"><strong>NIP:</strong> {snap.nip || '-'}</div>
                                                    <div className="col-md-4"><strong>Golongan:</strong> {snap.pangkat_golongan || '-'}</div>
                                                    <div className="col-md-4"><strong>Jabatan:</strong> {snap.jabatan || '-'}</div>
                                                    <div className="col-md-4"><strong>Unit Organisasi:</strong> {snap.unit_kerja || '-'}</div>
                                                    <div className="col-md-4"><strong>Unit Organisasi Induk:</strong> {snap.unit_organisasi_induk || '-'}</div>
                                                    {snap.position_hierarchy_summary && (
                                                        <div className="col-md-12">
                                                            <strong>Jejak Jabatan &amp; Unit:</strong>{' '}
                                                            <span className="text-primary">{snap.position_hierarchy_summary}</span>
                                                        </div>
                                                    )}
                                                    <div className="col-md-12">
                                                        <strong>Atasan Langsung:</strong>{' '}
                                                        {snap.atasan_nama ? `${snap.atasan_nama} (${snap.atasan_nip})` : <span className="text-danger">Belum diatur di Profil</span>}
                                                    </div>
                                                </div>

                                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3 px-3 py-2 rounded bg-primary-subtle border border-primary-subtle small">
                                                    <div className="text-dark">
                                                        <i className="fas fa-info-circle text-primary me-1"></i>
                                                        Jika ada kekeliruan data kepegawaian di atas, perbarui melalui <strong>Edit Profil Peserta &rarr; Tab Kepegawaian DPD RI</strong>. Perubahan otomatis menyinkronkan Bagian A ini.
                                                    </div>
                                                    <Link
                                                        to="/student/profile/?tab=employee"
                                                        className="btn btn-outline-primary btn-sm d-inline-flex align-items-center gap-1 px-2 py-1 ms-auto flex-shrink-0"
                                                    >
                                                        <i className="fas fa-user-edit"></i>
                                                        <span>Edit Kepegawaian DPD RI</span>
                                                    </Link>
                                                </div>

                                                {isSimantapSynced && (
                                                    <div className="mb-3 p-2 rounded bg-light border">
                                                        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 small mb-1">
                                                            <strong>Pemetaan SIMANTAP ({simantap.standar_jenjang_label || simantap.jenjang_jabatan}):</strong>
                                                            <div className="d-flex gap-1">
                                                                <span className="badge bg-success-subtle text-success">Memenuhi: {simantapMet}/{simantapEvaluated}</span>
                                                                <span className={`badge ${deficitItems.length > 0 ? 'bg-warning-subtle text-dark' : 'bg-light text-muted border'}`}>Gap: {deficitItems.length}</span>
                                                            </div>
                                                        </div>
                                                        {deficitItems.length > 0 && (
                                                            <div className="d-flex flex-wrap gap-1 mt-1">
                                                                {deficitItems.map((d, idx) => (
                                                                    <span key={idx} className="badge bg-warning-subtle text-dark border">
                                                                        {d.nama || d.name || d.kompetensi || d.aspect} (Gap: {d.gap ?? '-'})
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                {jobSkj && (
                                                    <div className="mb-3 p-2 rounded bg-light border">
                                                        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 small mb-1">
                                                            <strong>
                                                                <i className="fas fa-book text-primary me-1"></i>
                                                                Standar Kompetensi Jabatan ({jobSkj.source_regulation || 'Persesjen 5/2023'}):{' '}
                                                                <span className="text-primary">{jobSkj.job_title}</span>
                                                            </strong>
                                                            <div className="d-flex flex-wrap align-items-center gap-1">
                                                                {jobSkj.job_group && (
                                                                    <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle">
                                                                        <i className="fas fa-layer-group me-1"></i>{jobSkj.job_group}
                                                                    </span>
                                                                )}
                                                                <span className="badge bg-primary-subtle text-primary border border-primary-subtle">
                                                                    {jobSkj.match_type === 'exact' ? 'Sesuai Nama Jabatan' : 'Acuan Jabatan Serumpun'}
                                                                </span>
                                                            </div>
                                                        </div>
                                                        {jobSkj.job_group && (
                                                            <div className="text-muted mb-1" style={{ fontSize: '0.72rem' }}>
                                                                <i className="fas fa-user-shield text-info me-1"></i>
                                                                Penelaah substansi IDP Anda: <strong>Kelompok Keahlian ({jobSkj.job_group})</strong>
                                                            </div>
                                                        )}
                                                        {skjTeknisList.length > 0 && (
                                                            <div className="mt-1">
                                                                <div className="d-flex flex-wrap align-items-center gap-1">
                                                                    {primarySkjList.map((tc, idx) => (
                                                                        <span key={`core-${tc.code}-${idx}`} className="badge bg-primary-subtle text-dark border border-primary-subtle" style={{ fontSize: '0.71rem' }}>
                                                                            <strong className="text-primary">{tc.code}</strong> {tc.name} (Target Lv. {tc.level})
                                                                            {colCompetencyCodes.has(tc.code) && (
                                                                                <span className="ms-1 badge bg-danger-subtle text-danger" style={{ fontSize: '0.62rem' }}>COL</span>
                                                                            )}
                                                                        </span>
                                                                    ))}
                                                                    {secondarySkjList.length > 0 && (
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-link btn-sm p-0 text-decoration-none ms-1"
                                                                            style={{ fontSize: '0.7rem' }}
                                                                            onClick={() => setShowAllSkjTeknis((prev) => !prev)}
                                                                        >
                                                                            {showAllSkjTeknis
                                                                                ? 'Sembunyikan kompetensi umum (Lv. 1)'
                                                                                : `+ Lihat ${secondarySkjList.length} kompetensi teknis umum (Lv. 1)`}
                                                                        </button>
                                                                    )}
                                                                </div>
                                                                {showAllSkjTeknis && secondarySkjList.length > 0 && (
                                                                    <div className="d-flex flex-wrap gap-1 mt-1 pt-1 border-top">
                                                                        {secondarySkjList.map((tc, idx) => (
                                                                            <span key={`sec-${tc.code}-${idx}`} className="badge bg-white text-muted border" style={{ fontSize: '0.69rem' }}>
                                                                                <strong>{tc.code}</strong> {tc.name} (Target Lv. {tc.level})
                                                                            </span>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                        {(jobSkj.required_trainings?.teknis || jobSkj.required_trainings?.fungsional || jobSkj.required_trainings?.manajerial) && (
                                                            <div className="text-muted mt-1" style={{ fontSize: '0.72rem' }}>
                                                                <strong>Persyaratan Pelatihan SKJ:</strong>{' '}
                                                                {[
                                                                    jobSkj.required_trainings?.manajerial && `Manajerial: ${jobSkj.required_trainings.manajerial}`,
                                                                    jobSkj.required_trainings?.teknis && `Teknis: ${jobSkj.required_trainings.teknis}`,
                                                                    jobSkj.required_trainings?.fungsional && `Fungsional: ${jobSkj.required_trainings.fungsional}`,
                                                                ].filter(Boolean).join(' • ')}
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                <div className="alert alert-light border mb-0 py-2 px-3">
                                                    <div className="d-flex justify-content-between align-items-center mb-1">
                                                        <strong className="small"><i className="fas fa-robot text-primary me-2"></i>Penilaian Mandiri Berbasis AI (Kepka LAN 605/2025)</strong>
                                                        <button className="btn btn-outline-primary btn-sm py-0" onClick={handleAskAI} disabled={aiLoading}>
                                                            {aiLoading ? 'Menganalisis...' : 'Minta Saran Manta AI'}
                                                        </button>
                                                    </div>
                                                    {aiResult ? (
                                                        <div className="small">
                                                            <p className="mb-1" style={{ whiteSpace: 'pre-line' }}>{aiResult.summary}</p>
                                                            {aiResult.suggested_courses?.length > 0 && (
                                                                <div className="mt-1">
                                                                    <strong className="text-dark">Rekomendasi Kursus LMS ({aiResult.suggested_courses.length}):</strong>
                                                                    <div className="d-flex flex-wrap gap-1 mt-1">
                                                                        {aiResult.suggested_courses.map((c) => (
                                                                            <span key={c.id} className="badge bg-primary-subtle text-primary border">
                                                                                {c.title} ({c.total_jam_pelatihan || 0} JP)
                                                                            </span>
                                                                        ))}
                                                                    </div>
                                                                </div>
                                                            )}
                                                            {aiResult.recommendation_basis && (
                                                                <div className="text-muted mt-1" style={{ fontSize: '0.72rem' }}>
                                                                    <i className="fas fa-filter me-1"></i>Dasar: {aiResult.recommendation_basis}
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <div className="small text-muted">
                                                            Terdeteksi <strong>{deficitItems.length}</strong> aspek kompetensi di bawah standar minimal SIMANTAP. Klik tombol di kanan untuk rekomendasi prioritas pembelajaran.
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="card-footer bg-white d-flex flex-wrap justify-content-end align-items-center gap-2">
                                                    <button type="button" className="btn btn-primary btn-sm" onClick={() => handleStepTransition(2)}>
                                                        Lanjut ke 2. Bagian B: Diagnosis <i className="fas fa-arrow-right ms-1"></i>
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* STEP 2: BAGIAN B (5 PILAR DIAGNOSIS TERPANDU) */}
                                    {activeStep === 2 && (
                                        <div className="idp-compact-card mb-3">
                                            <div className="card-header fw-semibold d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                <div className="d-flex flex-wrap align-items-center gap-2">
                                                    <span>2. Bagian B — Diagnosis Kebutuhan &amp; Arah Pengembangan (Kode 1.1 – 5.3)</span>
                                                    <span className={`badge ${diagnosisPilarsFilled === 5 ? 'bg-success' : 'bg-info text-dark'}`}>
                                                        Terisi: {diagnosisPilarsFilled} / 5 Pilar
                                                    </span>
                                                </div>
                                                {isEditable && (
                                                    <button type="button" className="btn btn-success btn-sm py-0 px-2" onClick={handleAutoFillFromRenstra}>
                                                        <i className="fas fa-magic me-1"></i>Isi Cerdas Otomatis (Renstra, HCDP, SKJ &amp; SIMANTAP)
                                                    </button>
                                                )}
                                            </div>
                                            <div className="card-body">
                                                {/* Panduan Ramah Pengguna */}
                                                <div className="alert alert-primary bg-primary-subtle border-primary-subtle py-2 px-3 mb-3 small text-dark">
                                                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-1">
                                                        <div className="fw-bold">
                                                            <i className="fas fa-lightbulb text-primary me-1"></i>
                                                            Panduan Singkat Pengisian Bagian B (Dasar Penentuan Kebutuhan Belajar Anda)
                                                        </div>
                                                        <button
                                                            type="button"
                                                            className="btn btn-outline-primary btn-sm py-0 px-2"
                                                            style={{ fontSize: '0.72rem' }}
                                                            onClick={() => setShowBagianBGlossary((prev) => !prev)}
                                                        >
                                                            <i className={`fas fa-book-open me-1`}></i>
                                                            {showBagianBGlossary ? 'Sembunyikan Kamus Istilah' : 'Lihat Kamus Singkatan & Istilah'}
                                                        </button>
                                                    </div>
                                                    <div className="row g-2">
                                                        <div className="col-md-4">
                                                            <strong>1. Tujuan Bagian Ini:</strong> Memetakan alasan mengapa Anda butuh pelatihan/pengembangan tahun ini (dari arah organisasi, IKU unit, SKP, hasil uji kompetensi, hingga rencana karier).
                                                        </div>
                                                        <div className="col-md-4">
                                                            <strong>2. Cara Tercepat:</strong> Klik tombol hijau <em>"Isi Otomatis dari Renstra &amp; HCDP"</em> di kanan atas, lalu pilih item tambahan dari dropdown atau tombol <code>+</code> di tiap Pilar.
                                                        </div>
                                                        <div className="col-md-4">
                                                            <strong>3. Tidak Wajib Semua:</strong> Isi saja Pilar/kode yang paling relevan dengan tugas jabatan Anda saat ini (kode ini nantinya menjadi rujukan di Langkah 3).
                                                        </div>
                                                    </div>
                                                    {showBagianBGlossary && (
                                                        <div className="mt-2 pt-2 border-top border-primary-subtle">
                                                            <div className="fw-semibold mb-1" style={{ fontSize: '0.76rem' }}>
                                                                <i className="fas fa-spell-check text-primary me-1"></i>
                                                                Kamus Singkatan &amp; Istilah pada Bagian B:
                                                            </div>
                                                            <div className="row g-1" style={{ fontSize: '0.74rem' }}>
                                                                {[
                                                                    {
                                                                        term: 'HCDP',
                                                                        full: 'Human Capital Development Plan (Rencana Pengembangan Kompetensi Instansi)',
                                                                        desc: 'Dokumen induk arah pengembangan kompetensi seluruh ASN Setjen DPD RI (Persesjen HCDP 2025–2029).',
                                                                    },
                                                                    {
                                                                        term: 'Renstra',
                                                                        full: 'Rencana Strategis',
                                                                        desc: 'Dokumen rencana 5 tahunan yang memuat sasaran strategis, sasaran program, dan sasaran kegiatan Setjen DPD RI.',
                                                                    },
                                                                    {
                                                                        term: 'Core Business',
                                                                        full: 'Bisnis Inti / Tugas Pokok Kelembagaan',
                                                                        desc: 'Tugas utama Setjen DPD RI seperti dukungan legislasi (RUU), aspirasi daerah (ASMASDA), dan persidangan.',
                                                                    },
                                                                    {
                                                                        term: 'Cascading',
                                                                        full: 'Penurunan / Penyelarasan Sasaran',
                                                                        desc: 'Proses menurunkan target kinerja dari tingkat instansi/pimpinan ke unit kerja hingga ke tugas individu pegawai.',
                                                                    },
                                                                    {
                                                                        term: 'IKU',
                                                                        full: 'Indikator Kinerja Utama',
                                                                        desc: 'Ukuran keberhasilan utama pencapaian sasaran strategis instansi atau unit kerja.',
                                                                    },
                                                                    {
                                                                        term: 'IKK',
                                                                        full: 'Indikator Kinerja Kegiatan',
                                                                        desc: 'Ukuran keberhasilan spesifik pada level kegiatan unit kerja yang tercantum di Renstra.',
                                                                    },
                                                                    {
                                                                        term: 'SKP & RHK',
                                                                        full: 'Sasaran Kinerja Pegawai & Rencana Hasil Kerja',
                                                                        desc: 'Target kerja tahunan individu ASN pada aplikasi e-Kinerja BKN yang harus dicapai.',
                                                                    },
                                                                    {
                                                                        term: 'SIMANTAP',
                                                                        full: 'Sistem Informasi Manajemen Talenta Pegawai',
                                                                        desc: 'Data pemetaan kompetensi manajerial & sosio-kultural serta hasil uji kompetensi pegawai Setjen DPD RI.',
                                                                    },
                                                                    {
                                                                        term: 'Self-Assessment',
                                                                        full: 'Penilaian Mandiri / Evaluasi Diri',
                                                                        desc: 'Penilaian jujur oleh diri sendiri untuk mengenali kompetensi yang sudah dikuasai dan yang masih perlu ditingkatkan.',
                                                                    },
                                                                    {
                                                                        term: 'Gap Kompetensi',
                                                                        full: 'Kesenjangan Kompetensi',
                                                                        desc: 'Selisih antara tingkat kompetensi yang dipersyaratkan jabatan dengan kemampuan Anda saat ini.',
                                                                    },
                                                                    {
                                                                        term: 'SKJ',
                                                                        full: 'Standar Kompetensi Jabatan',
                                                                        desc: 'Daftar kompetensi manajerial, sosio-kultural, dan teknis minimal yang wajib dimiliki pemegang suatu jabatan.',
                                                                    },
                                                                    {
                                                                        term: 'Bangkom',
                                                                        full: 'Pengembangan Kompetensi',
                                                                        desc: 'Upaya peningkatan pengetahuan, keterampilan, dan sikap kerja ASN (pelatihan, kursus, coaching, atau belajar mandiri).',
                                                                    },
                                                                ].map((item) => (
                                                                    <div key={item.term} className="col-md-6 col-xl-4">
                                                                        <div className="bg-white bg-opacity-75 rounded px-2 py-1 border border-primary-subtle h-100">
                                                                            <span className="fw-bold text-primary">{item.term}</span>{' '}
                                                                            <span className="text-dark fw-semibold">({item.full}):</span>{' '}
                                                                            <span className="text-muted">{item.desc}</span>
                                                                        </div>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>

                                                {/* Contoh Isian Sesuai Rumpun Jabatan (7 Rumpun Setjen DPD RI) */}
                                                <div className="p-2 px-3 rounded border bg-success-subtle border-success-subtle mb-3 small text-dark">
                                                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                        <div className="fw-bold text-success-emphasis">
                                                            <i className="fas fa-user-tag me-1"></i>
                                                            Contoh Isian Sesuai Rumpun Jabatan Setjen DPD RI
                                                        </div>
                                                        <div className="d-flex flex-wrap align-items-center gap-1">
                                                            <SearchableSelect
                                                                allowEmpty={false}
                                                                style={{ width: 'auto', minWidth: '250px', maxWidth: '330px' }}
                                                                value={selectedRumpunId}
                                                                onChange={(val) => setSelectedRumpunId(val)}
                                                                searchPlaceholder="Cari rumpun / nama jabatan..."
                                                                options={RUMPUN_JABATAN_EXAMPLES.map((r) => ({ value: r.id, label: r.label }))}
                                                            />
                                                            {isEditable && (
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-success btn-sm py-0 px-2"
                                                                    style={{ fontSize: '0.72rem' }}
                                                                    onClick={handleApplyRumpunBagianB}
                                                                >
                                                                    <i className="fas fa-copy me-1"></i>Terapkan ke Kolom Kosong
                                                                </button>
                                                            )}
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-success btn-sm py-0 px-2"
                                                                style={{ fontSize: '0.72rem' }}
                                                                onClick={() => setShowRumpunGuide((p) => !p)}
                                                            >
                                                                {showRumpunGuide ? 'Tutup Contoh' : 'Lihat Contoh'}
                                                            </button>
                                                        </div>
                                                    </div>
                                                    <div className="text-muted mt-1" style={{ fontSize: '0.72rem' }}>
                                                        <strong>Jabatan terkait:</strong> {activeRumpun.jabatanList}
                                                    </div>
                                                    {showRumpunGuide && (
                                                        <div className="row g-1 mt-1 pt-2 border-top border-success-subtle" style={{ fontSize: '0.73rem' }}>
                                                            <div className="col-md-6">
                                                                <div className="bg-white bg-opacity-75 rounded p-2 border h-100">
                                                                    <div><strong>1.1 Arah Pembelajaran:</strong> {activeRumpun.bagianB.analysis_1_1_org_learning}</div>
                                                                    <div className="mt-1"><strong>3.1 SKP Berjalan:</strong> {activeRumpun.bagianB.analysis_3_1_current_skp}</div>
                                                                    <div className="mt-1"><strong>3.2 Penilaian Terakhir:</strong> {activeRumpun.bagianB.analysis_3_2_last_eval}</div>
                                                                </div>
                                                            </div>
                                                            <div className="col-md-6">
                                                                <div className="bg-white bg-opacity-75 rounded p-2 border h-100">
                                                                    <div><strong>4.2 Manajerial / Soskul:</strong> {activeRumpun.bagianB.self_manajerial} • {activeRumpun.bagianB.self_soskul}</div>
                                                                    <div className="mt-1"><strong>4.2 Teknis SKJ:</strong> {activeRumpun.bagianB.self_teknis}</div>
                                                                    <div className="mt-1"><strong>5.1 &amp; 5.3 Karier:</strong> {activeRumpun.bagianB.analysis_5_1_career_overview} ({activeRumpun.bagianB.analysis_5_3_career_comp_need})</div>
                                                                </div>
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>

                                                <form onSubmit={handleSaveAnalysis} className="d-flex flex-column gap-3 small">
                                                    {/* PILAR 1 */}
                                                    <div className="p-3 rounded border bg-light">
                                                        <div className="mb-2">
                                                            <div className="d-flex flex-wrap align-items-center gap-2">
                                                                <span className="badge bg-primary">Pilar 1</span>
                                                                <strong className="text-dark">Arah Pembelajaran &amp; Referensi HCDP Instansi (Kode 1.1 – 1.2)</strong>
                                                            </div>
                                                            <div className="text-muted mt-1" style={{ fontSize: '0.76rem' }}>
                                                                <strong>Apa yang diisi?</strong> Fokus program pengembangan kompetensi instansi Setjen DPD RI yang berkaitan dengan pekerjaan Anda (misal: Transformasi Digital, Legislasi, atau Budaya BerAKHLAK).
                                                            </div>
                                                        </div>
                                                        <div className="row g-2">
                                                            <div className="col-md-6">
                                                                <label className="form-label fw-semibold mb-1">1.1 Arah Pembelajaran Instansi</label>
                                                                {isEditable && (
                                                                    <div className="d-flex flex-wrap gap-1 mb-1">
                                                                        {workspace?.selected_period?.priority_direction && (
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-outline-primary btn-sm py-0 px-2"
                                                                                style={{ fontSize: '0.7rem' }}
                                                                                onClick={() => appendTextLine('analysis_1_1_org_learning', workspace.selected_period.priority_direction)}
                                                                            >
                                                                                + Arah Strategis Periode {workspace.selected_period.year}
                                                                            </button>
                                                                        )}
                                                                        {['Penguatan Core Business Legislasi', 'Transformasi Digital & Data', 'Kepemimpinan & Talenta', 'Budaya Belajar & Kolaborasi'].map((lbl) => (
                                                                            <button
                                                                                key={lbl}
                                                                                type="button"
                                                                                className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                                                style={{ fontSize: '0.7rem' }}
                                                                                onClick={() => appendTextLine('analysis_1_1_org_learning', `Fokus: ${lbl}`)}
                                                                            >
                                                                                + {lbl}
                                                                            </button>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                                {renderOptionChipsField('analysis_1_1_org_learning', 'Pilih satu atau lebih fokus arah pembelajaran di atas')}
                                                            </div>
                                                            <div className="col-md-6">
                                                                <label className="form-label fw-semibold mb-1">1.2 Referensi Dokumen / Program HCDP Instansi</label>
                                                                {isEditable && sortedHcdpMandates.length > 0 && (
                                                                    <SearchableSelect
                                                                        className="mb-1"
                                                                        value=""
                                                                        placeholder="+ Pilih Mandat Strategis HCDP (Form 1)..."
                                                                        searchPlaceholder="Cari mandat / unit..."
                                                                        options={sortedHcdpMandates.map((m) => {
                                                                            const isUnitMatch = m.responsible_unit && relevantUnitIds.includes(String(m.responsible_unit));
                                                                            return {
                                                                                value: `[Mandat HCDP] ${m.mandate_text} (${m.responsible_unit_name})`,
                                                                                label: `${isUnitMatch ? '[Unit Anda] ' : ''}${m.mandate_text} — ${m.responsible_unit_name}`,
                                                                            };
                                                                        })}
                                                                        onChange={(val) => {
                                                                            if (val) appendTextLine('analysis_1_2_hcdp_ref', val);
                                                                        }}
                                                                    />
                                                                )}
                                                                {isEditable && sortedHcdpPrograms.length > 0 && (
                                                                    <SearchableSelect
                                                                        className="mb-1"
                                                                        value=""
                                                                        placeholder="+ Pilih rujukan Program HCDP 2025–2029..."
                                                                        searchPlaceholder="Cari program HCDP..."
                                                                        options={sortedHcdpPrograms.map((p) => ({
                                                                            value: `[HCDP] ${p.competency_name} (${p.method} - ${p.pathway_display})`,
                                                                            label: `${p.competency_name} (${p.method} - ${p.pathway_display})`,
                                                                        }))}
                                                                        onChange={(val) => {
                                                                            if (val) appendTextLine('analysis_1_2_hcdp_ref', val);
                                                                        }}
                                                                    />
                                                                )}
                                                                {renderOptionChipsField('analysis_1_2_hcdp_ref', 'Pilih mandat atau program HCDP dari daftar di atas')}
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* PILAR 2 */}
                                                    <div className="p-3 rounded border bg-light">
                                                        <div className="mb-2">
                                                            <div className="d-flex flex-wrap align-items-center gap-2">
                                                                <span className="badge bg-primary">Pilar 2</span>
                                                                <strong className="text-dark">Cascading Sasaran Renstra &amp; IKU Unit Kerja (Kode 2.1 – 2.3)</strong>
                                                            </div>
                                                            <div className="text-muted mt-1" style={{ fontSize: '0.76rem' }}>
                                                                <strong>Apa yang diisi?</strong> Pilih Sasaran Strategis DPD RI (2.1), Sasaran Program (2.2), dan Sasaran Kegiatan/IKK unit Anda (2.3) dari daftar resmi Renstra yang perlu Anda dukung.
                                                            </div>
                                                        </div>
                                                        <div className="row g-2">
                                                            <div className="col-md-4">
                                                                <label className="form-label fw-semibold mb-1">2.1 Sasaran Strategis DPD RI</label>
                                                                {isEditable && strategicIkus.length > 0 && (
                                                                    <SearchableSelect
                                                                        className="mb-1"
                                                                        value=""
                                                                        placeholder="+ Pilih Sasaran Strategis..."
                                                                        searchPlaceholder="Cari sasaran strategis..."
                                                                        options={strategicIkus.map((x) => ({
                                                                            value: `[${x.code}] ${x.title}`,
                                                                            label: `[${x.code}] ${x.title}`,
                                                                        }))}
                                                                        onChange={(val) => {
                                                                            if (val) appendTextLine('analysis_2_1_strategic_goal', val);
                                                                        }}
                                                                    />
                                                                )}
                                                                {renderOptionChipsField('analysis_2_1_strategic_goal', 'Pilih Sasaran Strategis dari dropdown di atas')}
                                                            </div>
                                                            <div className="col-md-4">
                                                                <label className="form-label fw-semibold mb-1">2.2 Sasaran Program Terkait</label>
                                                                {isEditable && programIkus.length > 0 && (
                                                                    <SearchableSelect
                                                                        className="mb-1"
                                                                        value=""
                                                                        placeholder="+ Pilih Sasaran Program (auto-cascade 2.1)..."
                                                                        searchPlaceholder="Cari sasaran program..."
                                                                        options={programIkus.map((x) => ({
                                                                            value: String(x.id),
                                                                            label: `${x.organization_unit && relevantUnitIds.includes(String(x.organization_unit)) ? '[Unit Anda] ' : ''}[${x.code}] ${x.title}`,
                                                                        }))}
                                                                        onChange={(val) => {
                                                                            const found = programIkus.find((x) => String(x.id) === String(val));
                                                                            if (found) handleSelectProgramIku(found);
                                                                        }}
                                                                    />
                                                                )}
                                                                {renderOptionChipsField('analysis_2_2_program_goal', 'Pilih Sasaran Program dari dropdown di atas')}
                                                            </div>
                                                            <div className="col-md-4">
                                                                <label className="form-label fw-semibold mb-1">2.3 Sasaran Kegiatan / IKK Unit</label>
                                                                {isEditable && activityIkus.length > 0 && (
                                                                    <SearchableSelect
                                                                        className="mb-1"
                                                                        value=""
                                                                        placeholder="+ Pilih IKK Unit (auto-cascade 2.2 & 2.1)..."
                                                                        searchPlaceholder="Cari IKK / kegiatan unit..."
                                                                        options={activityIkus.map((x) => ({
                                                                            value: String(x.id),
                                                                            label: `${x.organization_unit && relevantUnitIds.includes(String(x.organization_unit)) ? '[Unit Anda] ' : ''}[${x.code}] ${x.title}`,
                                                                        }))}
                                                                        onChange={(val) => {
                                                                            const found = activityIkus.find((x) => String(x.id) === String(val));
                                                                            if (found) handleSelectActivityIku(found);
                                                                        }}
                                                                    />
                                                                )}
                                                                {renderOptionChipsField('analysis_2_3_activity_goal', 'Pilih IKK Unit dari dropdown di atas')}
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* PILAR 3 */}
                                                    <div className="p-3 rounded border bg-light">
                                                        <div className="mb-2">
                                                            <div className="d-flex flex-wrap align-items-center gap-2">
                                                                <span className="badge bg-primary">Pilar 3</span>
                                                                <strong className="text-dark">Informasi Kinerja Individu / e-Kinerja SKP (Kode 3.1 – 3.2)</strong>
                                                            </div>
                                                            <div className="text-muted mt-1" style={{ fontSize: '0.76rem' }}>
                                                                <strong>Apa yang diisi?</strong> Tuliskan target pekerjaan utama Anda di SKP tahun ini (3.1) serta predikat/catatan evaluasi kinerja terakhir dari atasan (3.2) agar pelatihan yang dipilih langsung membantu pencapaian SKP.
                                                            </div>
                                                        </div>
                                                        <div className="row g-2">
                                                            <div className="col-md-6">
                                                                <label className="form-label fw-semibold mb-1">3.1 Sasaran Kinerja Pegawai (SKP) Berjalan</label>
                                                                {isEditable && (
                                                                    <div className="d-flex flex-wrap gap-1 mb-1">
                                                                        {activityIkus.slice(0, 2).map((ik) => (
                                                                            <button
                                                                                key={`rhk-iku-${ik.id}`}
                                                                                type="button"
                                                                                className="btn btn-outline-primary btn-sm py-0 px-2"
                                                                                style={{ fontSize: '0.7rem' }}
                                                                                title={ik.title}
                                                                                onClick={() => appendTextLine('analysis_3_1_current_skp', `RHK SKP (Mendukung ${ik.code}): ${ik.title}`)}
                                                                            >
                                                                                + IKK {ik.code}
                                                                            </button>
                                                                        ))}
                                                                        {jobSkj?.nama_jabatan && (
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-outline-info btn-sm py-0 px-2 text-dark"
                                                                                style={{ fontSize: '0.7rem' }}
                                                                                onClick={() => appendTextLine('analysis_3_1_current_skp', `RHK SKP: Pelaksanaan tugas pokok ${jobSkj.nama_jabatan} sesuai target kinerja & SLA`)}
                                                                            >
                                                                                + Tugas Pokok {jobSkj.nama_jabatan.slice(0, 26)}{jobSkj.nama_jabatan.length > 26 ? '…' : ''}
                                                                            </button>
                                                                        )}
                                                                        {['Penyelesaian layanan/aplikasi sesuai SLA', 'Penyusunan kajian/naskah sesuai standar', 'Pengelolaan administrasi/anggaran akuntabel'].map((rhk) => (
                                                                            <button
                                                                                key={rhk}
                                                                                type="button"
                                                                                className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                                                style={{ fontSize: '0.7rem' }}
                                                                                onClick={() => appendTextLine('analysis_3_1_current_skp', `RHK SKP: ${rhk}`)}
                                                                            >
                                                                                + {rhk}
                                                                            </button>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                                {isEditable && (
                                                                    <SearchableSelect
                                                                        className="mb-1"
                                                                        value=""
                                                                        placeholder="+ Pilih RHK SKP Berjalan..."
                                                                        searchPlaceholder="Cari RHK / target kinerja SKP..."
                                                                        options={[
                                                                            ...activityIkus.slice(0, 5).map((ik) => ({
                                                                                value: `RHK SKP (Mendukung ${ik.code}): ${ik.title}`,
                                                                                label: `[IKK ${ik.code}] ${ik.title}`,
                                                                            })),
                                                                            ...(jobSkj?.nama_jabatan ? [{
                                                                                value: `RHK SKP: Pelaksanaan tugas pokok ${jobSkj.nama_jabatan} sesuai target kinerja & SLA`,
                                                                                label: `Tugas Pokok ${jobSkj.nama_jabatan}`,
                                                                            }] : []),
                                                                            { value: 'RHK SKP: Penyelesaian layanan/aplikasi/sistem informasi sesuai SLA', label: 'Penyelesaian layanan / sistem informasi sesuai SLA' },
                                                                            { value: 'RHK SKP: Penyusunan kajian, naskah akademis, atau telaahan sesuai standar', label: 'Penyusunan kajian / naskah sesuai standar' },
                                                                            { value: 'RHK SKP: Pengelolaan administrasi kepegawaian, perencanaan, dan anggaran akuntabel', label: 'Pengelolaan administrasi / perencanaan / anggaran akuntabel' },
                                                                            { value: 'RHK SKP: Dukungan persidangan, pengawasan, dan pengelolaan aspirasi daerah tepat waktu', label: 'Dukungan persidangan & aspirasi daerah tepat waktu' },
                                                                        ]}
                                                                        onChange={(val) => {
                                                                            if (val) appendTextLine('analysis_3_1_current_skp', val);
                                                                        }}
                                                                    />
                                                                )}
                                                                {renderOptionChipsField('analysis_3_1_current_skp', 'Pilih RHK SKP dari chip atau dropdown di atas')}
                                                            </div>
                                                            <div className="col-md-6">
                                                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-1 mb-1">
                                                                    <label className="form-label fw-semibold mb-0">3.2 Penilaian Kinerja Terakhir (Predikat &amp; Umpan Balik)</label>
                                                                    {isEditable && simantapSkpLine && (
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-outline-info btn-sm py-0 px-2"
                                                                            style={{ fontSize: '0.7rem' }}
                                                                            onClick={() => appendTextLine('analysis_3_2_last_eval', simantapSkpLine)}
                                                                        >
                                                                            + Tarik Data SIMANTAP
                                                                        </button>
                                                                    )}
                                                                </div>
                                                                {isSimantapSynced && (
                                                                    <div className="d-flex flex-wrap gap-1 mb-1" style={{ fontSize: '0.72rem' }}>
                                                                        <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle">
                                                                            SKP SIMANTAP: {kinerjaTalenta.skp?.predikat || 'Belum Dinilai'}
                                                                            {kinerjaTalenta.skp?.nilai !== null && kinerjaTalenta.skp?.nilai !== undefined ? ` (${kinerjaTalenta.skp.nilai})` : ''}
                                                                        </span>
                                                                        <span className="badge bg-primary-subtle text-primary border border-primary-subtle">
                                                                            Nilai Kinerja: {kinerjaTalenta.nilai_kinerja ?? '-'}
                                                                        </span>
                                                                    </div>
                                                                )}
                                                                {isEditable && (
                                                                    <SearchableSelect
                                                                        className="mb-1"
                                                                        value=""
                                                                        placeholder="+ Pilih Predikat Kinerja Terakhir..."
                                                                        searchPlaceholder="Cari predikat kinerja..."
                                                                        options={[
                                                                            { value: 'Predikat Kinerja Terakhir: Sangat Baik (100) — dipertahankan & penguatan inovasi', label: 'Sangat Baik (100)' },
                                                                            { value: 'Predikat Kinerja Terakhir: Baik (80) — perlu penguatan kompetensi teknis/manajerial', label: 'Baik (80)' },
                                                                            { value: 'Predikat Kinerja Terakhir: Butuh Perbaikan (60) — prioritas pembinaan kompetensi', label: 'Butuh Perbaikan (60)' },
                                                                            { value: 'Predikat Kinerja Terakhir: Kurang (40) — wajib intervensi pelatihan & coaching', label: 'Kurang (40)' },
                                                                            { value: 'Predikat Kinerja Terakhir: Sangat Kurang (20) — pembinaan intensif & pendampingan', label: 'Sangat Kurang (20)' },
                                                                            { value: 'Pegawai Baru / CPNS / Mutasi (Belum memiliki evaluasi SKP periode sebelumnya)', label: 'Belum Ada Evaluasi (CPNS / Mutasi)' },
                                                                        ]}
                                                                        onChange={(val) => {
                                                                            if (val) appendTextLine('analysis_3_2_last_eval', val);
                                                                        }}
                                                                    />
                                                                )}
                                                                {renderOptionChipsField('analysis_3_2_last_eval', 'Tarik data SIMANTAP atau pilih predikat kinerja di atas')}
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* PILAR 4 */}
                                                    <div className="p-3 rounded border bg-light">
                                                        <div className="d-flex flex-wrap justify-content-between align-items-start gap-2 mb-2">
                                                            <div>
                                                                <div className="d-flex flex-wrap align-items-center gap-2">
                                                                    <span className="badge bg-primary">Pilar 4</span>
                                                                    <strong className="text-dark">Kompetensi Jabatan: Hasil SIMANTAP &amp; Self-Assessment (Kode 4.1 – 4.2)</strong>
                                                                </div>
                                                                <div className="text-muted mt-1" style={{ fontSize: '0.76rem' }}>
                                                                    <strong>Apa yang diisi?</strong> Evaluasi diri Anda: kompetensi manajerial, sosio-kultural, dan teknis (SKJ) apa yang masih perlu ditingkatkan atau diperdalam untuk menunjang pekerjaan.
                                                                </div>
                                                            </div>
                                                            <div className="d-flex flex-wrap gap-1 align-items-center">
                                                                <span className="badge bg-white text-dark border">
                                                                    4.1 SIMANTAP: {isSimantapSynced ? `${simantapMet}/${simantapEvaluated} Memenuhi (${deficitItems.length} Gap)` : 'Belum Tersinkron'}
                                                                </span>
                                                                {isEditable && deficitItems.length > 0 && (
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-warning text-dark btn-sm py-0 px-2"
                                                                        onClick={handleCopySimantapGapsTo42}
                                                                    >
                                                                        <i className="fas fa-copy me-1"></i>Salin {deficitItems.length} Gap SIMANTAP ke 4.2
                                                                    </button>
                                                                )}
                                                                {isEditable && (analysisForm.self_teknis || analysisForm.self_manajerial) && (
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-primary btn-sm py-0 px-2"
                                                                        onClick={() => handleConvertDiagnosisToPlan(
                                                                            analysisForm.self_teknis ? 'TEKNIS' : 'MANAJERIAL',
                                                                            analysisForm.self_teknis || analysisForm.self_manajerial,
                                                                            '4.2'
                                                                        )}
                                                                    >
                                                                        <i className="fas fa-arrow-circle-right me-1"></i>Jadikan Usulan (Bagian C)
                                                                    </button>
                                                                )}
                                                            </div>
                                                        </div>
                                                        <div className="row g-2">
                                                            <div className="col-md-4">
                                                                <label className="form-label fw-semibold mb-1">4.2 Self-Assessment Manajerial</label>
                                                                {isEditable && (
                                                                    <div className="d-flex flex-wrap gap-1 mb-1">
                                                                        {['Integritas', 'Kerja Sama', 'Komunikasi', 'Orientasi pada Hasil', 'Pelayanan Publik', 'Pengembangan Diri dan Orang Lain', 'Mengelola Perubahan', 'Pengambilan Keputusan'].map((m) => (
                                                                            <button
                                                                                key={m}
                                                                                type="button"
                                                                                className="btn btn-outline-secondary btn-sm py-0 px-1"
                                                                                style={{ fontSize: '0.68rem' }}
                                                                                onClick={() => appendTextLine('self_manajerial', m)}
                                                                            >
                                                                                +{m}
                                                                            </button>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                                {renderOptionChipsField('self_manajerial', 'Pilih kompetensi manajerial dari opsi di atas')}
                                                            </div>
                                                            <div className="col-md-4">
                                                                <label className="form-label fw-semibold mb-1">4.2 Self-Assessment Sosio-Kultural</label>
                                                                {isEditable && (
                                                                    <div className="d-flex flex-wrap gap-1 mb-1">
                                                                        {['Perekat Bangsa', 'Budaya Kerja BerAKHLAK', 'Etika Publik & Kolaborasi', 'Kepekaan Budaya & Keberagaman', 'Empati & Pengelolaan Konflik'].map((sk) => (
                                                                            <button
                                                                                key={sk}
                                                                                type="button"
                                                                                className="btn btn-outline-secondary btn-sm py-0 px-1"
                                                                                style={{ fontSize: '0.68rem' }}
                                                                                onClick={() => appendTextLine('self_soskul', sk)}
                                                                            >
                                                                                +{sk}
                                                                            </button>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                                {renderOptionChipsField('self_soskul', 'Pilih kompetensi sosio-kultural dari opsi di atas')}
                                                            </div>
                                                            <div className="col-md-4">
                                                                <label className="form-label fw-semibold mb-1">4.2 Self-Assessment Teknis (SKJ)</label>
                                                                {isEditable && skjTeknisList.length > 0 && (
                                                                    <div className="d-flex flex-wrap gap-1 mb-1">
                                                                        {skjTeknisList.slice(0, 6).map((tc, idx) => (
                                                                            <button
                                                                                key={`${tc.code}-${idx}`}
                                                                                type="button"
                                                                                className="btn btn-outline-primary btn-sm py-0 px-1"
                                                                                style={{ fontSize: '0.68rem' }}
                                                                                title={`${tc.name} (Target Level ${tc.level})`}
                                                                                onClick={() => appendTextLine('self_teknis', `[${tc.code}] ${tc.name} (Target Level ${tc.level})`)}
                                                                            >
                                                                                + {tc.code} (Lv.{tc.level})
                                                                            </button>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                                {isEditable && (
                                                                    <div className="d-flex flex-wrap align-items-center gap-1 mb-1">
                                                                        <span className="text-success fw-semibold" style={{ fontSize: '0.67rem' }}>SE LAN 9/2025:</span>
                                                                        {['GEN-DIG-01', 'GEN-DIG-02', 'GEN-SIS-01', 'GEN-LAY-01', 'GEN-AKR-01'].map((gCode) => {
                                                                            const compObj = competenciesList.find((c) => c.code === gCode);
                                                                            if (!compObj) return null;
                                                                            return (
                                                                                <button
                                                                                    key={gCode}
                                                                                    type="button"
                                                                                    className="btn btn-outline-success btn-sm py-0 px-1"
                                                                                    style={{ fontSize: '0.66rem' }}
                                                                                    title={compObj.name}
                                                                                    onClick={() => appendTextLine('self_teknis', `[${compObj.code}] ${compObj.name} (Prioritas SE LAN 9/2025)`)}
                                                                                >
                                                                                    + {gCode}
                                                                                </button>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                                {isEditable && colCompetencies.length > 0 && (
                                                                    <div className="d-flex flex-wrap align-items-center gap-1 mb-1">
                                                                        <span className="text-danger fw-semibold" style={{ fontSize: '0.68rem' }}>Prioritas COL:</span>
                                                                        {colCompetencies.slice(0, 4).map((c) => (
                                                                            <button
                                                                                key={`col-${c.id}`}
                                                                                type="button"
                                                                                className="btn btn-outline-danger btn-sm py-0 px-1"
                                                                                style={{ fontSize: '0.67rem' }}
                                                                                title={`${c.name} (Lv ${c.min_level}–${c.max_level})`}
                                                                                onClick={() => appendTextLine('self_teknis', `[${c.code}] ${c.name} (COL Lv.${c.min_level}-${c.max_level})`)}
                                                                            >
                                                                                + {c.code}
                                                                            </button>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                                {isEditable && competenciesList.length > 0 && (
                                                                    <SearchableSelect
                                                                        className="mb-1"
                                                                        value=""
                                                                        placeholder="+ Pilih dari Kamus Kompetensi SKJ..."
                                                                        searchPlaceholder="Cari kode / nama kompetensi..."
                                                                        options={sortedCompetenciesList.map((c) => ({
                                                                            value: `[${c.code}] ${c.name}`,
                                                                            label: `[${c.code}] ${c.name}${isCompetencyForUserRumpun(c) ? ' • [Sesuai Rumpun Anda]' : ''}${SE_LAN_PRIORITY_MAP[c.code] ? ` ★ Prioritas SE LAN 9/2025 (${SE_LAN_PRIORITY_MAP[c.code]})` : ''}`,
                                                                        }))}
                                                                        onChange={(val) => {
                                                                            if (val) appendTextLine('self_teknis', val);
                                                                        }}
                                                                    />
                                                                )}
                                                                {renderOptionChipsField('self_teknis', 'Pilih kompetensi teknis dari SKJ, SE LAN 9/2025, atau kamus di atas')}
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {/* PILAR 5 */}
                                                    <div className="p-3 rounded border bg-light">
                                                        <div className="mb-2">
                                                            <div className="d-flex flex-wrap align-items-center gap-2">
                                                                <span className="badge bg-primary">Pilar 5</span>
                                                                <strong className="text-dark">Rencana Karier &amp; Manajemen Talenta ASN (Kode 5.1 – 5.3)</strong>
                                                            </div>
                                                            <div className="text-muted mt-1" style={{ fontSize: '0.76rem' }}>
                                                                <strong>Apa yang diisi?</strong> Target karier Anda 1–3 tahun ke depan (misal: naik jenjang Jabatan Fungsional atau promosi), status pemetaan talenta (jika ada), dan syarat kompetensi/sertifikasi yang perlu disiapkan.
                                                            </div>
                                                        </div>
                                                        <div className="row g-2">
                                                            <div className="col-md-4">
                                                                <label className="form-label fw-semibold mb-1">5.1 Gambaran Rencana Karier</label>
                                                                {isEditable && (
                                                                    <SearchableSelect
                                                                        className="mb-1"
                                                                        value=""
                                                                        placeholder="+ Pilih Arah Rencana Karier..."
                                                                        searchPlaceholder="Cari arah rencana karier..."
                                                                        options={[
                                                                            { value: 'Kenaikan jenjang Jabatan Fungsional (JF) setingkat lebih tinggi', label: 'Kenaikan Jenjang JF' },
                                                                            { value: 'Kesiapan promosi ke Jabatan Pengawas / Administrator', label: 'Promosi Jabatan Pengawas / Administrator' },
                                                                            { value: 'Pendalaman kepakaran teknis pada unit kerja saat ini', label: 'Pendalaman Kepakaran Teknis' },
                                                                            { value: 'Rotasi / pengayaan tugas lintas unit kerja Setjen DPD RI', label: 'Rotasi / Pengayaan Lintas Unit' },
                                                                        ]}
                                                                        onChange={(val) => {
                                                                            if (val) appendTextLine('analysis_5_1_career_overview', val);
                                                                        }}
                                                                    />
                                                                )}
                                                                {renderOptionChipsField('analysis_5_1_career_overview', 'Pilih arah rencana karier dari dropdown di atas')}
                                                            </div>
                                                            <div className="col-md-4">
                                                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-1 mb-1">
                                                                    <label className="form-label fw-semibold mb-0">5.2 Informasi Manajemen Talenta</label>
                                                                    <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle" style={{ fontSize: '0.67rem' }}>
                                                                        Otomatis SIMANTAP
                                                                    </span>
                                                                </div>
                                                                <div className="rounded border bg-white p-2" style={{ minHeight: '78px' }}>
                                                                    <div className="d-flex flex-wrap gap-1 mb-1" style={{ fontSize: '0.7rem' }}>
                                                                        <span className={`badge ${kinerjaTalenta.is_mapped ? 'bg-success-subtle text-success border border-success-subtle' : 'bg-warning-subtle text-warning-emphasis border border-warning-subtle'}`}>
                                                                            {kinerjaTalenta.is_mapped ? 'Sudah Pemetaan' : 'Belum Pemetaan'}
                                                                        </span>
                                                                        {kinerjaTalenta.kotak_talenta && (
                                                                            <span className="badge bg-primary-subtle text-primary border border-primary-subtle">
                                                                                Kotak {kinerjaTalenta.kotak_talenta} (Pot: {kinerjaTalenta.nilai_potensial ?? '-'} / Kin: {kinerjaTalenta.nilai_kinerja ?? '-'})
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <div className="fw-semibold text-dark" style={{ fontSize: '0.75rem' }}>
                                                                        {simantapTalentLine}
                                                                    </div>
                                                                    <div className="text-muted mt-1" style={{ fontSize: '0.69rem' }}>
                                                                        Ditarik otomatis dari SIMANTAP (Kotak 9: Talent Pool / Suksesor, Kotak 7–8: Kinerja Optimal, Kosong: Belum Pemetaan).
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            <div className="col-md-4">
                                                                <label className="form-label fw-semibold mb-1">5.3 Kebutuhan Bangkom Karier</label>
                                                                {isEditable && (
                                                                    <SearchableSelect
                                                                        className="mb-1"
                                                                        value=""
                                                                        placeholder="+ Pilih Kebutuhan Bangkom Karier..."
                                                                        searchPlaceholder="Cari pelatihan / sertifikasi / jalur karier..."
                                                                        options={[
                                                                            ...((jobSkj?.recommended_courses || []).map((rc) => ({
                                                                                value: `[Rekomendasi SKJ] ${rc.title || rc}`,
                                                                                label: `[SKJ Jabatan] ${rc.title || rc}`,
                                                                            }))),
                                                                            { value: 'Uji Kompetensi & Persiapan Kenaikan Jenjang Jabatan Fungsional (JF)', label: 'Uji Kompetensi Kenaikan Jenjang JF' },
                                                                            { value: 'Pelatihan Kepemimpinan Pengawas (PKP) / Administrator (PKA)', label: 'Diklat Kepemimpinan (PKP / PKA)' },
                                                                            { value: 'Sertifikasi Profesi / Kompetensi Teknis Jabatan sesuai SKJ', label: 'Sertifikasi Profesi / Teknis SKJ' },
                                                                            { value: 'Coaching, Mentoring & Penugasan Proyek Strategis Lintas Unit', label: 'Coaching, Mentoring & Proyek Strategis' },
                                                                            { value: 'Tugas Belajar / Pendidikan Berkelanjutan (S2 / Spesialis)', label: 'Tugas Belajar / Studi Lanjut' },
                                                                        ]}
                                                                        onChange={(val) => {
                                                                            if (val) appendTextLine('analysis_5_3_career_comp_need', val);
                                                                        }}
                                                                    />
                                                                )}
                                                                {renderOptionChipsField('analysis_5_3_career_comp_need', 'Pilih kebutuhan bangkom karier dari dropdown di atas')}
                                                            </div>
                                                        </div>
                                                    </div>

                                                    {isEditable && (
                                                        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 pt-1">
                                                            <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setActiveStep(1)}>
                                                                <i className="fas fa-arrow-left me-1"></i>Kembali ke 1. Bagian A
                                                            </button>
                                                            <button type="submit" className="btn btn-primary btn-sm px-3" disabled={saving}>
                                                                Simpan &amp; Lanjut ke 3. Bagian C <i className="fas fa-arrow-right ms-1"></i>
                                                            </button>
                                                        </div>
                                                    )}
                                                </form>
                                            </div>
                                        </div>
                                    )}

                                    {/* STEP 3: BAGIAN C */}
                                    {activeStep === 3 && (
                                        <div className="d-flex flex-column gap-3">
                                            <div className="alert alert-primary bg-primary-subtle border-primary-subtle py-2 px-3 mb-0 small text-dark">
                                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-1">
                                                    <div className="fw-bold" style={{ minWidth: 0, flex: '1 1 220px' }}>
                                                        <i className="fas fa-lightbulb text-primary me-1"></i>
                                                        Panduan &amp; Kamus Istilah Langkah 3 (Bagian C — Rencana Pengembangan Kompetensi)
                                                    </div>
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-primary btn-sm py-0 px-2"
                                                        style={{ fontSize: '0.72rem' }}
                                                        onClick={() => setShowBagianCGlossary((prev) => !prev)}
                                                    >
                                                        <i className="fas fa-book-open me-1"></i>
                                                        {showBagianCGlossary ? 'Sembunyikan Kamus Istilah' : 'Lihat Kamus Singkatan & Istilah'}
                                                    </button>
                                                </div>
                                                <div className="row g-2 mt-1 mb-1">
                                                    <div className="col-md-4">
                                                        <strong>1. Tentukan Topik Belajar:</strong> Pilih alasan dari Bagian B (<em>Kode Relevansi</em>) atau klik chip <em>Gap SIMANTAP</em>, lalu tulis kompetensi &amp; hasil yang ingin dicapai.
                                                    </div>
                                                    <div className="col-md-4">
                                                        <strong>2. Pilih Cara Belajar (10–20–70):</strong> Gabungkan kursus/diklat (<em>Formal</em>), bimbingan atasan/rekan (<em>Social</em>), dan praktik kerja langsung (<em>Experiential</em>).
                                                    </div>
                                                    <div className="col-md-4">
                                                        <strong>3. Atur Jadwal &amp; JP:</strong> Tentukan Triwulan dan Target JP hingga total rencana minimal <strong>20 JP/tahun</strong>, lalu klik <em>Tambah ke Rencana IDP</em>.
                                                    </div>
                                                </div>
                                                {isEditable && (
                                                    <div className="mt-2 pt-2 border-top border-primary-subtle">
                                                        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                            <span className="fw-semibold text-primary" style={{ fontSize: '0.75rem' }}>
                                                                <i className="fas fa-magic me-1"></i>Contoh Siap Pakai Rumpun:
                                                            </span>
                                                            <div className="ms-auto d-flex flex-wrap align-items-center justify-content-end gap-1">
                                                                <SearchableSelect
                                                                    allowEmpty={false}
                                                                    style={{ width: 'auto', minWidth: '240px', maxWidth: '280px' }}
                                                                    value={selectedRumpunId}
                                                                    onChange={(val) => setSelectedRumpunId(val)}
                                                                    searchPlaceholder="Cari rumpun / nama jabatan..."
                                                                    options={RUMPUN_JABATAN_EXAMPLES.map((r) => ({ value: r.id, label: r.label }))}
                                                                />
                                                                {[
                                                                    { key: 'formal', label: 'Contoh 1: Formal' },
                                                                    { key: 'social', label: 'Contoh 2: Social' },
                                                                    { key: 'experiential', label: 'Contoh 3: Experiential' },
                                                                ].map((btn) => (
                                                                    <button
                                                                        key={btn.key}
                                                                        type="button"
                                                                        className={`btn btn-sm py-0 px-2 ${showBagianCPreview && previewBagianCKey === btn.key ? 'btn-primary' : 'btn-light border'}`}
                                                                        style={{ fontSize: '0.72rem' }}
                                                                        onClick={() => {
                                                                            setPreviewBagianCKey(btn.key);
                                                                            setShowBagianCPreview(true);
                                                                        }}
                                                                    >
                                                                        {btn.label}
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        </div>
                                                        {showBagianCPreview && (() => {
                                                            const tpl = activeRumpun.bagianC[previewBagianCKey] || activeRumpun.bagianC.formal;
                                                            const qIdx = previewBagianCKey === 'formal' ? 'I' : previewBagianCKey === 'social' ? 'II' : 'III';
                                                            const previewTimeframe = `Triwulan ${qIdx} ${activeCycleYear}`;

                                                            return (
                                                                <div className="mt-2 p-2 rounded border bg-white bg-opacity-75 small">
                                                                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2 pb-1 border-bottom">
                                                                        <div className="fw-bold text-dark" style={{ fontSize: '0.76rem' }}>
                                                                            <span className="badge bg-primary me-1">{activeRumpun.code}</span>
                                                                            Pratinjau Contoh {previewBagianCKey === 'formal' ? '1: Formal' : previewBagianCKey === 'social' ? '2: Social' : '3: Experiential'} — {activeRumpun.label}
                                                                        </div>
                                                                        <div className="d-flex gap-1">
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-success btn-sm py-0 px-2"
                                                                                style={{ fontSize: '0.72rem' }}
                                                                                onClick={() => {
                                                                                    setEditingItemId(null);
                                                                                    setCustomTimeframeMode(false);
                                                                                    setItemForm((prev) => ({
                                                                                        ...prev,
                                                                                        ...tpl,
                                                                                        linked_course: '',
                                                                                        linked_forum_topic: '',
                                                                                        planned_timeframe: previewTimeframe,
                                                                                    }));
                                                                                    Toast().fire({ icon: 'success', title: `Contoh (${activeRumpun.code}) dimuat ke form. Silakan sesuaikan lalu klik Tambah ke Rencana IDP.` });
                                                                                }}
                                                                            >
                                                                                <i className="fas fa-copy me-1"></i>Terapkan Contoh ke Form
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                                                style={{ fontSize: '0.72rem' }}
                                                                                onClick={() => setShowBagianCPreview(false)}
                                                                            >
                                                                                Tutup Pratinjau
                                                                            </button>
                                                                        </div>
                                                                    </div>
                                                                    <div className="row g-2" style={{ fontSize: '0.73rem' }}>
                                                                        <div className="col-md-6">
                                                                            <div><strong>Kode Relevansi &amp; Klasifikasi:</strong> {tpl.relevance_code} • {tpl.competency_category}</div>
                                                                            <div className="mt-1"><strong>Kompetensi:</strong> {tpl.competency_description}</div>
                                                                            <div className="mt-1"><strong>Tujuan Pembelajaran:</strong> {tpl.learning_goal}</div>
                                                                        </div>
                                                                        <div className="col-md-6">
                                                                            <div><strong>Output Pembelajaran:</strong> {tpl.learning_output}</div>
                                                                            <div className="mt-1"><strong>Metode &amp; Jalur:</strong> {tpl.method} ({tpl.pathway}) • <strong>Sumber:</strong> {tpl.learning_source}</div>
                                                                            <div className="mt-1"><strong>Jadwal, Target JP &amp; Level:</strong> {previewTimeframe} • {tpl.target_jp} JP • {tpl.proposed_level}</div>
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            );
                                                        })()}
                                                    </div>
                                                )}
                                                {showBagianCGlossary && (
                                                    <div className="row g-1 mt-2 pt-2 border-top border-primary-subtle" style={{ fontSize: '0.74rem' }}>
                                                        {[
                                                            { term: 'Kode Relevansi', full: 'Rujukan Bagian B (1.1–5.3)', desc: 'Alasan dasar mengapa pelatihan ini dipilih (sesuai hasil diagnosis Anda di Langkah 2).' },
                                                            { term: 'Output Pembelajaran', full: 'Keluaran / Hasil Belajar', desc: 'Hasil nyata setelah belajar, misalnya Sertifikat, Draf SOP, Laporan Kajian, atau Prototipe.' },
                                                            { term: 'Formal Learning', full: 'Pembelajaran Formal / Terstruktur', desc: 'Kursus LMS, pelatihan, Bimtek (Bimbingan Teknis), workshop, seminar, atau pendidikan berjenjang (~10%).' },
                                                            { term: 'Social Learning', full: 'Pembelajaran Berbasis Lingkungan Sosial', desc: 'Belajar melalui interaksi: Coaching (pembimbingan), Mentoring (pendampingan senior), atau Komunitas Belajar (~20%).' },
                                                            { term: 'Experiential Learning', full: 'Pembelajaran Berbasis Pengalaman Kerja', desc: 'Belajar lewat praktik langsung (~70%): Magang, Detasering (Secondment / Penempatan atau Penugasan Sementara), Squad Team (Pokja / Tim Ad Hoc / Akselerasi / Lintas Unit atau Fungsi), atau Patok Banding (Benchmarking / Studi Banding).' },
                                                            { term: 'JP', full: 'Jam Pelajaran', desc: 'Satuan durasi pengembangan kompetensi ASN (target minimal umumnya 20 JP per tahun).' },
                                                            { term: 'LMS', full: 'Learning Management System (Sistem Pengelolaan Pembelajaran)', desc: 'Platform belajar daring resmi Setjen DPD RI tempat kursus dan pencatatan JP otomatis.' },
                                                            { term: 'RPL', full: 'Rekognisi Pembelajaran Lampau', desc: 'Pengakuan resmi atas pelatihan/sertifikat dari luar LMS agar tetap dihitung sebagai realisasi JP.' },
                                                            { term: 'Problem Solving', full: 'Pemecahan Masalah', desc: 'Kelompok belajar yang berfokus membahas dan menyelesaikan kendala pekerjaan nyata di unit.' },
                                                        ].map((item) => (
                                                            <div key={item.term} className="col-md-6 col-xl-4">
                                                                <div className="bg-white bg-opacity-75 rounded px-2 py-1 border border-primary-subtle h-100">
                                                                    <span className="fw-bold text-primary">{item.term}</span>{' '}
                                                                    <span className="text-dark fw-semibold">({item.full}):</span>{' '}
                                                                    <span className="text-muted">{item.desc}</span>
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                            {/* Target 20 JP & Komposisi 10-20-70 Bar */}
                                            <div className="p-3 rounded border bg-white shadow-sm">
                                                <div className="row g-3 align-items-center small">
                                                    <div className="col-lg-6">
                                                        <div className="d-flex justify-content-between align-items-center mb-1">
                                                            <span className="fw-semibold text-dark">
                                                                <i className="fas fa-bullseye text-primary me-1"></i>
                                                                Target Rencana ({activeCycleYear}): <strong>{totalTargetJp} / 20 JP</strong>
                                                            </span>
                                                            <span className={`badge ${totalTargetJp >= 20 ? 'bg-success-subtle text-success border border-success-subtle' : 'bg-warning text-dark'}`}>
                                                                {totalTargetJp >= 20 ? 'Rencana ≥ 20 JP' : `Kurang ${20 - totalTargetJp} JP`}
                                                            </span>
                                                        </div>
                                                        <div className="progress mb-2" style={{ height: '7px' }}>
                                                            <div
                                                                className={`progress-bar ${totalTargetJp >= 20 ? 'bg-success' : 'bg-primary'}`}
                                                                role="progressbar"
                                                                style={{ width: `${jpProgressPct}%` }}
                                                            ></div>
                                                        </div>
                                                        <div className="d-flex flex-wrap justify-content-between align-items-center gap-1 mb-1">
                                                            <span className="fw-semibold text-dark">
                                                                <i className="fas fa-award text-success me-1"></i>
                                                                Realisasi Sah (LMS + RPL): <strong>{totalRealizedPlanJp} / 20 JP</strong>
                                                            </span>
                                                            <div className="d-flex flex-wrap gap-1">
                                                                {pendingEvidenceCount > 0 && (
                                                                    <span className="badge bg-info text-dark" title="Bukti sudah diunggah dan menunggu pengesahan KK/CLO sebelum masuk hitungan JP Sah">
                                                                        {pendingEvidenceCount} Menunggu Verifikasi Bukti
                                                                    </span>
                                                                )}
                                                                <span className={`badge ${totalRealizedPlanJp >= 20 ? 'bg-success' : 'bg-secondary-subtle text-dark'}`}>
                                                                    {totalRealizedPlanJp >= 20 ? 'Capaian ≥ 20 JP' : `${realizedJpPct}% Tercapai`}
                                                                </span>
                                                            </div>
                                                        </div>
                                                        <div className="progress" style={{ height: '7px' }}>
                                                            <div
                                                                className={`progress-bar ${totalRealizedPlanJp >= 20 ? 'bg-success' : 'bg-info'}`}
                                                                role="progressbar"
                                                                style={{ width: `${realizedJpPct}%` }}
                                                            ></div>
                                                        </div>
                                                    </div>
                                                    <div className="col-lg-6">
                                                        <div className="d-flex flex-wrap justify-content-between align-items-center gap-1 mb-1">
                                                            <span className="fw-semibold text-dark">Komposisi Model Belajar 10–20–70:</span>
                                                            {planItems.length > 0 && (
                                                                <span className={`badge ${(formalCount > 0 && (socialCount > 0 || experientialCount > 0)) ? 'bg-success-subtle text-success' : 'bg-warning-subtle text-dark'}`}>
                                                                    {(formalCount > 0 && (socialCount > 0 || experientialCount > 0))
                                                                        ? 'Komposisi Beragam'
                                                                        : 'Saran: Padukan Formal, Social & Experiential'}
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="d-flex flex-wrap gap-1">
                                                            <span className="badge bg-primary-subtle text-primary border border-primary-subtle">
                                                                Formal (10%): {formalCount} butir
                                                            </span>
                                                            <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle">
                                                                Social (20%): {socialCount} butir
                                                            </span>
                                                            <span className="badge bg-success-subtle text-success border border-success-subtle">
                                                                Experiential (70%): {experientialCount} butir
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>

                                            {/* Rekomendasi Program HCDP Instansi (Form 4-6) */}
                                            {isEditable && hcdpPrograms.length > 0 && (
                                                <div className="p-3 rounded border bg-white shadow-sm">
                                                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                                                        <div className="small fw-semibold text-dark">
                                                            <i className="fas fa-sitemap text-primary me-1"></i>
                                                            Rekomendasi dari 38 Program HCDP Instansi (Form 4–6) — Klik untuk Mengisi Form
                                                        </div>
                                                        <SearchableSelect
                                                            style={{ width: 'auto', minWidth: '280px', maxWidth: '420px' }}
                                                            value=""
                                                            placeholder={`+ Pilih cepat dari ${hcdpPrograms.length} Program HCDP...`}
                                                            searchPlaceholder="Cari nama program, metode, atau jalur..."
                                                            options={hcdpPrograms.map((p) => ({
                                                                value: String(p.id),
                                                                label: `${p.competency_name} (${p.method} • ${p.pathway_display})${p.linked_course_title ? ' [LMS]' : p.linked_forum_title ? ' [Forum]' : ''}`,
                                                            }))}
                                                            onChange={(val) => {
                                                                const prog = hcdpPrograms.find((p) => String(p.id) === String(val));
                                                                if (!prog) return;
                                                                setItemForm((prev) => ({
                                                                    ...prev,
                                                                    hcdp_program: String(prog.id),
                                                                    competency_description: prog.competency_name || prev.competency_description,
                                                                    learning_goal: prog.learning_objective || prev.learning_goal,
                                                                    method: prog.method || prev.method,
                                                                    pathway: prog.pathway || prev.pathway,
                                                                    learning_source: prog.content_provider || prog.linked_course_title || prev.learning_source,
                                                                    linked_course: prog.linked_course ? String(prog.linked_course) : '',
                                                                    linked_forum_topic: prog.linked_forum_topic ? String(prog.linked_forum_topic) : '',
                                                                    proposed_level: prog.implementation_level || prev.proposed_level,
                                                                    target_jp: prog.linked_course_jp ? Number(prog.linked_course_jp) : (prog.method === 'FORMAL' ? 8 : prog.method === 'SOCIAL' ? 6 : 10),
                                                                }));
                                                                Toast().fire({ icon: 'info', title: `Program "${prog.competency_name}" dimuat ke form usulan.` });
                                                            }}
                                                        />
                                                    </div>
                                                    {skjSmartRecommendations.length > 0 && (
                                                        <div className="mt-2 pt-2 border-top">
                                                            <div className="d-flex flex-wrap justify-content-between align-items-center gap-1 mb-2">
                                                                <span className="small fw-semibold text-primary">
                                                                    <i className="fas fa-magic me-1"></i>
                                                                    Rekomendasi Kursus &amp; Program HCDP Sesuai SKJ{jobSkj?.rumpun_kode ? ` (${jobSkj.rumpun_kode})` : ''}:
                                                                </span>
                                                                <span className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                                    Klik kartu untuk langsung mengisi form usulan
                                                                </span>
                                                            </div>
                                                            <div className="row g-2">
                                                                {skjSmartRecommendations.map((rec) => (
                                                                    <div key={rec.key} className="col-md-6 col-xl-4">
                                                                        <div className="p-2 rounded border bg-light h-100 d-flex flex-column justify-content-between">
                                                                            <div>
                                                                                <div className="d-flex flex-wrap gap-1 mb-1">
                                                                                    {rec.reasons.map((rsn) => (
                                                                                        <span key={rsn} className="badge bg-primary-subtle text-primary border border-primary-subtle" style={{ fontSize: '0.66rem' }}>
                                                                                            {rsn}
                                                                                        </span>
                                                                                    ))}
                                                                                    <span className="badge bg-secondary-subtle text-dark ms-auto" style={{ fontSize: '0.66rem' }}>
                                                                                        {rec.jp} JP
                                                                                    </span>
                                                                                </div>
                                                                                <div className="fw-semibold text-dark" style={{ fontSize: '0.77rem' }}>
                                                                                    {rec.title}
                                                                                </div>
                                                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>
                                                                                    {rec.subtitle}
                                                                                </div>
                                                                            </div>
                                                                            <div className="mt-2 text-end">
                                                                                <button
                                                                                    type="button"
                                                                                    className="btn btn-outline-primary btn-sm py-0 px-2"
                                                                                    style={{ fontSize: '0.71rem' }}
                                                                                    onClick={() => {
                                                                                        if (rec.kind === 'HCDP' && rec.program) {
                                                                                            const prog = rec.program;
                                                                                            setItemForm((prev) => ({
                                                                                                ...prev,
                                                                                                relevance_code: deficitItems.length > 0 ? '4.1' : '1.2',
                                                                                                hcdp_program: String(prog.id),
                                                                                                competency_description: prog.competency_name || prev.competency_description,
                                                                                                learning_goal: prog.learning_objective || prev.learning_goal,
                                                                                                method: prog.method || prev.method,
                                                                                                pathway: prog.pathway || prev.pathway,
                                                                                                learning_source: prog.content_provider || prog.linked_course_title || prev.learning_source,
                                                                                                linked_course: prog.linked_course ? String(prog.linked_course) : '',
                                                                                                linked_forum_topic: prog.linked_forum_topic ? String(prog.linked_forum_topic) : '',
                                                                                                proposed_level: prog.implementation_level || prev.proposed_level,
                                                                                                target_jp: rec.jp,
                                                                                            }));
                                                                                        } else if (rec.course) {
                                                                                            const crs = rec.course;
                                                                                            setItemForm((prev) => ({
                                                                                                ...prev,
                                                                                                relevance_code: '4.1',
                                                                                                competency_description: crs.title,
                                                                                                learning_goal: `Menyelesaikan kursus LMS "${crs.title}" untuk penguatan kompetensi SKJ`,
                                                                                                learning_output: 'Sertifikat Digital LMS Setjen DPD RI',
                                                                                                method: 'FORMAL',
                                                                                                pathway: 'E_LEARNING',
                                                                                                learning_source: 'LMSetjen DPD RI',
                                                                                                linked_course: String(crs.id),
                                                                                                target_jp: rec.jp,
                                                                                            }));
                                                                                        }
                                                                                        Toast().fire({ icon: 'success', title: `Rekomendasi "${rec.title}" diterapkan ke form Bagian C.` });
                                                                                    }}
                                                                                >
                                                                                    + Terapkan ke Form
                                                                                </button>
                                                                            </div>
                                                                        </div>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}
                                                    {isEditable && (
                                                        <div className="mt-2 pt-2 border-top">
                                                            <div className="d-flex flex-wrap justify-content-between align-items-center gap-1 mb-1">
                                                                <span className="small fw-semibold text-success">
                                                                    <i className="fas fa-award me-1"></i>
                                                                    Katalog MOOC Nasional (Pengakuan RPL Eksternal — SE LAN 9/2025):
                                                                </span>
                                                                <span className="text-muted" style={{ fontSize: '0.7rem' }}>
                                                                    Pilih untuk mengisi jalur RPL otomatis, lalu unggah sertifikat MOOC Anda
                                                                </span>
                                                            </div>
                                                            <div className="d-flex flex-wrap gap-1">
                                                                {[
                                                                    { code: 'GEN-DIG-01', title: 'Literasi Digital (MOOC Komdigi / Digitalent)', source: 'Kementerian Komdigi (Digitalent / MOOC ASN)', target: '50% ASN' },
                                                                    { code: 'GEN-INO-01', title: 'Adaptasi & Inovasi (MOOC LAN RI / Pintar)', source: 'LAN RI (ASN Corpu / Pintar Bersama)', target: '6% ASN' },
                                                                    { code: 'GEN-ENV-01', title: 'Praktik Ramah Lingkungan (MOOC KLHK / LAN)', source: 'Kementerian LH / LAN RI (RPL Eksternal)', target: '6% ASN' },
                                                                    { code: 'GEN-LAY-01', title: 'Layanan Unggul / Prima (MOOC KemenPANRB)', source: 'KemenPANRB / LAN RI (MOOC Pelayanan Prima)', target: '50% ASN' },
                                                                    { code: 'GEN-AKR-01', title: 'Anti Korupsi & Integritas (ACLC KPK)', source: 'KPK RI — ACLC (Anti-Corruption Learning Center)', target: '50% ASN' },
                                                                ].map((mooc) => (
                                                                    <button
                                                                        key={mooc.code}
                                                                        type="button"
                                                                        className="btn btn-outline-success btn-sm py-0 px-2"
                                                                        style={{ fontSize: '0.71rem' }}
                                                                        onClick={() => {
                                                                            const compObj = (workspace?.competencies || []).find((c) => c.code === mooc.code);
                                                                            setItemForm((prev) => ({
                                                                                ...prev,
                                                                                relevance_code: '1.2',
                                                                                competency: compObj ? String(compObj.id) : prev.competency,
                                                                                competency_category: 'GENERIC',
                                                                                competency_description: compObj ? compObj.name : mooc.title,
                                                                                learning_goal: `Menyelesaikan ${mooc.title} untuk pemenuhan Kompetensi Generik Nasional SE LAN 9/2025 (${mooc.target})`,
                                                                                learning_output: 'Sertifikat MOOC Nasional (Pengakuan RPL)',
                                                                                method: 'FORMAL',
                                                                                pathway: 'RPL',
                                                                                learning_source: mooc.source,
                                                                                linked_course: '',
                                                                                target_jp: 4,
                                                                            }));
                                                                            Toast().fire({ icon: 'success', title: `Template RPL "${mooc.title}" diterapkan ke form Bagian C.` });
                                                                        }}
                                                                    >
                                                                        + {mooc.title}
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            )}

                                            <div className="row g-4">
                                                {isEditable && (
                                                    <div className="col-lg-5">
                                                        <div className="card border-0 shadow-sm">
                                                            <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center">
                                                                <span>
                                                                    {editingItemId
                                                                        ? '3. Bagian C — Edit Butir Rencana'
                                                                        : '3. Bagian C — Tambah Usulan Rencana'}
                                                                </span>
                                                                {editingItemId && (
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                                        onClick={() => resetItemForm(activeCycleYear)}
                                                                    >
                                                                        Batal Edit
                                                                    </button>
                                                                )}
                                                            </div>
                                                            <div className="card-body">
                                                                {bagianBDiagnosisItems.length > 0 && (
                                                                    <div className="mb-3 p-2 rounded border bg-primary-subtle small">
                                                                        <div className="fw-semibold text-dark mb-1" style={{ fontSize: '0.75rem' }}>
                                                                            <i className="fas fa-exchange-alt text-primary me-1"></i>
                                                                            Konversi dari Diagnosis Bagian B (4.2 &amp; 5.3) — Klik untuk Jadikan Rencana Belajar:
                                                                        </div>
                                                                        <div className="d-flex flex-wrap gap-1">
                                                                            {bagianBDiagnosisItems.map((bItem) => (
                                                                                <button
                                                                                    key={bItem.key}
                                                                                    type="button"
                                                                                    className="btn btn-light btn-sm border py-0 px-2"
                                                                                    style={{ fontSize: '0.7rem' }}
                                                                                    title={bItem.fullText}
                                                                                    onClick={() => {
                                                                                        setItemForm((prev) => ({
                                                                                            ...prev,
                                                                                            relevance_code: bItem.relevanceCode,
                                                                                            competency: bItem.competencyId || prev.competency,
                                                                                            competency_category: bItem.category,
                                                                                            competency_description: bItem.fullText,
                                                                                            learning_goal: prev.learning_goal || `Meningkatkan kompetensi ${bItem.fullText} sesuai hasil diagnosis Bagian B (${bItem.relevanceCode})`,
                                                                                            learning_output: prev.learning_output || 'Sertifikat Pelatihan / Implementasi Kinerja di Unit Kerja',
                                                                                        }));
                                                                                        Toast().fire({ icon: 'success', title: `Diagnosis (${bItem.badgeLabel}) diterapkan ke form Bagian C` });
                                                                                    }}
                                                                                >
                                                                                    + [{bItem.badgeLabel}] {bItem.label}
                                                                                </button>
                                                                            ))}
                                                                        </div>
                                                                    </div>
                                                                )}

                                                                {deficitItems.length > 0 && (
                                                                    <div className="mb-3 p-2 rounded border bg-warning-subtle small">
                                                                        <div className="fw-semibold text-dark mb-1" style={{ fontSize: '0.75rem' }}>
                                                                            <i className="fas fa-bolt text-warning me-1"></i>
                                                                            Isi Cepat dari Gap SIMANTAP Anda:
                                                                        </div>
                                                                        <div className="d-flex flex-wrap gap-1">
                                                                            {deficitItems.slice(0, 5).map((d, idx) => (
                                                                                <button
                                                                                    key={`${d.nama}-${idx}`}
                                                                                    type="button"
                                                                                    className="btn btn-light btn-sm border py-0 px-2"
                                                                                    style={{ fontSize: '0.7rem' }}
                                                                                    onClick={() => setItemForm((prev) => ({
                                                                                        ...prev,
                                                                                        relevance_code: '4.1',
                                                                                        competency_category: 'MANAJERIAL',
                                                                                        competency_description: d.nama,
                                                                                        learning_goal: prev.learning_goal || `Meningkatkan kompetensi ${d.nama} agar memenuhi standar minimal jabatan`,
                                                                                        learning_output: prev.learning_output || 'Sertifikat Pelatihan / Implementasi Perbaikan Kinerja',
                                                                                    }))}
                                                                                >
                                                                                    + {d.nama}
                                                                                </button>
                                                                            ))}
                                                                        </div>
                                                                    </div>
                                                                )}

                                                                {skjTeknisList.length > 0 && (
                                                                    <div className="mb-3 p-2 rounded border bg-info-subtle small">
                                                                        <div className="fw-semibold text-dark mb-1" style={{ fontSize: '0.75rem' }}>
                                                                            <i className="fas fa-book text-info me-1"></i>
                                                                            Isi Cepat dari SKJ Teknis Jabatan ({jobSkj?.job_title}):
                                                                        </div>
                                                                        <div className="d-flex flex-wrap gap-1">
                                                                            {skjTeknisList.slice(0, 4).map((tc, idx) => (
                                                                                <button
                                                                                    key={`${tc.code}-${idx}`}
                                                                                    type="button"
                                                                                    className="btn btn-light btn-sm border py-0 px-2"
                                                                                    style={{ fontSize: '0.7rem' }}
                                                                                    onClick={() => setItemForm((prev) => ({
                                                                                        ...prev,
                                                                                        relevance_code: '4.2',
                                                                                        competency_category: 'TEKNIS',
                                                                                        competency_description: `[${tc.code}] ${tc.name}`,
                                                                                        learning_goal: prev.learning_goal || `Mencapai standar kompetensi teknis ${tc.name} pada Level ${tc.level} sesuai Persesjen 5/2023`,
                                                                                        learning_output: prev.learning_output || 'Sertifikat Pelatihan Teknis / Implementasi di Unit Kerja',
                                                                                    }))}
                                                                                >
                                                                                    + {tc.code} Lv.{tc.level}
                                                                                </button>
                                                                            ))}
                                                                        </div>
                                                                    </div>
                                                                )}

                                                                <form onSubmit={handleAddPlanItem} className="small d-flex flex-column gap-3">
                                                                    {/* BLOK 1 */}
                                                                    <div className="p-2 rounded border bg-light">
                                                                        <div className="fw-bold text-primary mb-1" style={{ fontSize: '0.78rem' }}>
                                                                            1. Apa yang Dikembangkan &amp; Alasannya
                                                                        </div>
                                                                        <div className="text-muted mb-2" style={{ fontSize: '0.72rem' }}>
                                                                            <strong>Apa yang diisi?</strong> Hubungkan rencana belajar ini dengan alasan dari Bagian B, lalu tulis keterampilan apa yang ingin dikuasai dan bukti hasilnya.
                                                                        </div>
                                                                        <div className="row g-2 mb-2">
                                                                            <div className="col-6">
                                                                                <label className="form-label fw-semibold mb-1">Kode Relevansi</label>
                                                                                <SearchableSelect
                                                                                    allowEmpty={false}
                                                                                    value={itemForm.relevance_code}
                                                                                    searchPlaceholder="Cari kode relevansi..."
                                                                                    options={RELEVANCE_OPTIONS}
                                                                                    onChange={(val) => setItemForm({ ...itemForm, relevance_code: val })}
                                                                                />
                                                                            </div>
                                                                            <div className="col-6">
                                                                                <label className="form-label fw-semibold mb-1">Klasifikasi</label>
                                                                                <SearchableSelect
                                                                                    allowEmpty={false}
                                                                                    value={itemForm.competency_category}
                                                                                    searchPlaceholder="Cari klasifikasi..."
                                                                                    options={[
                                                                                        { value: 'TEKNIS', label: 'Teknis' },
                                                                                        { value: 'MANAJERIAL', label: 'Manajerial' },
                                                                                        { value: 'SOSIO_KULTURAL', label: 'Sosio-Kultural' },
                                                                                    ]}
                                                                                    onChange={(val) => setItemForm({ ...itemForm, competency_category: val })}
                                                                                />
                                                                            </div>
                                                                        </div>
                                                                        <div className="px-2 py-1 rounded bg-white border mb-2 text-muted" style={{ fontSize: '0.72rem', whiteSpace: 'pre-line', wordBreak: 'break-word' }}>
                                                                            <strong>Rujukan Bagian B ({itemForm.relevance_code}):</strong>{' '}
                                                                            {getRelevancePreview(itemForm.relevance_code)}
                                                                        </div>
                                                                        {(() => {
                                                                            const clsInfo = CLASSIFICATION_GUIDANCE[itemForm.competency_category] || CLASSIFICATION_GUIDANCE.TEKNIS;
                                                                            const recCls = getRecommendedClassification(itemForm.relevance_code);
                                                                            const isAligned = itemForm.competency_category === recCls.value || (itemForm.relevance_code === '4.1' && itemForm.competency_category === 'SOSIO_KULTURAL');
                                                                            return (
                                                                                <div className="px-2 py-1 rounded bg-info-subtle border border-info-subtle mb-2 text-dark" style={{ fontSize: '0.71rem' }}>
                                                                                    <div>
                                                                                        <strong>Klasifikasi {clsInfo.title}:</strong> {clsInfo.desc}
                                                                                    </div>
                                                                                    <div className="d-flex flex-wrap align-items-center justify-content-between gap-1 mt-1">
                                                                                        <span>
                                                                                            <i className="fas fa-lightbulb text-warning me-1"></i>
                                                                                            <strong>Saran untuk Kode {itemForm.relevance_code}:</strong> {recCls.label} ({recCls.reason})
                                                                                        </span>
                                                                                        {!isAligned && (
                                                                                            <button
                                                                                                type="button"
                                                                                                className="btn btn-outline-primary btn-sm py-0 px-1"
                                                                                                style={{ fontSize: '0.66rem' }}
                                                                                                onClick={() => setItemForm((prev) => ({ ...prev, competency_category: recCls.value }))}
                                                                                            >
                                                                                                Pakai {CLASSIFICATION_GUIDANCE[recCls.value]?.title}
                                                                                            </button>
                                                                                        )}
                                                                                    </div>
                                                                                </div>
                                                                            );
                                                                        })()}
                                                                        <div className="mb-2">
                                                                            <label className="form-label fw-semibold mb-1">Kamus Kompetensi SKJ (Opsional)</label>
                                                                            <SearchableSelect
                                                                                value={itemForm.competency}
                                                                                placeholder="-- Pilih dari Kamus atau Ketik Manual --"
                                                                                searchPlaceholder="Cari kode / nama kompetensi SKJ..."
                                                                                options={sortedCompetenciesList.map((c) => ({
                                                                                    value: String(c.id),
                                                                                    label: `[${c.code}] ${c.name} • ${CLASSIFICATION_GUIDANCE[c.category]?.title || c.category} (Lv.${c.min_level}-${c.max_level})${c.is_critical_col ? ' [COL]' : ''}${isCompetencyForUserRumpun(c) ? ' • [Sesuai Rumpun Anda]' : ''}${SE_LAN_PRIORITY_MAP[c.code] ? ` ★ Prioritas SE LAN 9/2025 (${SE_LAN_PRIORITY_MAP[c.code]})` : ''}`,
                                                                                }))}
                                                                                onChange={(val) => {
                                                                                    const c = (workspace?.competencies || []).find((x) => String(x.id) === String(val));
                                                                                    setItemForm({
                                                                                        ...itemForm,
                                                                                        competency: val,
                                                                                        competency_description: c ? c.name : itemForm.competency_description,
                                                                                        competency_category: c ? c.category : itemForm.competency_category,
                                                                                    });
                                                                                }}
                                                                            />
                                                                        </div>
                                                                        {hcdpPrograms.length > 0 && (
                                                                            <div className="mb-2">
                                                                                <label className="form-label fw-semibold mb-1">Rujukan Program HCDP 2025–2029 (Opsional)</label>
                                                                                <SearchableSelect
                                                                                    value={itemForm.hcdp_program}
                                                                                    placeholder="-- Pilih Program HCDP Instansi --"
                                                                                    searchPlaceholder="Cari program HCDP..."
                                                                                    options={hcdpPrograms.map((p) => ({
                                                                                        value: String(p.id),
                                                                                        label: `${p.competency_name} (${p.method})`,
                                                                                    }))}
                                                                                    onChange={(val) => {
                                                                                        const prog = hcdpPrograms.find((x) => String(x.id) === String(val));
                                                                                        setItemForm({
                                                                                            ...itemForm,
                                                                                            hcdp_program: val,
                                                                                            competency_description: prog && !itemForm.competency_description ? prog.competency_name : itemForm.competency_description,
                                                                                            method: prog?.method || itemForm.method,
                                                                                            pathway: prog?.pathway || itemForm.pathway,
                                                                                            target_jp: prog?.estimated_jp || itemForm.target_jp,
                                                                                        });
                                                                                    }}
                                                                                />
                                                                            </div>
                                                                        )}
                                                                        <div className="mb-2">
                                                                            <label className="form-label fw-semibold mb-1">Kompetensi yang Dikembangkan</label>
                                                                            <input
                                                                                type="text"
                                                                                className="form-control form-control-sm bg-white"
                                                                                placeholder="Contoh: Analisis Kebijakan Publik / Legislative Drafting / Data Analytics"
                                                                                value={itemForm.competency_description}
                                                                                onChange={(e) => setItemForm({ ...itemForm, competency_description: e.target.value })}
                                                                                required
                                                                            />
                                                                            <div className="text-muted mt-1" style={{ fontSize: '0.69rem' }}>
                                                                                Tulis singkat nama keahlian/pelatihan yang ingin Anda kuasai (atau terisi otomatis dari Kamus/SIMANTAP di atas).
                                                                            </div>
                                                                        </div>
                                                                        <div className="mb-2">
                                                                            <label className="form-label fw-semibold mb-1">Tujuan Pembelajaran</label>
                                                                            <div className="d-flex flex-wrap gap-1 mb-1">
                                                                                {[
                                                                                    'Meningkatkan kemampuan analisis & perumusan kebijakan unit',
                                                                                    'Memenuhi standar kompetensi jabatan (SKJ)',
                                                                                    'Mendukung pencapaian target SKP tahun berjalan',
                                                                                ].map((txt) => (
                                                                                    <button
                                                                                        key={txt}
                                                                                        type="button"
                                                                                        className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                                                        style={{ fontSize: '0.68rem' }}
                                                                                        onClick={() => setItemForm((prev) => ({ ...prev, learning_goal: txt }))}
                                                                                    >
                                                                                        + {txt}
                                                                                    </button>
                                                                                ))}
                                                                            </div>
                                                                            <AutoResizeTextarea
                                                                                minRows={2}
                                                                                className="form-control form-control-sm bg-white"
                                                                                placeholder="Jelaskan kemampuan baru yang ingin dikuasai setelah mengikuti pembelajaran"
                                                                                value={itemForm.learning_goal}
                                                                                onChange={(e) => setItemForm({ ...itemForm, learning_goal: e.target.value })}
                                                                                required
                                                                            />
                                                                        </div>
                                                                        <div>
                                                                            <label className="form-label fw-semibold mb-1">Output Pembelajaran</label>
                                                                            <div className="d-flex flex-wrap gap-1 mb-1">
                                                                                {['Sertifikat Pelatihan', 'Laporan Kajian / Telaahan', 'Draf SOP / Kebijakan', 'Implementasi di Unit Kerja'].map((out) => (
                                                                                    <button
                                                                                        key={out}
                                                                                        type="button"
                                                                                        className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                                                        style={{ fontSize: '0.68rem' }}
                                                                                        onClick={() => setItemForm((prev) => ({ ...prev, learning_output: out }))}
                                                                                    >
                                                                                        + {out}
                                                                                    </button>
                                                                                ))}
                                                                            </div>
                                                                            <input
                                                                                type="text"
                                                                                className="form-control form-control-sm bg-white"
                                                                                placeholder="Contoh: Sertifikat & Laporan Implementasi"
                                                                                value={itemForm.learning_output}
                                                                                onChange={(e) => setItemForm({ ...itemForm, learning_output: e.target.value })}
                                                                                required
                                                                            />
                                                                        </div>
                                                                    </div>

                                                                    {/* BLOK 2 */}
                                                                    <div className="p-2 rounded border bg-light">
                                                                        <div className="fw-bold text-primary mb-1" style={{ fontSize: '0.78rem' }}>
                                                                            2. Cara &amp; Sumber Belajar (Model 10–20–70)
                                                                        </div>
                                                                        <div className="text-muted mb-2" style={{ fontSize: '0.72rem' }}>
                                                                            <strong>Apa yang diisi?</strong> Pilih bentuk kegiatannya: apakah ikut kursus/diklat (<em>Formal</em>), dibimbing atasan/komunitas (<em>Social</em>), atau praktik kerja langsung (<em>Experiential</em>).
                                                                        </div>
                                                                        <div className="row g-2 mb-2">
                                                                            <div className="col-6">
                                                                                <label className="form-label fw-semibold mb-1">Metode Belajar</label>
                                                                                <SearchableSelect
                                                                                    allowEmpty={false}
                                                                                    value={itemForm.method}
                                                                                    searchPlaceholder="Cari metode belajar..."
                                                                                    options={METHOD_OPTIONS}
                                                                                    onChange={(nextMethod) => {
                                                                                        const allowed = PATHWAYS_BY_METHOD[nextMethod] || [];
                                                                                        const nextPathway = allowed.includes(itemForm.pathway) ? itemForm.pathway : (allowed[0] || 'E_LEARNING');
                                                                                        setItemForm({
                                                                                            ...itemForm,
                                                                                            method: nextMethod,
                                                                                            pathway: nextPathway,
                                                                                            learning_source: nextMethod === 'FORMAL' ? itemForm.learning_source : 'Unit Kerja / Atasan Langsung',
                                                                                        });
                                                                                    }}
                                                                                />
                                                                            </div>
                                                                            <div className="col-6">
                                                                                <label className="form-label fw-semibold mb-1">Jalur Pembelajaran</label>
                                                                                <SearchableSelect
                                                                                    allowEmpty={false}
                                                                                    value={itemForm.pathway}
                                                                                    searchPlaceholder="Cari jalur pembelajaran..."
                                                                                    options={filteredPathwayOptions}
                                                                                    onChange={(val) => setItemForm({ ...itemForm, pathway: val })}
                                                                                />
                                                                            </div>
                                                                        </div>
                                                                        <div className="px-2 py-1 rounded bg-white border mb-2 text-muted" style={{ fontSize: '0.71rem' }}>
                                                                            <div>
                                                                                <strong>Tentang Metode {itemForm.method}:</strong>{' '}
                                                                                {METHOD_GUIDANCE[itemForm.method] || ''}
                                                                            </div>
                                                                            {formalCount > 0 && socialCount === 0 && itemForm.method !== 'SOCIAL' && (
                                                                                <div className="text-primary mt-1">
                                                                                    <i className="fas fa-balance-scale me-1"></i>
                                                                                    <strong>Saran 10–20–70:</strong> Anda belum memiliki butir <em>Social</em> (Coaching/Mentoring/Komunitas). Pertimbangkan menambahkannya.
                                                                                </div>
                                                                            )}
                                                                            {formalCount > 0 && experientialCount === 0 && itemForm.method !== 'EXPERIENTIAL' && (
                                                                                <div className="text-success mt-1">
                                                                                    <i className="fas fa-balance-scale me-1"></i>
                                                                                    <strong>Saran 10–20–70:</strong> Anda belum memiliki butir <em>Experiential</em> (Squad Team/Magang).
                                                                                </div>
                                                                            )}
                                                                        </div>
                                                                        {itemForm.method === 'FORMAL' && (
                                                                            <div className="mb-2">
                                                                                <label className="form-label fw-semibold mb-1">Pilih Kursus LMS DPD RI (Opsional)</label>
                                                                                <SearchableSelect
                                                                                    value={itemForm.linked_course}
                                                                                    placeholder="-- Eksternal / Non-Kursus LMS --"
                                                                                    searchPlaceholder="Cari judul kursus LMS..."
                                                                                    options={(workspace?.courses || []).map((c) => ({
                                                                                        value: String(c.id),
                                                                                        label: `${c.title} (${c.total_jam_pelatihan || 0} JP)`,
                                                                                    }))}
                                                                                    onChange={(val) => {
                                                                                        const crs = (workspace?.courses || []).find((x) => String(x.id) === String(val));
                                                                                        setItemForm({
                                                                                            ...itemForm,
                                                                                            linked_course: val,
                                                                                            learning_source: crs ? `LMSetjen DPD RI: ${crs.title}` : 'Eksternal / Non-LMS',
                                                                                            target_jp: crs?.total_jam_pelatihan || itemForm.target_jp,
                                                                                        });
                                                                                    }}
                                                                                />
                                                                            </div>
                                                                        )}
                                                                        {!itemForm.linked_course && (
                                                                            <div className="mb-2">
                                                                                <label className="form-label fw-semibold mb-1">Sumber / Penyelenggara Belajar</label>
                                                                                <input
                                                                                    type="text"
                                                                                    className="form-control form-control-sm bg-white"
                                                                                    placeholder="Contoh: LAN RI / BKN / Kemenkeu / Atasan Langsung"
                                                                                    value={itemForm.learning_source}
                                                                                    onChange={(e) => setItemForm({ ...itemForm, learning_source: e.target.value })}
                                                                                />
                                                                            </div>
                                                                        )}
                                                                        {(itemForm.method !== 'FORMAL' || itemForm.pathway.includes('KOMUNITAS')) && (
                                                                            <div>
                                                                                <label className="form-label fw-semibold mb-1">Tautkan Forum Komunitas Belajar LMS (Opsional)</label>
                                                                                <SearchableSelect
                                                                                    value={itemForm.linked_forum_topic}
                                                                                    placeholder="-- Pilih Topik Forum LMS --"
                                                                                    searchPlaceholder="Cari topik forum komunitas..."
                                                                                    options={(workspace?.forum_topics || []).map((ft) => ({
                                                                                        value: String(ft.id),
                                                                                        label: `[${ft.category_name || 'Forum'}] ${ft.title}`,
                                                                                    }))}
                                                                                    onChange={(val) => {
                                                                                        const ft = (workspace?.forum_topics || []).find((x) => String(x.id) === String(val));
                                                                                        setItemForm({
                                                                                            ...itemForm,
                                                                                            linked_forum_topic: val,
                                                                                            learning_source: ft ? `Forum Komunitas: ${ft.title}` : itemForm.learning_source,
                                                                                        });
                                                                                    }}
                                                                                />
                                                                            </div>
                                                                        )}
                                                                    </div>

                                                                    {/* BLOK 3 */}
                                                                    <div className="p-2 rounded border bg-light">
                                                                        <div className="fw-bold text-primary mb-1" style={{ fontSize: '0.78rem' }}>
                                                                            3. Waktu, Target JP &amp; Level Pelaksanaan
                                                                        </div>
                                                                        <div className="text-muted mb-2" style={{ fontSize: '0.72rem' }}>
                                                                            <strong>Apa yang diisi?</strong> Kapan kegiatan ini akan dilakukan, berapa estimasi Jam Pelajaran (JP)-nya, dan di tingkat mana pelaksanaannya (unit sendiri atau lintas unit).
                                                                        </div>
                                                                        <div className="row g-2 mb-2">
                                                                            <div className="col-12 col-sm-7">
                                                                                <label className="form-label fw-semibold mb-1">Jangka Waktu ({activeCycleYear})</label>
                                                                                <SearchableSelect
                                                                                    allowEmpty={false}
                                                                                    value={customTimeframeMode || !timeframeOptions.includes(itemForm.planned_timeframe) ? '__custom__' : itemForm.planned_timeframe}
                                                                                    searchPlaceholder="Cari triwulan / jangka waktu..."
                                                                                    options={[
                                                                                        ...timeframeOptions.map((tf) => ({ value: tf, label: tf })),
                                                                                        { value: '__custom__', label: 'Kustom (Ketik Sendiri)' },
                                                                                    ]}
                                                                                    onChange={(val) => {
                                                                                        if (val === '__custom__') {
                                                                                            setCustomTimeframeMode(true);
                                                                                            setItemForm({ ...itemForm, planned_timeframe: '' });
                                                                                        } else {
                                                                                            setCustomTimeframeMode(false);
                                                                                            setItemForm({ ...itemForm, planned_timeframe: val });
                                                                                        }
                                                                                    }}
                                                                                />
                                                                                {(customTimeframeMode || !timeframeOptions.includes(itemForm.planned_timeframe)) && (
                                                                                    <input
                                                                                        type="text"
                                                                                        className="form-control form-control-sm mt-1 bg-white"
                                                                                        placeholder={`Contoh: Semester I ${activeCycleYear} / Mei–Juni ${activeCycleYear}`}
                                                                                        value={itemForm.planned_timeframe}
                                                                                        onChange={(e) => setItemForm({ ...itemForm, planned_timeframe: e.target.value })}
                                                                                        autoFocus
                                                                                        required
                                                                                    />
                                                                                )}
                                                                            </div>
                                                                            <div className="col-12 col-sm-5">
                                                                                <label className="form-label fw-semibold mb-1">Target JP</label>
                                                                                <input
                                                                                    type="number"
                                                                                    min="0"
                                                                                    className="form-control form-control-sm bg-white"
                                                                                    value={itemForm.target_jp}
                                                                                    onChange={(e) => setItemForm({ ...itemForm, target_jp: e.target.value })}
                                                                                />
                                                                                <div className="d-flex flex-wrap gap-1 mt-1">
                                                                                    {[2, 4, 8, 20].map((jp) => (
                                                                                        <button
                                                                                            key={jp}
                                                                                            type="button"
                                                                                            className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                                                            style={{ fontSize: '0.68rem' }}
                                                                                            onClick={() => setItemForm((prev) => ({ ...prev, target_jp: jp }))}
                                                                                        >
                                                                                            {jp}
                                                                                        </button>
                                                                                    ))}
                                                                                </div>
                                                                                <div className="text-muted mt-1" style={{ fontSize: '0.67rem', lineHeight: 1.25 }}>
                                                                                    Acuan: Formal 2–8 JP • Social 4–6 JP • Experiential 8–10 JP.{' '}
                                                                                    {totalTargetJp < 20 ? `Kurang ${20 - totalTargetJp} JP menuju 20 JP.` : 'Target 20 JP terpenuhi.'}
                                                                                </div>
                                                                            </div>
                                                                        </div>
                                                                        <div>
                                                                            <label className="form-label fw-semibold mb-1">Usulan Level Pelaksanaan</label>
                                                                            <SearchableSelect
                                                                                allowEmpty={false}
                                                                                value={itemForm.proposed_level}
                                                                                searchPlaceholder="Cari level pelaksanaan..."
                                                                                options={LEVEL_OPTIONS}
                                                                                onChange={(val) => setItemForm({ ...itemForm, proposed_level: val })}
                                                                            />
                                                                            <div className="text-muted mt-1" style={{ fontSize: '0.7rem', lineHeight: 1.3 }}>
                                                                                <strong>Keterangan:</strong> {LEVEL_GUIDANCE[itemForm.proposed_level] || LEVEL_GUIDANCE.TEKNIS}{' '}
                                                                                <span className="text-primary fw-semibold">
                                                                                    (Saran untuk {itemForm.method}: {itemForm.method === 'FORMAL' ? 'Teknis' : itemForm.method === 'SOCIAL' ? 'Operasional' : 'Operasional / Strategis'})
                                                                                </span>
                                                                            </div>
                                                                        </div>
                                                                    </div>

                                                                    <button type="submit" className={`btn btn-sm w-100 ${editingItemId ? 'btn-warning text-dark fw-semibold' : 'btn-primary'}`} disabled={saving}>
                                                                        <i className={`fas ${editingItemId ? 'fa-save' : 'fa-plus-circle'} me-1`}></i>
                                                                        {editingItemId ? 'Simpan Perubahan Butir Rencana' : 'Tambah ke Rencana IDP'}
                                                                    </button>
                                                                </form>
                                                            </div>
                                                        </div>
                                                    </div>
                                                )}

                                                <div className={isEditable ? 'col-lg-7' : 'col-12'}>
                                                    <div id="idp-bagian-c-table" className="card border-0 shadow-sm">
                                                        <div className="card-header bg-white fw-semibold d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                            <span>3. Bagian C — Daftar Usulan Rencana Pengembangan Kompetensi</span>
                                                            <div className="w-100 d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                                <div className="d-flex flex-wrap gap-1">
                                                                    <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setActiveStep(2)}>
                                                                        <i className="fas fa-arrow-left me-1"></i>Kembali ke 2. Bagian B
                                                                    </button>
                                                                    {isEditable && previousIdpSummary?.unfinished_items_count > 0 && (
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-outline-info btn-sm text-dark"
                                                                            disabled={saving}
                                                                            onClick={handleCarryOverPrevious}
                                                                        >
                                                                            <i className="fas fa-level-up-alt me-1"></i>
                                                                            Tarik {previousIdpSummary.unfinished_items_count} Butir ({previousIdpSummary.year})
                                                                        </button>
                                                                    )}
                                                                </div>
                                                                <button type="button" className="btn btn-outline-primary btn-sm" onClick={() => handleStepTransition(4)}>
                                                                    Lanjut ke 4. Dialog &amp; Ajukan <i className="fas fa-arrow-right ms-1"></i>
                                                                </button>
                                                            </div>
                                                        </div>
                                                        <div className="table-responsive">
                                                            <table className="table table-hover align-middle mb-0 small">
                                                                <thead className="table-light">
                                                                    <tr>
                                                                        <th>Relevansi</th>
                                                                        <th>Kompetensi &amp; Tujuan</th>
                                                                        <th>Metode &amp; Sumber</th>
                                                                        <th>Waktu &amp; JP</th>
                                                                        <th>Bukti / RPL</th>
                                                                        {isEditable && <th className="text-center">Aksi</th>}
                                                                    </tr>
                                                                </thead>
                                                                <tbody>
                                                                    {(idp.plan_items || []).length === 0 ? (
                                                                        <tr>
                                                                            <td colSpan={isEditable ? 6 : 5} className="text-center py-4 text-muted">
                                                                                Belum ada butir rencana. Gunakan form di sebelah kiri (atau pilih chip Defisit SIMANTAP) untuk menambahkan usulan belajar tahun {activeCycleYear}.
                                                                            </td>
                                                                        </tr>
                                                                    ) : idp.plan_items.map((it) => (
                                                                        <tr key={it.id} className={editingItemId === it.id ? 'table-warning' : ''}>
                                                                            <td><span className="badge bg-light text-dark border">{it.relevance_code}</span></td>
                                                                            <td>
                                                                                <div className="fw-semibold">{it.competency_description}</div>
                                                                                <div className="text-muted" style={{ fontSize: '0.75rem' }}>Tujuan: {it.learning_goal}</div>
                                                                                {it.learning_output && (
                                                                                    <div className="text-muted" style={{ fontSize: '0.72rem' }}>Output: {it.learning_output}</div>
                                                                                )}
                                                                            </td>
                                                                            <td>
                                                                                <span className="badge bg-primary-subtle text-primary">{it.method}</span>
                                                                                <div style={{ fontSize: '0.75rem' }}>{it.pathway_display}</div>
                                                                                <div className="text-muted" style={{ fontSize: '0.72rem' }}>{it.linked_course_title || it.learning_source}</div>
                                                                                {it.linked_forum_topic_title && (
                                                                                    <a href={`/student/forum/`} className="text-decoration-none" style={{ fontSize: '0.72rem' }}>
                                                                                        <i className="fas fa-comments me-1"></i>Komunitas: {it.linked_forum_topic_title}
                                                                                    </a>
                                                                                )}
                                                                            </td>
                                                                            <td>
                                                                                <div>{it.planned_timeframe}</div>
                                                                                <span className="badge bg-success-subtle text-success">{it.target_jp} JP</span>
                                                                                {it.realized_jp > 0 && (
                                                                                    <div className="text-success fw-semibold" style={{ fontSize: '0.72rem' }}>
                                                                                        Realisasi: {it.realized_jp} JP
                                                                                    </div>
                                                                                )}
                                                                            </td>
                                                                            <td>
                                                                                {it.evidence_verified ? (
                                                                                    <div className="d-flex flex-column gap-1 align-items-start">
                                                                                        <span className="badge bg-success">Sah ({it.realized_jp} JP)</span>
                                                                                        {(it.evidence_file || it.evidence_url) && (
                                                                                            <button
                                                                                                type="button"
                                                                                                className="btn btn-outline-info btn-sm mb-0 d-inline-flex align-items-center justify-content-center gap-1"
                                                                                                style={{ fontSize: '0.7rem', padding: '2px 7px', lineHeight: 1.2 }}
                                                                                                onClick={() => setPreviewEvidenceItem(it)}
                                                                                            >
                                                                                                <i className="fas fa-eye"></i>
                                                                                                <span>Lihat Bukti</span>
                                                                                            </button>
                                                                                        )}
                                                                                    </div>
                                                                                ) : it.is_completed ? (
                                                                                    <span className="badge bg-success-subtle text-success">Selesai LMS</span>
                                                                                ) : idp.status === 'APPROVED_CLO' ? (
                                                                                    <span
                                                                                        className="badge bg-info-subtle text-info-emphasis border border-info-subtle text-wrap text-start"
                                                                                        title="Tuangkan Bagian D ke e-Kinerja BKN & klik 'Tandai Aktif di SKP' pada Langkah 5 terlebih dahulu untuk mengunggah bukti / RPL"
                                                                                        style={{ maxWidth: 155, fontSize: '0.68rem' }}
                                                                                    >
                                                                                        <i className="fas fa-lock me-1"></i>Aktifkan SKP di Langkah 5
                                                                                    </span>
                                                                                ) : idp.status !== 'ACTIVE_SKP' ? (
                                                                                    <span
                                                                                        className="badge bg-light text-muted border"
                                                                                        title="Unggah bukti / RPL hanya terbuka setelah IDP disahkan CLO dan berstatus Aktif di SKP"
                                                                                    >
                                                                                        <i className="fas fa-lock me-1"></i>Menunggu Pengesahan CLO
                                                                                    </span>
                                                                                ) : (
                                                                                    <div className="d-flex flex-column gap-1">
                                                                                        {(it.evidence_file || it.evidence_url) ? (
                                                                                            <>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    className="btn btn-outline-info btn-sm mb-0 d-inline-flex align-items-center justify-content-center gap-1"
                                                                                                    style={{ fontSize: '0.72rem', padding: '3px 8px', lineHeight: 1.2 }}
                                                                                                    onClick={() => setPreviewEvidenceItem(it)}
                                                                                                >
                                                                                                    <i className="fas fa-eye"></i>
                                                                                                    <span>Lihat Bukti</span>
                                                                                                </button>
                                                                                                <span className="badge bg-warning-subtle text-dark border border-warning-subtle" style={{ fontSize: '0.66rem' }}>
                                                                                                    Menunggu Verifikasi KK/CLO
                                                                                                </span>
                                                                                                {!isPeriodArchived && (
                                                                                                <div className="d-flex gap-1">
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        className="btn btn-outline-primary btn-sm flex-grow-1"
                                                                                                        style={{ fontSize: '0.68rem', padding: '2px 6px' }}
                                                                                                        onClick={() => {
                                                                                                            setUploadEvidenceTarget(it);
                                                                                                            setUploadEvidenceFile(null);
                                                                                                            setUploadEvidenceNotes(it.evidence_notes || '');
                                                                                                        }}
                                                                                                    >
                                                                                                        <i className="fas fa-sync-alt me-1"></i>Ganti
                                                                                                    </button>
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        className="btn btn-outline-danger btn-sm"
                                                                                                        style={{ fontSize: '0.68rem', padding: '2px 6px' }}
                                                                                                        title="Hapus file bukti permanen dari server"
                                                                                                        disabled={saving}
                                                                                                        onClick={() => handleDeleteEvidence(it)}
                                                                                                    >
                                                                                                        <i className="fas fa-trash-alt"></i>
                                                                                                    </button>
                                                                                                </div>
                                                                                                )}
                                                                                            </>
                                                                                        ) : (
                                                                                            <>
                                                                                                {(Boolean(it.evidence_verified_by) || (it.evidence_notes || '').startsWith('Ditolak oleh')) && (
                                                                                                    <div className="p-1 px-2 rounded bg-danger-subtle border border-danger-subtle text-danger mb-1" style={{ fontSize: '0.68rem', maxWidth: 185 }}>
                                                                                                        <div className="fw-bold">
                                                                                                            <i className="fas fa-exclamation-circle me-1"></i>Ditolak KK/CLO
                                                                                                        </div>
                                                                                                        {it.evidence_notes && (
                                                                                                            <div className="text-dark mt-1" style={{ lineHeight: 1.25 }}>
                                                                                                                {it.evidence_notes}
                                                                                                            </div>
                                                                                                        )}
                                                                                                    </div>
                                                                                                )}
                                                                                                {isPeriodArchived ? (
                                                                                                    <span className="badge bg-secondary-subtle text-dark">Arsip (Read-Only)</span>
                                                                                                ) : (
                                                                                                <button
                                                                                                    type="button"
                                                                                                    className={`btn btn-sm mb-0 d-inline-flex align-items-center justify-content-center gap-1 ${(Boolean(it.evidence_verified_by) || (it.evidence_notes || '').startsWith('Ditolak oleh')) ? 'btn-danger text-white' : 'btn-outline-primary'}`}
                                                                                                    style={{ fontSize: '0.72rem', padding: '3px 8px', lineHeight: 1.2 }}
                                                                                                    onClick={() => {
                                                                                                        setUploadEvidenceTarget(it);
                                                                                                        setUploadEvidenceFile(null);
                                                                                                        setUploadEvidenceNotes('');
                                                                                                    }}
                                                                                                >
                                                                                                    <i className="fas fa-upload"></i>
                                                                                                    <span>{(Boolean(it.evidence_verified_by) || (it.evidence_notes || '').startsWith('Ditolak oleh')) ? 'Unggah Ulang' : 'Unggah'}</span>
                                                                                                </button>
                                                                                                )}
                                                                                            </>
                                                                                        )}
                                                                                    </div>
                                                                                )}
                                                                            </td>
                                                                            {isEditable && (
                                                                                <td className="text-end text-nowrap">
                                                                                    <button
                                                                                        type="button"
                                                                                        className="btn btn-outline-primary btn-sm me-1"
                                                                                        title="Edit Butir Rencana"
                                                                                        onClick={() => handleEditPlanItem(it)}
                                                                                    >
                                                                                        <i className="fas fa-edit"></i>
                                                                                    </button>
                                                                                    <button
                                                                                        type="button"
                                                                                        className="btn btn-outline-danger btn-sm"
                                                                                        title="Hapus Butir Rencana"
                                                                                        onClick={() => handleDeletePlanItem(it.id)}
                                                                                    >
                                                                                        <i className="fas fa-trash"></i>
                                                                                    </button>
                                                                                </td>
                                                                            )}
                                                                        </tr>
                                                                    ))}
                                                                </tbody>
                                                            </table>
                                                        </div>
                                                        <div className="card-footer bg-white d-flex flex-column gap-2 small">
                                                            <div className="text-muted">
                                                                Total: <strong>{planItems.length}</strong> butir • <strong>{totalTargetJp} JP</strong>
                                                                {planItems.length > 0 && totalTargetJp < 20 && ' (disarankan minimal 20 JP/tahun)'}
                                                            </div>
                                                            <div className="w-100 d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                                <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setActiveStep(2)}>
                                                                    <i className="fas fa-arrow-left me-1"></i>Kembali ke 2. Bagian B
                                                                </button>
                                                                <button type="button" className="btn btn-primary btn-sm" onClick={() => handleStepTransition(4)}>
                                                                    Lanjut ke 4. Dialog &amp; Ajukan <i className="fas fa-arrow-right ms-1"></i>
                                                                </button>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* STEP 4: DIALOG KINERJA & AJUKAN */}
                                    {activeStep === 4 && (
                                        <div className="card border-0 shadow-sm">
                                            <div className="card-header bg-white fw-semibold">4. Dialog Kinerja &amp; Pengajuan ke Atasan Langsung</div>
                                            <div className="card-body">
                                                <div className="alert alert-primary bg-primary-subtle border-primary-subtle py-2 px-3 mb-3 small text-dark">
                                                    <div className="fw-bold mb-1">
                                                        <i className="fas fa-info-circle text-primary me-1"></i>
                                                        Panduan &amp; Istilah Langkah 4 (Dialog Kinerja &amp; Persetujuan)
                                                    </div>
                                                    <div className="row g-1" style={{ fontSize: '0.75rem' }}>
                                                        <div className="col-md-4">
                                                            <strong className="text-primary">Dialog Kinerja</strong> (Diskusi Pegawai–Atasan): Pertemuan dengan Atasan Langsung untuk menyepakati prioritas pelatihan dan ekspektasi kinerja.
                                                        </div>
                                                        <div className="col-md-4">
                                                            <strong className="text-primary">Cascading SKP</strong> (Penyelarasan Sasaran Kinerja Pegawai): Penurunan rencana belajar ke dalam target kinerja tahunan di e-Kinerja BKN.
                                                        </div>
                                                        <div className="col-md-4">
                                                            <strong className="text-primary">CLO</strong> (<em>Chief Learning Officer</em> / Pengelola Pembelajaran Instansi): Pejabat Corpu/PKSDM yang memverifikasi akhir IDP setelah disetujui Atasan.
                                                        </div>
                                                    </div>
                                                </div>
                                                {/* Checklist Kesiapan Pengajuan & Jalur Persetujuan */}
                                                {isEditable && (
                                                    <div className="p-3 rounded border bg-white mb-3 small">
                                                        <div className="fw-semibold text-dark mb-2">
                                                            <i className="fas fa-clipboard-check text-primary me-1"></i>
                                                            Checklist Kesiapan Pengajuan &amp; Jalur Persetujuan Berjenjang
                                                        </div>
                                                        <div className="row g-2 mb-2">
                                                            {[
                                                                { ok: Boolean(snap.atasan_nama), label: `Atasan Langsung (${snap.atasan_nama || 'Belum diatur di Profil'})` },
                                                                { ok: diagnosisPilarsFilled > 0, label: `Diagnosis Bagian B (${diagnosisPilarsFilled}/5 pilar terisi)` },
                                                                { ok: totalTargetJp >= 20, label: `Target Minimal >= 20 JP (${totalTargetJp} JP)` },
                                                                { ok: formalCount > 0 && (socialCount > 0 || experientialCount > 0), label: 'Komposisi Belajar 10–20–70 Beragam' },
                                                            ].map((chk, idx) => (
                                                                <div key={idx} className="col-md-6">
                                                                    <div className={`px-2 py-1 rounded border ${chk.ok ? 'bg-success-subtle border-success-subtle text-success-emphasis' : 'bg-warning-subtle border-warning-subtle text-dark'}`}>
                                                                        <i className={`fas ${chk.ok ? 'fa-check-circle text-success' : 'fa-exclamation-circle text-warning'} me-1`}></i>
                                                                        {chk.label}
                                                                    </div>
                                                                </div>
                                                            ))}
                                                        </div>
                                                        <div className="text-muted" style={{ fontSize: '0.73rem' }}>
                                                            <strong>Jalur Persetujuan:</strong> Pegawai &rarr; Atasan ({snap.atasan_nama || '-'}) &rarr; Kelompok Keahlian ({jobSkj?.job_group || 'Sesuai Rumpun SKJ'}) &rarr; CLO (PKSDM).
                                                        </div>
                                                    </div>
                                                )}

                                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4 p-3 bg-light rounded">
                                                    <div>
                                                        <div className="fw-semibold">Status IDP Saat Ini: <span className="text-primary">{idp.status_display}</span></div>
                                                        <div className="small text-muted">
                                                            Total Butir Rencana: <strong>{idp.plan_items?.length || 0}</strong> | Total Target JP:{' '}
                                                            <strong>{(idp.plan_items || []).reduce((acc, x) => acc + Number(x.target_jp || 0), 0)} JP</strong>
                                                        </div>
                                                    </div>
                                                    {isEditable && (
                                                        <button className="btn btn-success" onClick={handleSubmitToSupervisor} disabled={saving}>
                                                            <i className="fas fa-paper-plane me-2"></i>
                                                            Ajukan ke Atasan Langsung
                                                        </button>
                                                    )}
                                                </div>

                                                {idp.skp_expectation_notes && (
                                                    <div className="alert alert-success small">
                                                        <strong>Ekspektasi Khusus Pimpinan (Cascading SKP):</strong><br />
                                                        {idp.skp_expectation_notes}
                                                    </div>
                                                )}

                                                <h6 className="fw-semibold mb-2">Log Dialog Kinerja</h6>
                                                {(idp.dialogs || []).length === 0 ? (
                                                    <p className="small text-muted">Belum ada catatan Dialog Kinerja.</p>
                                                ) : (
                                                    <div className="list-group list-group-flush small">
                                                        {idp.dialogs.map((d) => {
                                                            const senderRole = getDialogSenderRole(d);
                                                            return (
                                                                <div key={d.id} className="list-group-item px-0">
                                                                    <div className="fw-semibold d-flex flex-wrap align-items-center gap-2">
                                                                        <span>{d.created_by_name || senderRole} — {new Date(d.created_at).toLocaleDateString('id-ID')}</span>
                                                                        <span className={`badge ${senderRole === 'CLO' ? 'bg-primary-subtle text-primary' : senderRole === 'Kelompok Keahlian' ? 'bg-info-subtle text-info' : 'bg-secondary-subtle text-secondary'}`}>
                                                                            {senderRole}
                                                                        </span>
                                                                    </div>
                                                                    <div><strong>Catatan {senderRole}:</strong> {d.supervisor_notes || '-'}</div>
                                                                    <div><strong>Kesepakatan / Status:</strong> {d.agreed_summary || '-'}</div>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                )}
                                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 pt-3 mt-3 border-top">
                                                    <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setActiveStep(3)}>
                                                        <i className="fas fa-arrow-left me-1"></i>Kembali ke 3. Bagian C
                                                    </button>
                                                    {isStep5Unlocked ? (
                                                        <button type="button" className="btn btn-outline-primary btn-sm" onClick={() => handleStepTransition(5)}>
                                                            Lanjut ke 5. Bagian D–E: SKP &amp; Triwulan <i className="fas fa-arrow-right ms-1"></i>
                                                        </button>
                                                    ) : (
                                                        <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => handleStepTransition(5)}>
                                                            <i className="fas fa-lock me-1"></i>5. Bagian D–E (Menunggu Pengesahan CLO)
                                                        </button>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    )}

                                    {/* STEP 5: CASCADING SKP (BAGIAN D) & EVALUASI TRIWULAN (BAGIAN E) */}
                                    {activeStep === 5 && (
                                        <div className="d-flex flex-column gap-4">
                                            <div className="alert alert-primary bg-primary-subtle border-primary-subtle py-2 px-3 mb-0 small text-dark">
                                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-1">
                                                    <div className="fw-bold">
                                                        <i className="fas fa-lightbulb text-primary me-1"></i>
                                                        Panduan &amp; Kamus Istilah Langkah 5 (Bagian D: SKP &amp; Bagian E: Evaluasi Triwulanan)
                                                    </div>
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-primary btn-sm py-0 px-2"
                                                        style={{ fontSize: '0.72rem' }}
                                                        onClick={() => setShowBagianDEGlossary((prev) => !prev)}
                                                    >
                                                        <i className="fas fa-book-open me-1"></i>
                                                        {showBagianDEGlossary ? 'Sembunyikan Kamus Istilah' : 'Lihat Kamus Singkatan & Istilah'}
                                                    </button>
                                                </div>
                                                {showBagianDEGlossary && (
                                                    <div className="row g-1 mt-1 pt-2 border-top border-primary-subtle" style={{ fontSize: '0.74rem' }}>
                                                        {[
                                                            { term: 'Cascading SKP', full: 'Penyelarasan ke Sasaran Kinerja Pegawai', desc: 'Menuangkan rencana pengembangan kompetensi ke dalam butir kinerja tahunan pegawai.' },
                                                            { term: 'e-Kinerja BKN', full: 'Elektronik Kinerja Badan Kepegawaian Negara', desc: 'Aplikasi kinerja resmi ASN tempat menyalin ringkasan target JP dan kualitas pada tabel Bagian D.' },
                                                            { term: 'RHK', full: 'Rencana Hasil Kerja', desc: 'Butir target kinerja utama pada SKP pegawai yang menjadi acuan penilaian atasan.' },
                                                            { term: 'Evaluasi Triwulanan', full: 'Pemantauan Berkala per 3 Bulan (Triwulan I–IV)', desc: 'Laporan kemajuan tiap triwulan mengenai kesesuaian pelaksanaan pelatihan dan manfaatnya terhadap kinerja/IKU unit.' },
                                                        ].map((item) => (
                                                            <div key={item.term} className="col-md-6">
                                                                <div className="bg-white bg-opacity-75 rounded px-2 py-1 border border-primary-subtle h-100">
                                                                    <span className="fw-bold text-primary">{item.term}</span>{' '}
                                                                    <span className="text-dark fw-semibold">({item.full}):</span>{' '}
                                                                    <span className="text-muted">{item.desc}</span>
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                            {/* 4 Kartu Ringkasan Pelaksanaan Langkah 5 */}
                                            <div className="row g-2">
                                                <div className="col-6 col-lg-3">
                                                    <div className="p-2 rounded bg-white border shadow-sm h-100">
                                                        <div className="text-muted" style={{ fontSize: '0.72rem' }}>Status SKP</div>
                                                        <div className={`fw-bold small ${idp.status === 'ACTIVE_SKP' ? 'text-success' : 'text-primary'}`}>
                                                            {idp.status === 'ACTIVE_SKP' ? 'Aktif di SKP' : 'Menunggu Aktivasi SKP'}
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="col-6 col-lg-3">
                                                    <div className="p-2 rounded bg-white border shadow-sm h-100">
                                                        <div className="text-muted" style={{ fontSize: '0.72rem' }}>Realisasi JP Live</div>
                                                        <div className={`fw-bold small ${(liveStats.total_jp || 0) >= 20 ? 'text-success' : 'text-dark'}`}>
                                                            {liveStats.total_jp || 0} / 20 JP
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="col-6 col-lg-3">
                                                    <div className="p-2 rounded bg-white border shadow-sm h-100">
                                                        <div className="text-muted" style={{ fontSize: '0.72rem' }}>Laporan Triwulan</div>
                                                        <div className="fw-bold small text-dark">
                                                            {(idp.quarterly_evaluations || []).length} / 4 Triwulan
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="col-6 col-lg-3">
                                                    <div className="p-2 rounded bg-white border shadow-sm h-100">
                                                        <div className="text-muted" style={{ fontSize: '0.72rem' }}>Penilaian Atasan (L3–L4)</div>
                                                        <div className={`fw-bold small ${scoredQuarterCount > 0 ? 'text-success' : 'text-muted'}`}>
                                                            {scoredQuarterCount} Triwulan Dinilai
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="card border-0 shadow-sm">
                                                <div className="card-header bg-white fw-semibold d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                    <span>5. Bagian D — Ringkasan Cascading SKP (Siap Salin ke e-Kinerja BKN)</span>
                                                    <div className="d-flex flex-wrap gap-2 ms-auto justify-content-end">
                                                        <button
                                                            type="button"
                                                            className="btn btn-outline-primary btn-sm"
                                                            onClick={() => handleCopyText(
                                                                `RHK: Pelaksanaan Pengembangan Kompetensi\nKuantitas: ${planItems.length} Program (${totalTargetJp} JP)\nKualitas: 100% Sesuai Rencana Pengembangan\nEkspektasi Pimpinan: ${idp.skp_expectation_notes || '-'}`,
                                                                'Ringkasan SKP lengkap',
                                                            )}
                                                        >
                                                            <i className="fas fa-copy me-1"></i> Salin Format SKP
                                                        </button>
                                                        <button className="btn btn-outline-danger btn-sm" onClick={handlePrintPDF}>
                                                            <i className="fas fa-file-pdf me-1"></i> Cetak PDF Formulir 1
                                                        </button>
                                                        <button className="btn btn-outline-success btn-sm" onClick={handleExportIDPExcel}>
                                                            <i className="fas fa-file-excel me-1"></i> Unduh Formulir 1 &amp; SKP (.xlsx)
                                                        </button>
                                                        {idp.status === 'APPROVED_CLO' && !isPeriodArchived && (
                                                            <button className="btn btn-primary btn-sm" onClick={handleActivateSKP} disabled={saving}>
                                                                <i className="fas fa-check-double me-1"></i> Tandai Aktif di SKP
                                                            </button>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="card-body small">
                                                    <div className="p-2 px-3 rounded bg-light border mb-3" style={{ fontSize: '0.75rem' }}>
                                                        <strong>Cara Menggunakan Bagian D:</strong>{' '}
                                                        <strong>(1)</strong> Salin RHK, Target, dan Ekspektasi Pimpinan di bawah ke aplikasi <strong>e-Kinerja BKN</strong>;{' '}
                                                        <strong>(2)</strong> Unduh Formulir 1 PDF/Excel sebagai arsip;{' '}
                                                        <strong>(3)</strong> Klik <strong>&quot;Tandai Aktif di SKP&quot;</strong> bila sudah disahkan CLO agar siap unggah bukti &amp; lapor triwulan.
                                                    </div>
                                                    <div className="alert alert-info mb-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                        <div className="flex-grow-1" style={{ minWidth: '220px' }}>
                                                            <strong>Ekspektasi Khusus Pimpinan (Nilai Kompeten):</strong>{' '}
                                                            {idp.skp_expectation_notes || 'Belum diisi oleh atasan saat Dialog Kinerja.'}
                                                        </div>
                                                        {idp.skp_expectation_notes && (
                                                            <button
                                                                type="button"
                                                                className="btn btn-outline-primary btn-sm py-0 px-2 bg-white ms-auto flex-shrink-0"
                                                                style={{ fontSize: '0.72rem' }}
                                                                onClick={() => handleCopyText(idp.skp_expectation_notes, 'Ekspektasi Pimpinan')}
                                                            >
                                                                <i className="fas fa-copy me-1"></i>Salin
                                                            </button>
                                                        )}
                                                    </div>
                                                    {unitIkus.length > 0 && (
                                                        <div className="mb-3 p-2 rounded bg-light border">
                                                            <div className="fw-semibold text-dark mb-1" style={{ fontSize: '0.76rem' }}>
                                                                <i className="fas fa-bullseye text-primary me-1"></i>
                                                                Referensi Sasaran &amp; IKU Unit / Instansi (Master IKU {activeCycleYear}):
                                                            </div>
                                                            <div className="d-flex flex-wrap gap-1">
                                                                {unitIkus.slice(0, 4).map((iku) => (
                                                                    <span key={iku.id} className="badge bg-white text-dark border" style={{ fontSize: '0.7rem', whiteSpace: 'normal', textAlign: 'left' }}>
                                                                        [{iku.level}] {iku.title}
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}
                                                    <div className="table-responsive mb-3">
                                                        <table className="table table-bordered table-sm mb-0 align-middle">
                                                            <thead className="table-light">
                                                                <tr>
                                                                    <th>Rencana Hasil Kerja</th>
                                                                    <th>Aspek</th>
                                                                    <th>Indikator Kinerja Individu</th>
                                                                    <th>Target Tahunan (e-Kinerja)</th>
                                                                    <th style={{ width: '90px' }}>Salin</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody>
                                                                <tr>
                                                                    <td rowSpan="2" className="align-middle fw-semibold">Pelaksanaan Pengembangan Kompetensi</td>
                                                                    <td>Kuantitas</td>
                                                                    <td>Program Pengembangan Kompetensi</td>
                                                                    <td>
                                                                        <strong>{planItems.length} Program ({totalTargetJp} JP)</strong>
                                                                        <div className="text-muted" style={{ fontSize: '0.7rem' }}>
                                                                            Realisasi saat ini: {totalRealizedPlanJp} JP
                                                                        </div>
                                                                    </td>
                                                                    <td>
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                                            style={{ fontSize: '0.7rem' }}
                                                                            onClick={() => handleCopyText(`Pelaksanaan Pengembangan Kompetensi | Kuantitas: ${planItems.length} Program (${totalTargetJp} JP)`, 'Indikator Kuantitas')}
                                                                        >
                                                                            <i className="fas fa-copy me-1"></i>Salin
                                                                        </button>
                                                                    </td>
                                                                </tr>
                                                                <tr>
                                                                    <td>Kualitas</td>
                                                                    <td>Kesesuaian dengan Kebutuhan Pengembangan</td>
                                                                    <td>
                                                                        <strong>100% Sesuai Rencana</strong>
                                                                        <div className="text-muted" style={{ fontSize: '0.7rem' }}>
                                                                            Terverifikasi KK: {qualityPct}% • Bukti Selesai: {realizedDoneCount}/{planItems.length} butir
                                                                        </div>
                                                                    </td>
                                                                    <td>
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                                            style={{ fontSize: '0.7rem' }}
                                                                            onClick={() => handleCopyText('Pelaksanaan Pengembangan Kompetensi | Kualitas: 100% Kesesuaian dengan Kebutuhan Pengembangan', 'Indikator Kualitas')}
                                                                        >
                                                                            <i className="fas fa-copy me-1"></i>Salin
                                                                        </button>
                                                                    </td>
                                                                </tr>
                                                            </tbody>
                                                        </table>
                                                    </div>

                                                    {planItems.length > 0 && (
                                                        <div className="p-2 rounded border bg-light">
                                                            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                                                                <strong className="text-dark" style={{ fontSize: '0.76rem' }}>
                                                                    Daftar Program Disahkan ({planItems.length} Butir — Progres Bukti/LMS)
                                                                </strong>
                                                                <button type="button" className="btn btn-outline-primary btn-sm py-0 px-2" style={{ fontSize: '0.7rem' }} onClick={() => setActiveStep(3)}>
                                                                    <i className="fas fa-upload me-1"></i>Kelola Bukti / RPL di Bagian C
                                                                </button>
                                                            </div>
                                                            <div className="d-flex flex-column gap-1">
                                                                {planItems.map((it, idx) => (
                                                                    <div key={it.id} className="d-flex flex-wrap justify-content-between align-items-center gap-2 px-2 py-1 rounded bg-white border" style={{ fontSize: '0.73rem' }}>
                                                                        <span>
                                                                            <strong>{idx + 1}.</strong> {it.competency_description} <span className="text-muted">({it.planned_timeframe} • {it.target_jp} JP)</span>
                                                                        </span>
                                                                        <span className={`badge ${(it.evidence_verified || it.is_completed) ? 'bg-success-subtle text-success' : 'bg-warning-subtle text-dark'}`}>
                                                                            {it.evidence_verified ? `Sah (${it.realized_jp} JP)` : it.is_completed ? 'Selesai LMS' : 'Belum Unggah Bukti'}
                                                                        </span>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            </div>

                                            <div id="idp-bagian-e-card" className="card border-0 shadow-sm">
                                                <div className="card-header bg-white fw-semibold d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                    <span>5. Bagian E — Evaluasi Kinerja Triwulanan (Triwulan I–IV)</span>
                                                    {(idp.status === 'ACTIVE_SKP' || (idp.quarterly_evaluations || []).length > 0) && (
                                                        <div className="d-flex flex-wrap gap-1">
                                                            {visibleTriwulanQuarters.map((q) => {
                                                                const qEv = (idp.quarterly_evaluations || []).find((x) => Number(x.quarter) === q);
                                                                const isScored = Boolean(qEv?.kirkpatrick_l3_behavior_score && qEv?.kirkpatrick_l4_impact_score);
                                                                const isSelectedQ = effectiveTriwulanQuarter === q;
                                                                const isScheduledQ = scheduledQuarters.has(q);
                                                                return (
                                                                    <button
                                                                        key={q}
                                                                        type="button"
                                                                        className={`btn btn-sm py-0 px-2 ${isSelectedQ ? 'btn-primary' : qEv ? 'btn-outline-success' : isScheduledQ ? 'btn-outline-info text-dark' : 'btn-outline-secondary'}`}
                                                                        style={{ fontSize: '0.71rem' }}
                                                                        title={isScheduledQ ? `Sesuai jadwal belajar Bagian C (Triwulan ${q})` : 'Opsional (tidak ada jadwal belajar di Bagian C)'}
                                                                        onClick={() => setTriwulanForm({
                                                                            quarter: q,
                                                                            plan_execution_alignment: qEv?.plan_execution_alignment || '',
                                                                            performance_benefit_notes: qEv?.performance_benefit_notes || '',
                                                                        })}
                                                                    >
                                                                        Tw {q}{' '}
                                                                        {isScored
                                                                            ? '✓ Dinilai'
                                                                            : qEv
                                                                                ? '• Terisi'
                                                                                : isScheduledQ
                                                                                    ? '• Jadwal'
                                                                                    : scheduledQuarters.size > 0
                                                                                        ? '(Opsional)'
                                                                                        : ''}
                                                                    </button>
                                                                );
                                                            })}
                                                        </div>
                                                    )}
                                                </div>
                                                <div className="card-body small">
                                                    {idp.status !== 'ACTIVE_SKP' && (idp.quarterly_evaluations || []).length === 0 ? (
                                                        <div className="alert alert-light border small text-muted mb-0 py-2 px-3">
                                                            <i className="fas fa-lock me-2 text-secondary"></i>
                                                            <strong>Bagian E (Evaluasi Triwulanan)</strong> akan terbuka otomatis setelah Anda menuangkan Bagian D ke e-Kinerja BKN dan mengklik <strong>Tandai Aktif di SKP</strong> di atas.
                                                        </div>
                                                    ) : (
                                                        <>
                                                            <div className="alert alert-info py-2 px-3 mb-2" style={{ fontSize: '0.74rem' }}>
                                                                <i className="fas fa-calendar-check me-1"></i>
                                                                <strong>Jadwal Pelaporan:</strong> Pengisian Bagian E mengikuti triwulan yang memiliki jadwal belajar di Bagian C
                                                                {scheduledQuarters.size > 0
                                                                    ? ` (terjadwal pada Triwulan ${Array.from(scheduledQuarters).sort().join(', ')})`
                                                                    : ' (atau minimal 1× di Triwulan IV bagi pegawai dengan siklus SKP Tahunan)'}
                                                                . Triwulan tanpa kegiatan belajar bersifat <strong>opsional</strong>.
                                                            </div>
                                                            {isPeriodArchived ? (
                                                                <div className="alert alert-secondary border-secondary small mb-3 py-2 px-3">
                                                                    <i className="fas fa-archive me-2"></i>
                                                                    <strong>Arsip Read-Only:</strong> Siklus IDP Tahun {activeCycleYear} telah ditutup sehingga pelaporan Bagian E tidak lagi dapat diubah.
                                                                </div>
                                                            ) : isSelectedTriwulanScored ? (
                                                                <div className="alert alert-success border-success-subtle small mb-3 py-2 px-3">
                                                                    <i className="fas fa-lock me-2"></i>
                                                                    <strong>Evaluasi Triwulan {effectiveTriwulanQuarter} Terkunci:</strong>{' '}
                                                                    Laporan Triwulan {effectiveTriwulanQuarter} Anda telah dinilai oleh Atasan (L3 Behavior: <strong>{selectedTriwulanEval.kirkpatrick_l3_behavior_score ?? '-'}/5</strong>, L4 Impact: <strong>{selectedTriwulanEval.kirkpatrick_l4_impact_score ?? '-'}/5</strong>) sehingga form edit disembunyikan untuk menjaga integritas penilaian. Silakan pilih triwulan lain di kanan atas bila perlu melapor periode berikutnya.
                                                                </div>
                                                            ) : (
                                                                <>
                                                            <div className="p-2 px-3 rounded bg-white border mb-2" style={{ fontSize: '0.73rem' }}>
                                                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-1">
                                                                    <div className="fw-semibold text-dark">
                                                                        <i className="fas fa-link text-success me-1"></i>
                                                                        Ringkasan Realisasi Bagian C (Sumber Bukti Laporan):{' '}
                                                                        <span className="badge bg-success-subtle text-success border border-success-subtle ms-1">
                                                                            Realisasi Sah: {totalRealizedPlanJp} / 20 JP
                                                                        </span>
                                                                        {pendingEvidenceCount > 0 && (
                                                                            <span className="badge bg-warning-subtle text-dark border border-warning-subtle ms-1">
                                                                                {pendingEvidenceCount} Menunggu Verifikasi KK/CLO
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    {planItems.length > 0 && (
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-outline-success btn-sm py-0 px-2"
                                                                            style={{ fontSize: '0.7rem' }}
                                                                            onClick={() => {
                                                                                const doneList = planItems
                                                                                    .filter((x) => x.evidence_verified || x.is_completed)
                                                                                    .map((x) => `${x.competency_description} (${x.realized_jp || x.target_jp} JP, ${x.evidence_verified ? 'Sah' : 'Selesai LMS'})`);
                                                                                const pendingList = planItems
                                                                                    .filter((x) => !x.evidence_verified && !x.is_completed && (x.evidence_file || x.evidence_url))
                                                                                    .map((x) => `${x.competency_description} (Menunggu Verifikasi KK/CLO)`);
                                                                                const todoList = planItems
                                                                                    .filter((x) => !x.evidence_verified && !x.is_completed && !x.evidence_file && !x.evidence_url)
                                                                                    .map((x) => `${x.competency_description} (${x.planned_timeframe || 'Belum unggah bukti'})`);
                                                                                const parts = [`Realisasi JP Sah: ${totalRealizedPlanJp}/20 JP.`];
                                                                                if (doneList.length) parts.push(`Terlaksana: ${doneList.join('; ')}.`);
                                                                                if (pendingList.length) parts.push(`Menunggu verifikasi bukti: ${pendingList.join('; ')}.`);
                                                                                if (todoList.length) parts.push(`Belum unggah bukti/berjalan: ${todoList.join('; ')}.`);
                                                                                setTriwulanForm((prev) => ({
                                                                                    ...prev,
                                                                                    plan_execution_alignment: parts.join(' '),
                                                                                }));
                                                                                Toast().fire({ icon: 'info', title: 'Ringkasan progres Bagian C dimuat ke form.' });
                                                                            }}
                                                                        >
                                                                            <i className="fas fa-magic me-1"></i>+ Tarik Ringkasan dari Bagian C
                                                                        </button>
                                                                    )}
                                                                </div>
                                                                <div className="d-flex flex-wrap gap-1">
                                                                    {planItems.map((it) => (
                                                                        <span
                                                                            key={it.id}
                                                                            className={`badge border text-start ${
                                                                                it.evidence_verified
                                                                                    ? 'bg-success-subtle text-success border-success-subtle'
                                                                                    : it.is_completed
                                                                                        ? 'bg-info-subtle text-dark border-info-subtle'
                                                                                        : (it.evidence_file || it.evidence_url)
                                                                                            ? 'bg-warning-subtle text-dark border-warning-subtle'
                                                                                            : 'bg-light text-muted'
                                                                            }`}
                                                                            style={{ fontSize: '0.67rem', whiteSpace: 'normal' }}
                                                                        >
                                                                            {it.competency_description} ({it.target_jp} JP) —{' '}
                                                                            {it.evidence_verified
                                                                                ? `Sah ${it.realized_jp} JP`
                                                                                : it.is_completed
                                                                                    ? 'Selesai LMS'
                                                                                    : (it.evidence_file || it.evidence_url)
                                                                                        ? 'Menunggu Verifikasi'
                                                                                        : 'Belum Unggah Bukti'}
                                                                        </span>
                                                                    ))}
                                                                </div>
                                                            </div>
                                                            <div className="p-2 px-3 rounded bg-light border mb-3" style={{ fontSize: '0.74rem' }}>
                                                        <div className="fw-semibold text-dark mb-1">
                                                            <i className="fas fa-magic text-primary me-1"></i>
                                                            Panduan &amp; Contoh Siap Pakai Evaluasi Triwulan {effectiveTriwulanQuarter} (klik untuk mengisi draf):
                                                        </div>
                                                        <div className="d-flex flex-wrap gap-1">
                                                            {TRIWULAN_TEMPLATES.map((tpl) => (
                                                                <button
                                                                    key={tpl.id}
                                                                    type="button"
                                                                    className="btn btn-outline-primary btn-sm py-0 px-2 bg-white"
                                                                    style={{ fontSize: '0.71rem' }}
                                                                    onClick={() => {
                                                                        setTriwulanForm((prev) => ({
                                                                            ...prev,
                                                                            plan_execution_alignment: tpl.plan_execution_alignment,
                                                                            performance_benefit_notes: tpl.performance_benefit_notes,
                                                                        }));
                                                                        Toast().fire({ icon: 'info', title: `${tpl.label} dimuat ke form. Silakan sesuaikan.` });
                                                                    }}
                                                                >
                                                                    + {tpl.label}
                                                                </button>
                                                            ))}
                                                        </div>
                                                    </div>

                                                    <form onSubmit={handleSaveTriwulan} className="row g-3 mb-4">
                                                        <div className="col-md-3">
                                                            <label className="form-label fw-semibold">Triwulan</label>
                                                            <select
                                                                className="form-select form-select-sm"
                                                                value={effectiveTriwulanQuarter}
                                                                onChange={(e) => setTriwulanForm({ ...triwulanForm, quarter: Number(e.target.value) })}
                                                            >
                                                                {visibleTriwulanQuarters.map((q) => (
                                                                    <option key={q} value={q}>
                                                                        Triwulan {q === 1 ? 'I' : q === 2 ? 'II' : q === 3 ? 'III' : 'IV'}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                        </div>
                                                        <div className="col-md-9">
                                                            <label className="form-label fw-semibold">1. Kesesuaian Rencana dengan Pelaksanaan</label>
                                                            <AutoResizeTextarea
                                                                minRows={2}
                                                                className="form-control form-control-sm bg-white"
                                                                placeholder="Jelaskan pelatihan/coaching/proyek apa yang sudah terlaksana vs yang tertunda..."
                                                                value={triwulanForm.plan_execution_alignment}
                                                                onChange={(e) => setTriwulanForm({ ...triwulanForm, plan_execution_alignment: e.target.value })}
                                                                required
                                                            />
                                                        </div>
                                                        <div className="col-12">
                                                            <label className="form-label fw-semibold">2. Kemanfaatan Peningkatan Kompetensi terhadap Kinerja &amp; IKU</label>
                                                            <AutoResizeTextarea
                                                                minRows={2}
                                                                className="form-control form-control-sm bg-white"
                                                                placeholder="Jelaskan dampak nyata hasil belajar terhadap penyelesaian tugas harian, kualitas produk, atau capaian IKU unit kerja..."
                                                                value={triwulanForm.performance_benefit_notes}
                                                                onChange={(e) => setTriwulanForm({ ...triwulanForm, performance_benefit_notes: e.target.value })}
                                                                required
                                                            />
                                                        </div>
                                                        <div className="col-12 text-end">
                                                            <button type="submit" className="btn btn-primary btn-sm" disabled={saving}>
                                                                <i className="fas fa-paper-plane me-1"></i>
                                                                {isSelectedTriwulanSubmitted
                                                                    ? `Kirim Update Evaluasi Triwulan ${effectiveTriwulanQuarter} ke Atasan`
                                                                    : `Kirim Evaluasi Triwulan ${effectiveTriwulanQuarter} ke Atasan`}
                                                            </button>
                                                        </div>
                                                    </form>
                                                                </>
                                                            )}

                                                    {(idp.quarterly_evaluations || []).length > 0 && (
                                                        <div className="table-responsive">
                                                            <table className="table table-sm table-hover table-bordered mb-0 align-middle">
                                                                <thead className="table-light">
                                                                    <tr>
                                                                        <th style={{ width: '110px' }}>Triwulan</th>
                                                                        <th>Kesesuaian Pelaksanaan</th>
                                                                        <th>Kemanfaatan Kinerja</th>
                                                                        <th>Umpan Balik &amp; Nilai Atasan (L3–L4)</th>
                                                                    </tr>
                                                                </thead>
                                                                <tbody>
                                                                    {idp.quarterly_evaluations.map((ev) => (
                                                                        <tr key={ev.id}>
                                                                            <td className="fw-semibold">{ev.quarter_display}</td>
                                                                            <td>{ev.plan_execution_alignment || '-'}</td>
                                                                            <td>{ev.performance_benefit_notes || '-'}</td>
                                                                            <td>
                                                                                {(ev.kirkpatrick_l3_behavior_score || ev.kirkpatrick_l4_impact_score) ? (
                                                                                    <div>
                                                                                        <div className="d-flex flex-wrap gap-1 mb-1">
                                                                                            <span className="badge bg-primary-subtle text-primary">L3 Behavior: {ev.kirkpatrick_l3_behavior_score ?? '-'}/5</span>
                                                                                            <span className="badge bg-success-subtle text-success">L4 Impact: {ev.kirkpatrick_l4_impact_score ?? '-'}/5</span>
                                                                                        </div>
                                                                                        <div className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                                                            {ev.supervisor_feedback || '-'}
                                                                                        </div>
                                                                                    </div>
                                                                                ) : (
                                                                                    <span className="badge bg-warning-subtle text-dark">Menunggu Penilaian Atasan</span>
                                                                                )}
                                                                            </td>
                                                                        </tr>
                                                                    ))}
                                                                </tbody>
                                                            </table>
                                                        </div>
                                                    )}
                                                        </>
                                                    )}
                                                </div>
                                                <div className="card-footer bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
                                                    <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setActiveStep(3)}>
                                                        <i className="fas fa-arrow-left me-1"></i>Kembali ke 3. Bagian C (Unggah Bukti)
                                                    </button>
                                                    <button type="button" className="btn btn-outline-primary btn-sm" onClick={() => setActiveStep(4)}>
                                                        <i className="fas fa-comments me-1"></i>Kembali ke 4. Dialog Kinerja
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                </>
                            )}
                        </div>
                    </div>
                </div>
            </section>
            <EvidencePreviewModal
                item={previewEvidenceItem}
                onClose={() => setPreviewEvidenceItem(null)}
                onDelete={isPeriodArchived ? null : handleDeleteEvidence}
                busy={saving}
            />
            {uploadEvidenceTarget && (
                <div
                    className="modal d-block"
                    tabIndex="-1"
                    role="dialog"
                    style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)', zIndex: 1055 }}
                    onClick={() => !saving && setUploadEvidenceTarget(null)}
                >
                    <div className="modal-dialog modal-dialog-centered" onClick={(e) => e.stopPropagation()}>
                        <div className="modal-content border-0 shadow">
                            <div className="modal-header bg-light py-2 px-3">
                                <h6 className="modal-title fw-bold mb-0">
                                    <i className="fas fa-upload text-primary me-2"></i>
                                    Unggah Bukti / RPL Pembelajaran
                                </h6>
                                <button
                                    type="button"
                                    className="btn-close"
                                    disabled={saving}
                                    onClick={() => setUploadEvidenceTarget(null)}
                                ></button>
                            </div>
                            <form
                                onSubmit={(e) => {
                                    e.preventDefault();
                                    if (!uploadEvidenceFile) {
                                        Toast().fire({ icon: 'warning', title: 'Pilih file bukti (PDF/JPG/PNG, maks. 5 MB) terlebih dahulu.' });
                                        return;
                                    }
                                    handleUploadEvidence(uploadEvidenceTarget.id, uploadEvidenceFile, uploadEvidenceNotes);
                                }}
                            >
                                <div className="modal-body small">
                                    <div className="p-2 px-3 rounded border bg-light mb-3">
                                        <div className="fw-semibold text-dark">{uploadEvidenceTarget.competency_description}</div>
                                        {uploadEvidenceTarget.learning_objective && (
                                            <div className="text-muted mt-1">
                                                <strong>Tujuan:</strong> {uploadEvidenceTarget.learning_objective}
                                            </div>
                                        )}
                                        <div className="d-flex flex-wrap gap-1 mt-2">
                                            <span className="badge bg-primary-subtle text-primary">{uploadEvidenceTarget.method}</span>
                                            <span className="badge bg-light text-dark border">{uploadEvidenceTarget.pathway_display}</span>
                                            <span className="badge bg-success-subtle text-success">Target: {uploadEvidenceTarget.target_jp} JP</span>
                                            <span className="badge bg-light text-secondary border">{uploadEvidenceTarget.planned_timeframe}</span>
                                        </div>
                                        {uploadEvidenceTarget.learning_source && (
                                            <div className="text-muted mt-1">
                                                <strong>Sumber:</strong> {uploadEvidenceTarget.learning_source}
                                            </div>
                                        )}
                                    </div>
                                    <div className="mb-3">
                                        <label className="form-label fw-semibold">
                                            File Sertifikat / Surat Tugas / Laporan RPL <span className="text-danger">*</span>
                                        </label>
                                        <input
                                            type="file"
                                            className="form-control form-control-sm"
                                            accept=".pdf,.jpg,.jpeg,.png"
                                            required
                                            onChange={(e) => setUploadEvidenceFile(e.target.files?.[0] || null)}
                                        />
                                        <div className="form-text" style={{ fontSize: '0.72rem' }}>
                                            Format diperbolehkan: <strong>PDF, JPG, JPEG, PNG</strong> • Ukuran maksimal <strong>5 MB</strong>. File lama (jika ada) otomatis diganti dan dihapus dari server.
                                        </div>
                                    </div>
                                    <div className="mb-0">
                                        <label className="form-label fw-semibold">
                                            Catatan Kesesuaian / Nomor Sertifikat / Tanggal Pelaksanaan
                                        </label>
                                        <textarea
                                            rows={2}
                                            className="form-control form-control-sm"
                                            placeholder="Misal: Sertifikat No. 123/LAN/2027, dilaksanakan 12–14 Mei 2027 (8 JP), sesuai metode Formal."
                                            value={uploadEvidenceNotes}
                                            onChange={(e) => setUploadEvidenceNotes(e.target.value)}
                                        />
                                    </div>
                                </div>
                                <div className="modal-footer bg-light py-2 px-3">
                                    <button
                                        type="button"
                                        className="btn btn-secondary btn-sm"
                                        disabled={saving}
                                        onClick={() => setUploadEvidenceTarget(null)}
                                    >
                                        Batal
                                    </button>
                                    <button type="submit" className="btn btn-primary btn-sm" disabled={saving || !uploadEvidenceFile}>
                                        <i className="fas fa-cloud-upload-alt me-1"></i>
                                        {saving ? 'Mengunggah...' : 'Unggah & Kirim untuk Verifikasi KK/CLO'}
                                    </button>
                                </div>
                            </form>
                        </div>
                    </div>
                </div>
            )}
            <Footer />
        </>
    );
}

export default StudentIDP;
