import React, { useState, useEffect, useCallback, useRef } from 'react';
import BaseHeader from '../partials/BaseHeader';
import Footer from '../partials/Footer';
import Sidebar from './Partials/Sidebar';
import Header from './Partials/Header';
import { useSidebarCollapse } from './Partials/useSidebarCollapse';
import api from '../../utils/useAxios';
import Toast from '../plugin/Toast';
import { confirmAction } from '../../utils/confirmDialog';
import EvidencePreviewModal from '../../components/Common/EvidencePreviewModal';
import './Dashboard.css';
import './StudentIDP.css';

const SUPERVISOR_GLOSSARY = [
    {
        term: 'Dialog Kinerja',
        full: 'Diskusi Penyelarasan Pegawai & Atasan',
        desc: 'Pertemuan/komunikasi antara Atasan Langsung dan pegawai untuk menyepakati prioritas kompetensi, metode belajar, dan target kinerja sebelum disetujui.',
    },
    {
        term: 'Cascading SKP',
        full: 'Penurunan ke Sasaran Kinerja Pegawai',
        desc: 'Ekspektasi khusus pimpinan di sini akan otomatis tampil pada Bagian D IDP pegawai sebagai acuan penyusunan SKP di e-Kinerja BKN.',
    },
    {
        term: 'Kelompok Keahlian & CLO',
        full: 'Tim Substansi Teknis & Chief Learning Officer',
        desc: 'Setelah Anda menyetujui IDP, dokumen diteruskan ke Kelompok Keahlian untuk telaah substansi dan ke CLO (PKSDM) untuk pengesahan akhir.',
    },
    {
        term: 'Kirkpatrick L3 & L4',
        full: 'Evaluasi Perilaku Kerja (L3) & Dampak IKU (L4)',
        desc: 'Penilaian atasan tiap triwulan setelah pelatihan berjalan: L3 mengukur penerapan ilmu di pekerjaan, L4 mengukur kontribusi terhadap target/IKU unit.',
    },
];

const KIRKPATRICK_L3_RUBRIC = [
    { value: 1, label: '1 — Belum Terlihat (Belum ada perubahan perilaku kerja)' },
    { value: 2, label: '2 — Mulai Diterapkan (Menerapkan dengan arahan/bimbingan)' },
    { value: 3, label: '3 — Konsisten Mandiri (Rutin diterapkan pada tugas sehari-hari)' },
    { value: 4, label: '4 — Berdampak ke Tim (Menjadi rujukan & meningkatkan kualitas tim)' },
    { value: 5, label: '5 — Teladan & Inovatif (Melahirkan perbaikan proses kerja unit)' },
];

const KIRKPATRICK_L4_RUBRIC = [
    { value: 1, label: '1 — Belum Berdampak (Belum terlihat kontribusi ke output/IKU)' },
    { value: 2, label: '2 — Dampak Terbatas (Membantu kelancaran tugas individu)' },
    { value: 3, label: '3 — Mendukung Target (Membantu pencapaian target kegiatan unit)' },
    { value: 4, label: '4 — Mengungkit Kinerja Unit (Meningkatkan capaian IKU/layanan unit)' },
    { value: 5, label: '5 — Dampak Strategis (Kontribusi nyata pada Sasaran Strategis Setjen)' },
];

const SUPERVISOR_L3L4_TEMPLATES = [
    {
        id: 'high_impact',
        label: 'Sangat Berdampak (L3: 4, L4: 4)',
        l3Score: 4,
        l4Score: 4,
        l3Notes: 'Pegawai konsisten menerapkan pengetahuan dan keterampilan baru secara mandiri dalam penyelesaian pekerjaan sehari-hari serta berbagi praktik baik dengan tim.',
        l4Notes: 'Penerapan kompetensi mempercepat waktu penyelesaian tugas dan meningkatkan kualitas produk layanan sesuai target IKU unit kerja.',
        feedback: 'Pertahankan kinerja unggul ini dan lanjutkan pendalaman pada program lanjutan atau peran mentor rekan sejawat.',
    },
    {
        id: 'good_progress',
        label: 'Berkembang Baik (L3: 3, L4: 3)',
        l3Score: 3,
        l4Score: 3,
        l3Notes: 'Pegawai sudah mulai menerapkan hasil pembelajaran dalam tugas rutin dengan arahan ringan dari atasan.',
        l4Notes: 'Memberikan kontribusi positif terhadap kelancaran output subbagian/unit kerja pada triwulan berjalan.',
        feedback: 'Tingkatkan kemandirian implementasi dan dokumentasikan hasil penerapannya pada SKP triwulan berikutnya.',
    },
    {
        id: 'needs_coaching',
        label: 'Perlu Pendampingan (L3: 2, L4: 2)',
        l3Score: 2,
        l4Score: 2,
        l3Notes: 'Penerapan hasil pembelajaran di tempat kerja masih terbatas dan memerlukan bimbingan teknis lanjutan.',
        l4Notes: 'Dampak terhadap capaian target unit masih awal dan belum optimal.',
        feedback: 'Disarankan mengikuti sesi coaching/mentoring intensif dengan atasan langsung atau pakar internal pada triwulan berikutnya.',
    },
];

function extractScheduledQuarters(planItems = []) {
    const set = new Set();
    (planItems || []).forEach((it) => {
        const tf = String(it.planned_timeframe || '').toUpperCase();
        if (tf.includes('IV') || tf.includes('TRIWULAN 4') || tf.includes('TW 4')) set.add(4);
        else if (tf.includes('III') || tf.includes('TRIWULAN 3') || tf.includes('TW 3')) set.add(3);
        else if (tf.includes('II') || tf.includes('TRIWULAN 2') || tf.includes('TW 2')) set.add(2);
        else if (tf.includes('TRIWULAN I') || tf.includes('TRIWULAN 1') || tf.includes('TW 1')) set.add(1);
    });
    return set;
}

function getDefaultQuarterForSupervisor(idpObj) {
    const evals = [...(idpObj?.quarterly_evaluations || [])].sort((a, b) => Number(b.quarter) - Number(a.quarter));
    const unscored = evals.find((ev) => !ev.kirkpatrick_l3_behavior_score || !ev.kirkpatrick_l4_impact_score);
    if (unscored) return Number(unscored.quarter);
    if (evals.length > 0) return Number(evals[0].quarter);
    return 1;
}

const DIALOG_TEMPLATES = [
    {
        id: 'approve_aligned',
        label: 'Template Persetujuan & Penguatan',
        badge: 'bg-success-subtle text-success border-success-subtle',
        supervisor_notes:
            'Usulan rencana pengembangan kompetensi telah selaras dengan prioritas kinerja unit kerja dan kebutuhan penguatan jabatan tahun berjalan.',
        agreed_summary:
            'Disepakati pelaksanaan pembelajaran sesuai jadwal triwulan dengan tetap menjaga pemenuhan target minimal 20 JP/tahun dan penyampaian bukti sertifikat/RPL.',
        skp_expectation_notes:
            'Menerapkan hasil pembelajaran untuk meningkatkan kualitas penyelesaian tugas utama unit dan membagikan pengetahuan (knowledge sharing) kepada tim.',
    },
    {
        id: 'request_revision',
        label: 'Template Permintaan Revisi',
        badge: 'bg-warning-subtle text-dark border-warning-subtle',
        supervisor_notes:
            'Mohon sesuaikan usulan rencana pengembangan kompetensi agar lebih fokus pada kesenjangan kompetensi prioritas unit dan seimbangkan komposisi metode belajar (Formal/Social/Experiential).',
        agreed_summary:
            'Pegawai diminta merevisi butir rencana dan melengkapi tujuan/output pembelajaran sebelum diajukan kembali untuk persetujuan atasan.',
        skp_expectation_notes: '',
    },
];

const APPROVAL_STAGES = [
    { key: 'SUBMITTED_TO_SUPERVISOR', label: '1. Pengajuan Pegawai' },
    { key: 'VERIFIED_SUPERVISOR', label: '2. Persetujuan Atasan' },
    { key: 'VERIFIED_EXPERT_GROUP', label: '3. Kelompok Keahlian' },
    { key: 'APPROVED_CLO', label: '4. Pengesahan CLO' },
    { key: 'ACTIVE_SKP', label: '5. Aktif SKP & Triwulan' },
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

function getStageIndex(status) {
    switch (status) {
        case 'SUBMITTED_TO_SUPERVISOR':
        case 'PERFORMANCE_DIALOG':
            return 0;
        case 'VERIFIED_SUPERVISOR':
            return 1;
        case 'VERIFIED_EXPERT_GROUP':
            return 2;
        case 'APPROVED_CLO':
            return 3;
        case 'ACTIVE_SKP':
            return 4;
        default:
            return -1;
    }
}

export function SupervisorIDPPanel() {
    const currentQuarter = Math.ceil((new Date().getMonth() + 1) / 3);
    const [data, setData] = useState({ periods: [], selected_period_id: null, selected_year: new Date().getFullYear(), idps: [], subordinates: [], summary: {} });
    const [selectedPeriodId, setSelectedPeriodId] = useState('');
    const [filterMode, setFilterMode] = useState('all'); // all | pending | not_created
    const [searchQuery, setSearchQuery] = useState('');
    const [loading, setLoading] = useState(true);
    const [selectedIdp, setSelectedIdp] = useState(null);
    const [showGlossary, setShowGlossary] = useState(false);
    const [showDiagnosisContext, setShowDiagnosisContext] = useState(false);
    const [showTriwulanForm, setShowTriwulanForm] = useState(false);
    const [dialogForm, setDialogForm] = useState({
        supervisor_notes: '',
        agreed_summary: '',
        skp_expectation_notes: '',
    });
    const [triwulanForm, setTriwulanForm] = useState({
        quarter: currentQuarter,
        kirkpatrick_l3_behavior_score: 4,
        kirkpatrick_l3_notes: '',
        kirkpatrick_l4_impact_score: 4,
        kirkpatrick_l4_notes: '',
        supervisor_feedback: '',
    });
    const [submitting, setSubmitting] = useState(false);
    const [remindingId, setRemindingId] = useState(null);
    const [previewEvidenceItem, setPreviewEvidenceItem] = useState(null);

    const selectIdpRecord = useCallback((idpObj) => {
        setSelectedIdp(idpObj);
        if (idpObj) {
            setDialogForm({
                supervisor_notes: '',
                agreed_summary: '',
                skp_expectation_notes: idpObj.skp_expectation_notes || '',
            });
            setShowTriwulanForm((idpObj.quarterly_evaluations || []).length > 0);
            const targetQ = getDefaultQuarterForSupervisor(idpObj);
            const qEv = (idpObj.quarterly_evaluations || []).find((ev) => Number(ev.quarter) === targetQ);
            setTriwulanForm({
                quarter: targetQ,
                kirkpatrick_l3_behavior_score: qEv?.kirkpatrick_l3_behavior_score || 4,
                kirkpatrick_l3_notes: qEv?.kirkpatrick_l3_notes || '',
                kirkpatrick_l4_impact_score: qEv?.kirkpatrick_l4_impact_score || 4,
                kirkpatrick_l4_notes: qEv?.kirkpatrick_l4_notes || '',
                supervisor_feedback: qEv?.supervisor_feedback || '',
            });
        }
    }, []);

    const loadSubordinates = useCallback(async (periodId = selectedPeriodId) => {
        setLoading(true);
        try {
            const url = periodId ? `corpu/idp/supervisor/subordinates/?period_id=${periodId}` : 'corpu/idp/supervisor/subordinates/';
            const res = await api.get(url);
            const payload = res.data || {};
            setData(payload);
            if (payload.selected_period_id && !periodId) {
                setSelectedPeriodId(String(payload.selected_period_id));
            }
            const idpList = payload.idps || [];
            setSelectedIdp((prev) => {
                if (prev) {
                    const updated = idpList.find((x) => x.id === prev.id);
                    if (updated) return updated;
                }
                const actionable = idpList.find((x) => ['SUBMITTED_TO_SUPERVISOR', 'PERFORMANCE_DIALOG'].includes(x.status));
                const chosen = actionable || idpList[0] || null;
                if (chosen) {
                    setDialogForm({
                        supervisor_notes: '',
                        agreed_summary: '',
                        skp_expectation_notes: chosen.skp_expectation_notes || '',
                    });
                    setShowTriwulanForm((chosen.quarterly_evaluations || []).length > 0);
                    const targetQ = getDefaultQuarterForSupervisor(chosen);
                    const qEv = (chosen.quarterly_evaluations || []).find((ev) => Number(ev.quarter) === targetQ);
                    setTriwulanForm({
                        quarter: targetQ,
                        kirkpatrick_l3_behavior_score: qEv?.kirkpatrick_l3_behavior_score || 4,
                        kirkpatrick_l3_notes: qEv?.kirkpatrick_l3_notes || '',
                        kirkpatrick_l4_impact_score: qEv?.kirkpatrick_l4_impact_score || 4,
                        kirkpatrick_l4_notes: qEv?.kirkpatrick_l4_notes || '',
                        supervisor_feedback: qEv?.supervisor_feedback || '',
                    });
                }
                return chosen;
            });
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memuat daftar IDP bawahan' });
        } finally {
            setLoading(false);
        }
    }, [selectedPeriodId]);

    useEffect(() => {
        loadSubordinates();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const handleRecordDialog = async (e) => {
        e.preventDefault();
        if (!selectedIdp) return;
        setSubmitting(true);
        try {
            await api.post(`corpu/idp/supervisor/${selectedIdp.id}/dialog/`, {
                supervisor_notes: dialogForm.supervisor_notes,
                agreed_summary: dialogForm.agreed_summary,
            });
            Toast().fire({ icon: 'success', title: 'Catatan Dialog Kinerja tersimpan' });
            loadSubordinates();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menyimpan Dialog Kinerja' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleApprove = async () => {
        if (!selectedIdp) return;
        const ok = await confirmAction({
            title: 'Setujui & Teruskan ke Kelompok Keahlian?',
            text: dialogForm.skp_expectation_notes.trim()
                ? `IDP ${selectedIdp.user_detail?.full_name || 'pegawai'} akan disetujui beserta Ekspektasi Khusus Pimpinan untuk Cascading SKP dan diteruskan ke Kelompok Keahlian.`
                : `Anda belum mengisi Ekspektasi Khusus Pimpinan (Cascading SKP). Tetap setujui IDP ${selectedIdp.user_detail?.full_name || 'pegawai'} dan teruskan ke Kelompok Keahlian?`,
            confirmText: 'Ya, Setujui IDP',
            confirmButtonColor: '#198754',
        });
        if (!ok) return;
        setSubmitting(true);
        try {
            await api.post(`corpu/idp/supervisor/${selectedIdp.id}/approve/`, {
                skp_expectation_notes: dialogForm.skp_expectation_notes,
            });
            Toast().fire({ icon: 'success', title: 'IDP disetujui & diteruskan ke Kelompok Keahlian' });
            loadSubordinates();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menyetujui IDP' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleRequestRevision = async () => {
        if (!selectedIdp) return;
        const notes = dialogForm.supervisor_notes.trim();
        if (!notes) {
            Toast().fire({
                icon: 'warning',
                title: 'Harap isi Catatan Dialog Kinerja Atasan agar pegawai mengetahui bagian yang perlu direvisi.',
            });
            return;
        }
        const ok = await confirmAction({
            title: 'Kembalikan IDP untuk Revisi?',
            text: `IDP ${selectedIdp.user_detail?.full_name || 'pegawai'} akan dikembalikan ke status Perlu Revisi dengan catatan: "${notes}"`,
            confirmText: 'Ya, Minta Revisi',
            confirmButtonColor: '#d97706',
        });
        if (!ok) return;
        setSubmitting(true);
        try {
            await api.post(`corpu/idp/supervisor/${selectedIdp.id}/request-revision/`, {
                supervisor_notes: notes,
            });
            Toast().fire({ icon: 'info', title: 'IDP dikembalikan ke pegawai untuk revisi' });
            loadSubordinates();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal meminta revisi IDP' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleSaveTriwulan = async (e) => {
        e.preventDefault();
        if (!selectedIdp) return;
        const currentQEval = (selectedIdp.quarterly_evaluations || []).find(
            (ev) => Number(ev.quarter) === Number(triwulanForm.quarter)
        );
        if (!currentQEval) {
            Toast().fire({
                icon: 'warning',
                title: `Pegawai belum mengirim laporan Bagian E untuk Triwulan ${triwulanForm.quarter}.`,
            });
            return;
        }
        const maxQ = Math.max(0, ...((selectedIdp.quarterly_evaluations || []).map((ev) => Number(ev.quarter || 0))));
        const isAlreadyScoredQ = Boolean(currentQEval.kirkpatrick_l3_behavior_score || currentQEval.kirkpatrick_l4_impact_score);
        if (isAlreadyScoredQ && Number(currentQEval.quarter) < maxQ) {
            Toast().fire({
                icon: 'warning',
                title: `Penilaian Triwulan ${triwulanForm.quarter} telah ditutup karena evaluasi triwulan berikutnya sudah berjalan.`,
            });
            return;
        }
        const ok = await confirmAction({
            title: isAlreadyScoredQ
                ? `Simpan Update Penilaian Triwulan ${triwulanForm.quarter} (L3–L4)?`
                : `Simpan Penilaian Triwulan ${triwulanForm.quarter} (L3–L4)?`,
            text: `Skor L3 (Behavior): ${triwulanForm.kirkpatrick_l3_behavior_score}/5 dan Skor L4 (Impact): ${triwulanForm.kirkpatrick_l4_impact_score}/5 akan disimpan dan dikirimkan sebagai notifikasi umpan balik kepada ${selectedIdp.user_detail?.full_name || 'pegawai'}.`,
            confirmText: isAlreadyScoredQ ? 'Ya, Simpan Update' : 'Ya, Simpan Penilaian',
            cancelText: 'Periksa Lagi',
            icon: 'question',
        });
        if (!ok) return;
        setSubmitting(true);
        try {
            await api.post('corpu/idp/quarterly-evaluations/', {
                idp: selectedIdp.id,
                quarter: Number(triwulanForm.quarter),
                kirkpatrick_l3_behavior_score: Number(triwulanForm.kirkpatrick_l3_behavior_score || 0) || null,
                kirkpatrick_l3_notes: triwulanForm.kirkpatrick_l3_notes,
                kirkpatrick_l4_impact_score: Number(triwulanForm.kirkpatrick_l4_impact_score || 0) || null,
                kirkpatrick_l4_notes: triwulanForm.kirkpatrick_l4_notes,
                supervisor_feedback: triwulanForm.supervisor_feedback,
            });
            Toast().fire({ icon: 'success', title: `Evaluasi Triwulan ${triwulanForm.quarter} (Kirkpatrick L3–L4) tersimpan` });
            window.dispatchEvent(new Event('corpu-alerts-updated'));
            loadSubordinates();
        } catch (err) {
            Toast().fire({ icon: 'error', title: err?.response?.data?.error || 'Gagal menyimpan evaluasi triwulanan' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleRemindSubordinate = async (userId) => {
        setRemindingId(userId);
        try {
            const res = await api.post('corpu/idp/supervisor/remind-subordinate/', {
                user_id: userId,
                year: data.selected_year,
            });
            Toast().fire({ icon: 'success', title: res.data?.message || 'Pengingat terkirim' });
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal mengirim pengingat' });
        } finally {
            setRemindingId(null);
        }
    };

    const summary = data.summary || {};
    const idpsById = Object.fromEntries((data.idps || []).map((x) => [x.id, x]));
    const subordinates = data.subordinates || [];
    const filteredSubordinates = subordinates.filter((s) => {
        const q = searchQuery.trim().toLowerCase();
        const matchQ = !q || (s.full_name || '').toLowerCase().includes(q) || (s.nip || '').includes(q);
        if (!matchQ) return false;
        if (filterMode === 'pending') return ['SUBMITTED_TO_SUPERVISOR', 'PERFORMANCE_DIALOG'].includes(s.idp_status);
        if (filterMode === 'not_created') return s.idp_status === 'NOT_CREATED';
        return true;
    });

    const selectedPlans = selectedIdp?.plan_items || [];
    const selectedTotalJp = selectedPlans.reduce((acc, x) => acc + Number(x.target_jp || 0), 0);
    const selectedRealizedJp = selectedPlans.reduce((acc, x) => acc + Number(x.realized_jp || 0), 0);
    const selectedPendingEvidenceCount = selectedPlans.filter((x) => (x.evidence_file || x.evidence_url) && !x.evidence_verified).length;
    const showEvidenceCol = selectedIdp?.status === 'ACTIVE_SKP' || selectedPlans.some((x) => x.evidence_file || x.evidence_url || x.evidence_verified || x.is_completed);
    const formalJp = selectedPlans.filter((x) => x.method === 'FORMAL').reduce((acc, x) => acc + Number(x.target_jp || 0), 0);
    const socialJp = selectedPlans.filter((x) => x.method === 'SOCIAL').reduce((acc, x) => acc + Number(x.target_jp || 0), 0);
    const expJp = selectedPlans.filter((x) => x.method === 'EXPERIENTIAL').reduce((acc, x) => acc + Number(x.target_jp || 0), 0);
    const selectedSnap = selectedIdp?.profile_snapshot || {};
    const simantapReport = selectedIdp?.analysis_4_1_simantap_snapshot || selectedSnap.simantap_report || {};
    const simantapItems = Array.isArray(simantapReport.items) ? simantapReport.items : [];
    const simantapEvaluated = simantapReport.summary?.dinilai ?? selectedSnap.simantap_summary?.total_evaluated ?? simantapItems.length;
    const simantapMet = simantapReport.summary?.memenuhi ?? selectedSnap.simantap_summary?.met ?? simantapItems.filter((x) => x.status === 'memenuhi').length;
    const simantapDeficits = simantapItems.filter((x) => x.status === 'defisit' || Number(x.gap) < 0);
    const currentStageIdx = getStageIndex(selectedIdp?.status);
    const isIdpActionableBySupervisor = ['SUBMITTED_TO_SUPERVISOR', 'PERFORMANCE_DIALOG'].includes(selectedIdp?.status);
    const hasEmployeeQuarterlyReports = (selectedIdp?.quarterly_evaluations || []).length > 0;
    const isQuarterlyReady = selectedIdp?.status === 'ACTIVE_SKP' && hasEmployeeQuarterlyReports;
    const scheduledQuarters = extractScheduledQuarters(selectedIdp?.plan_items || []);
    const maxReportedQuarter = Math.max(0, ...((selectedIdp?.quarterly_evaluations || []).map((ev) => Number(ev.quarter || 0))));
    const selectedQuarterEval = (selectedIdp?.quarterly_evaluations || []).find(
        (ev) => Number(ev.quarter) === Number(triwulanForm.quarter)
    );
    const isSelectedQuarterScored = Boolean(selectedQuarterEval?.kirkpatrick_l3_behavior_score || selectedQuarterEval?.kirkpatrick_l4_impact_score);
    const isPreviousQuarterLocked = Boolean(selectedQuarterEval && isSelectedQuarterScored && Number(selectedQuarterEval.quarter) < maxReportedQuarter);

    return (
        <div>
            {/* Compact Supervisor Summary Bar */}
            <div className="idp-compact-card mb-3">
                <div className="card-body py-2 px-3">
                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                        <div>
                            <h6 className="fw-bold mb-0">
                                <i className="fas fa-comments text-primary me-2"></i>
                                Dialog Kinerja &amp; Pemantauan IDP Bawahan ({data.selected_year || new Date().getFullYear()})
                            </h6>
                            <div className="text-muted" style={{ fontSize: '0.75rem' }}>
                                Pantau seluruh bawahan langsung, catat Dialog Kinerja, beri persetujuan, dan nilai Kirkpatrick L3–L4 triwulanan.
                            </div>
                        </div>
                        {(data.periods || []).length > 0 && (
                            <select
                                className="form-select form-select-sm"
                                style={{ minWidth: '250px', width: 'auto' }}
                                value={selectedPeriodId}
                                onChange={(e) => {
                                    setSelectedPeriodId(e.target.value);
                                    setSelectedIdp(null);
                                    loadSubordinates(e.target.value);
                                }}
                            >
                                {data.periods.map((p) => (
                                    <option key={p.id} value={p.id}>{p.title}</option>
                                ))}
                            </select>
                        )}
                    </div>

                    <div className="row g-2 small">
                        <div className="col-6 col-md-3">
                            <div className="p-2 rounded bg-light border">
                                <div className="text-muted" style={{ fontSize: '0.68rem' }}>TOTAL BAWAHAN</div>
                                <div className="fw-bold">{summary.total_subordinates || 0} Pegawai</div>
                                <div className="text-muted" style={{ fontSize: '0.68rem' }}>{summary.with_idp || 0} sudah buat IDP</div>
                            </div>
                        </div>
                        <div className="col-6 col-md-3">
                            <div className="p-2 rounded bg-light border">
                                <div className="text-muted" style={{ fontSize: '0.68rem' }}>MENUNGGU DIALOG</div>
                                <div className="fw-bold text-warning">{summary.pending_dialog || 0} Usulan</div>
                                <div className="text-muted" style={{ fontSize: '0.68rem' }}>{summary.without_idp || 0} belum buat IDP</div>
                            </div>
                        </div>
                        <div className="col-6 col-md-3">
                            <div className="p-2 rounded bg-light border">
                                <div className="text-muted" style={{ fontSize: '0.68rem' }}>DISETUJUI / AKTIF SKP</div>
                                <div className="fw-bold text-success">{summary.approved_or_active || 0} Dokumen</div>
                                <div className="text-muted" style={{ fontSize: '0.68rem' }}>Siap / berjalan di unit</div>
                            </div>
                        </div>
                        <div className="col-6 col-md-3">
                            <div className="p-2 rounded bg-light border">
                                <div className="text-muted" style={{ fontSize: '0.68rem' }}>KEPATUHAN ≥ 20 JP</div>
                                <div className="fw-bold text-primary">{summary.jp_compliant || 0} / {summary.total_subordinates || 0}</div>
                                <div className="text-muted" style={{ fontSize: '0.68rem' }}>Realisasi sertifikat &amp; RPL</div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {loading ? (
                <div className="idp-compact-card p-4 text-center small text-muted">Memuat data live bawahan...</div>
            ) : (
                <div className="row g-3">
                    <div className="col-lg-4">
                        <div className="idp-compact-card">
                            <div className="card-header d-flex flex-wrap justify-content-between align-items-center gap-2">
                                <span className="fw-semibold">Daftar Bawahan ({filteredSubordinates.length})</span>
                                <div className="btn-group btn-group-sm">
                                    <button type="button" className={`btn ${filterMode === 'all' ? 'btn-primary' : 'btn-outline-secondary'}`} onClick={() => setFilterMode('all')}>Semua</button>
                                    <button type="button" className={`btn ${filterMode === 'pending' ? 'btn-primary' : 'btn-outline-secondary'}`} onClick={() => setFilterMode('pending')}>Dialog</button>
                                    <button type="button" className={`btn ${filterMode === 'not_created' ? 'btn-primary' : 'btn-outline-secondary'}`} onClick={() => setFilterMode('not_created')}>Belum IDP</button>
                                </div>
                            </div>
                            <div className="p-2 border-bottom bg-white">
                                <input
                                    type="search"
                                    className="form-control form-control-sm"
                                    placeholder="Cari nama atau NIP bawahan..."
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                />
                            </div>
                            <div className="list-group list-group-flush" style={{ maxHeight: '520px', overflowY: 'auto', overflowX: 'hidden' }}>
                                {filteredSubordinates.length === 0 ? (
                                    <div className="p-3 text-center text-muted small">
                                        {subordinates.length === 0
                                            ? 'Belum ada pegawai bawahan langsung yang terpetakan pada atasan_nip Anda.'
                                            : 'Tidak ada bawahan yang sesuai filter.'}
                                    </div>
                                ) : filteredSubordinates.map((sub) => {
                                    const idpObj = sub.idp_id ? idpsById[sub.idp_id] : null;
                                    const isSelected = Boolean(idpObj && selectedIdp?.id === idpObj.id);
                                    const needsAction = ['SUBMITTED_TO_SUPERVISOR', 'PERFORMANCE_DIALOG'].includes(sub.idp_status);
                                    return (
                                        <div
                                            key={sub.id}
                                            className={`list-group-item ${idpObj ? 'list-group-item-action' : ''} ${isSelected ? 'active' : ''}`}
                                            style={{ cursor: idpObj ? 'pointer' : 'default', padding: '0.6rem 0.75rem', width: '100%', boxSizing: 'border-box' }}
                                            onClick={() => {
                                                if (!idpObj) return;
                                                selectIdpRecord(idpObj);
                                            }}
                                        >
                                            <div className="d-flex flex-wrap justify-content-between align-items-start gap-1">
                                                <div className="min-w-0 flex-grow-1" style={{ maxWidth: '100%' }}>
                                                    <strong className="small d-block text-truncate">{sub.full_name || sub.username}</strong>
                                                    <div style={{ fontSize: '0.72rem' }} className={`text-truncate ${isSelected ? 'opacity-75' : 'text-muted'}`}>
                                                        NIP: {sub.nip || '-'} • {sub.jabatan || 'Pegawai'}
                                                    </div>
                                                </div>
                                                <span className={`badge flex-shrink-0 ${isSelected ? 'bg-light text-dark' : needsAction ? 'bg-warning text-dark' : sub.idp_status === 'NOT_CREATED' ? 'bg-secondary-subtle text-dark' : 'bg-primary'}`}>
                                                    {sub.idp_status_display}
                                                </span>
                                            </div>
                                            <div className="d-flex flex-wrap justify-content-between align-items-center gap-1 mt-1" style={{ fontSize: '0.72rem' }}>
                                                <span className={isSelected ? 'opacity-90' : 'text-muted'}>
                                                    JP Live: <strong>{sub.live_jp || 0}/20 JP</strong> • Rencana: {sub.plan_items_count || 0} ({sub.target_jp || 0} JP)
                                                </span>
                                                {(() => {
                                                    const pendingQ = (idpObj?.quarterly_evaluations || []).filter(
                                                        (ev) => !ev.kirkpatrick_l3_behavior_score || !ev.kirkpatrick_l4_impact_score
                                                    ).length;
                                                    return pendingQ > 0 ? (
                                                        <span className="badge bg-danger rounded-pill" style={{ fontSize: '0.66rem' }}>
                                                            Nilai L3–L4 ({pendingQ} Tw)
                                                        </span>
                                                    ) : null;
                                                })()}
                                                {!idpObj && (
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-primary btn-sm py-0 px-2"
                                                        style={{ fontSize: '0.68rem' }}
                                                        disabled={remindingId === sub.id}
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            handleRemindSubordinate(sub.id);
                                                        }}
                                                    >
                                                        {remindingId === sub.id ? '...' : 'Ingatkan'}
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    <div className="col-lg-8">
                        {!selectedIdp ? (
                            <div className="idp-compact-card p-4 text-center text-muted small">
                                <i className="fas fa-hand-pointer fa-lg mb-2 d-block text-primary"></i>
                                Pilih salah satu bawahan yang sudah membuat IDP di sebelah kiri untuk meninjau diagnosis &amp; butir rencana, melaksanakan Dialog Kinerja, atau mengisi Evaluasi Triwulan L3–L4.
                            </div>
                        ) : (
                            <div className="idp-compact-card">
                                <div className="card-header fw-semibold d-flex flex-wrap justify-content-between align-items-center gap-2">
                                    <div>
                                        <span>{selectedIdp.user_detail?.full_name} ({selectedIdp.user_detail?.nip || '-'})</span>
                                        <div className="text-muted fw-normal" style={{ fontSize: '0.72rem' }}>
                                            {selectedSnap.jabatan || selectedIdp.user_detail?.jabatan || '-'} • {selectedSnap.unit_organisasi || selectedIdp.organization_unit_name || '-'}
                                        </div>
                                    </div>
                                    <div className="d-flex gap-1 align-items-center">
                                        <span className="badge bg-success-subtle text-success">Live JP: {selectedIdp.live_jp ?? 0} JP</span>
                                        <span className={`badge ${isIdpActionableBySupervisor ? 'bg-warning text-dark' : 'bg-info text-dark'}`}>
                                            {selectedIdp.status_display}
                                        </span>
                                    </div>
                                </div>
                                <div className="card-body small">
                                    {/* Panduan Alur Atasan & Kamus Istilah */}
                                    <div className="alert alert-primary bg-primary-subtle border-primary-subtle py-2 px-3 mb-3 text-dark">
                                        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                            <div className="fw-bold" style={{ fontSize: '0.78rem' }}>
                                                <i className="fas fa-route text-primary me-1"></i>
                                                Panduan Peran Atasan Langsung (3 Langkah Utama)
                                            </div>
                                            <button
                                                type="button"
                                                className="btn btn-outline-primary btn-sm py-0 px-2"
                                                style={{ fontSize: '0.71rem' }}
                                                onClick={() => setShowGlossary((prev) => !prev)}
                                            >
                                                <i className="fas fa-book-open me-1"></i>
                                                {showGlossary ? 'Sembunyikan Kamus Istilah' : 'Lihat Kamus Istilah'}
                                            </button>
                                        </div>
                                        <div className="row g-2 mt-1" style={{ fontSize: '0.73rem' }}>
                                            <div className="col-md-4">
                                                <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                                    <div className="fw-bold text-primary mb-1">1. Tinjau Konteks &amp; Usulan</div>
                                                    <div className="text-muted">Cek keselarasan usulan pegawai dengan gap SIMANTAP &amp; IKU unit.</div>
                                                </div>
                                            </div>
                                            <div className="col-md-4">
                                                <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                                    <div className="fw-bold text-primary mb-1">2. Dialog Kinerja &amp; Keputusan</div>
                                                    <div className="text-muted">Catat hasil diskusi, isi <em>Ekspektasi Khusus Pimpinan (Cascading SKP)</em>, lalu klik <strong>Setujui</strong> atau <strong>Minta Revisi</strong>.</div>
                                                </div>
                                            </div>
                                            <div className="col-md-4">
                                                <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                                    <div className="fw-bold text-primary mb-1">3. Evaluasi Triwulan L3–L4</div>
                                                    <div className="text-muted">Terbuka otomatis setelah IDP disahkan CLO / Aktif SKP untuk menilai penerapan &amp; dampak IKU.</div>
                                                </div>
                                            </div>
                                        </div>
                                        {showGlossary && (
                                            <div className="row g-1 mt-2 pt-2 border-top border-primary-subtle" style={{ fontSize: '0.73rem' }}>
                                                {SUPERVISOR_GLOSSARY.map((item) => (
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

                                    {/* Peta Alur Persetujuan Berjenjang */}
                                    <div className="d-flex flex-wrap align-items-center gap-1 mb-3 p-2 rounded bg-light border" style={{ fontSize: '0.72rem' }}>
                                        <span className="fw-semibold text-muted me-1">Posisi Alur:</span>
                                        {APPROVAL_STAGES.map((st, idx) => {
                                            const done = currentStageIdx > idx;
                                            const current = currentStageIdx === idx;
                                            return (
                                                <React.Fragment key={st.key}>
                                                    <span className={`badge ${done ? 'bg-success' : current ? 'bg-primary' : 'bg-white text-muted border'}`}>
                                                        {done && <i className="fas fa-check me-1"></i>}
                                                        {st.label}
                                                    </span>
                                                    {idx < APPROVAL_STAGES.length - 1 && (
                                                        <i className="fas fa-chevron-right text-muted" style={{ fontSize: '0.62rem' }}></i>
                                                    )}
                                                </React.Fragment>
                                            );
                                        })}
                                    </div>

                                    {/* Ringkasan Konteks Bawahan (Bagian A SIMANTAP & Bagian B Diagnosis) */}
                                    <div className="border rounded mb-3 bg-light">
                                        <button
                                            type="button"
                                            className="btn btn-sm w-100 d-flex justify-content-between align-items-center px-3 py-2 text-start fw-semibold text-dark"
                                            onClick={() => setShowDiagnosisContext((prev) => !prev)}
                                        >
                                            <span>
                                                <i className="fas fa-id-card-alt text-primary me-2"></i>
                                                Konteks Pegawai: Ringkasan SIMANTAP &amp; Diagnosis Bagian B (1.1–5.3)
                                            </span>
                                            <span className="badge bg-white text-primary border">
                                                {showDiagnosisContext ? 'Tutup Detail' : 'Lihat Detail Diagnosis'}
                                                <i className={`fas fa-chevron-${showDiagnosisContext ? 'up' : 'down'} ms-1`}></i>
                                            </span>
                                        </button>
                                        {showDiagnosisContext && (
                                            <div className="p-3 pt-2 border-top bg-white">
                                                <div className="row g-2 mb-2" style={{ fontSize: '0.75rem' }}>
                                                    <div className="col-md-4">
                                                        <div className="p-2 rounded bg-light border h-100">
                                                            <div className="text-muted fw-semibold">Status SIMANTAP</div>
                                                            <div className="fw-bold text-dark">
                                                                {simantapEvaluated > 0
                                                                    ? `${simantapMet}/${simantapEvaluated} Memenuhi`
                                                                    : 'Belum tersinkron'}
                                                            </div>
                                                            {simantapDeficits.length > 0 && (
                                                                <div className="text-danger mt-1" style={{ fontSize: '0.71rem' }}>
                                                                    Defisit ({simantapDeficits.length}): {simantapDeficits.slice(0, 3).map((g) => g.competency || g.kompetensi || g.name || g).join(', ')}
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="col-md-4">
                                                        <div className="p-2 rounded bg-light border h-100">
                                                            <div className="text-muted fw-semibold">3.1–3.2 Kinerja &amp; SKP</div>
                                                            <div>{selectedIdp.analysis_3_1_current_skp || <span className="text-muted">Belum diisi</span>}</div>
                                                            {selectedIdp.analysis_3_2_last_eval && (
                                                                <div className="text-muted mt-1" style={{ fontSize: '0.71rem' }}>{selectedIdp.analysis_3_2_last_eval}</div>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="col-md-4">
                                                        <div className="p-2 rounded bg-light border h-100">
                                                            <div className="text-muted fw-semibold">5.1–5.2 Karier &amp; Talenta</div>
                                                            <div>{selectedIdp.analysis_5_1_career_overview || <span className="text-muted">Belum diisi</span>}</div>
                                                            {selectedIdp.analysis_5_2_talent_info && (
                                                                <div className="text-muted mt-1" style={{ fontSize: '0.71rem' }}>{selectedIdp.analysis_5_2_talent_info}</div>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="row g-2" style={{ fontSize: '0.74rem' }}>
                                                    <div className="col-md-6">
                                                        <div className="p-2 rounded border bg-light h-100">
                                                            <div className="fw-semibold text-dark mb-1">2.1–2.3 IKU &amp; Sasaran Unit Terkait</div>
                                                            <div><strong>Strategis:</strong> {selectedIdp.analysis_2_1_strategic_goal || '-'}</div>
                                                            <div><strong>Program:</strong> {selectedIdp.analysis_2_2_program_goal || '-'}</div>
                                                            <div><strong>Kegiatan:</strong> {selectedIdp.analysis_2_3_activity_goal || '-'}</div>
                                                        </div>
                                                    </div>
                                                    <div className="col-md-6">
                                                        <div className="p-2 rounded border bg-light h-100">
                                                            <div className="fw-semibold text-dark mb-1">4.2 Self-Assessment Pegawai</div>
                                                            <div><strong>Manajerial:</strong> {selectedIdp.analysis_4_2_self_assessment?.manajerial || '-'}</div>
                                                            <div><strong>Sosio-Kultural:</strong> {selectedIdp.analysis_4_2_self_assessment?.soskul || '-'}</div>
                                                            <div><strong>Teknis:</strong> {selectedIdp.analysis_4_2_self_assessment?.teknis || '-'}</div>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>

                                    {/* Detail Usulan Rencana Pengembangan Kompetensi */}
                                    <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                                        <h6 className="fw-semibold mb-0">Usulan Rencana Pengembangan Kompetensi ({selectedPlans.length})</h6>
                                        <div className="d-flex flex-wrap gap-1" style={{ fontSize: '0.72rem' }}>
                                            <span className={`badge ${selectedTotalJp >= 20 ? 'bg-success' : 'bg-warning text-dark'}`}>
                                                Total Target: {selectedTotalJp} JP {selectedTotalJp >= 20 ? '(Memenuhi ≥ 20 JP)' : '(Minimal 20 JP)'}
                                            </span>
                                            {showEvidenceCol && (
                                                <span className={`badge ${selectedRealizedJp >= 20 ? 'bg-success' : 'bg-info text-dark'}`}>
                                                    Realisasi Sah (LMS + RPL): {selectedRealizedJp} / 20 JP
                                                </span>
                                            )}
                                            {selectedPendingEvidenceCount > 0 && (
                                                <span className="badge bg-warning text-dark">
                                                    {selectedPendingEvidenceCount} Menunggu Verifikasi KK/CLO
                                                </span>
                                            )}
                                            <span className="badge bg-light text-dark border">
                                                10:20:70 → Formal {formalJp} JP • Social {socialJp} JP • Exp {expJp} JP
                                            </span>
                                        </div>
                                    </div>
                                    <div className="table-responsive mb-3">
                                        <table className="table table-sm table-bordered align-middle mb-0">
                                            <thead className="table-light">
                                                <tr>
                                                    <th style={{ width: '70px' }}>Kode</th>
                                                    <th>Kompetensi, Tujuan, &amp; Output</th>
                                                    <th>Metode, Jalur &amp; Sumber</th>
                                                    <th style={{ width: '125px' }}>Waktu &amp; JP</th>
                                                    {showEvidenceCol && <th style={{ width: '145px' }}>Bukti / RPL</th>}
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {selectedPlans.length === 0 ? (
                                                    <tr><td colSpan={showEvidenceCol ? 5 : 4} className="text-center text-muted py-2">Belum ada butir rencana.</td></tr>
                                                ) : selectedPlans.map((p) => (
                                                    <tr key={p.id}>
                                                        <td><span className="badge bg-light text-dark border">{p.relevance_code || '-'}</span></td>
                                                        <td>
                                                            <div className="fw-semibold">{p.competency_description}</div>
                                                            {p.learning_goal && (
                                                                <div className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                                    <strong>Tujuan:</strong> {p.learning_goal}
                                                                </div>
                                                            )}
                                                            {p.learning_output && (
                                                                <div className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                                    <strong>Output:</strong> {p.learning_output}
                                                                </div>
                                                            )}
                                                        </td>
                                                        <td>
                                                            <span className="badge bg-primary-subtle text-primary me-1">{p.method}</span>
                                                            <span>{p.pathway_display}</span>
                                                            <div className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                                {p.linked_course_title || p.learning_source || '-'}
                                                            </div>
                                                        </td>
                                                        <td>
                                                            <div>{p.planned_timeframe}</div>
                                                            <span className="badge bg-success-subtle text-success">{p.target_jp} JP</span>
                                                            {p.realized_jp > 0 && (
                                                                <div className="text-success fw-semibold" style={{ fontSize: '0.72rem' }}>
                                                                    Realisasi: {p.realized_jp} JP
                                                                </div>
                                                            )}
                                                        </td>
                                                        {showEvidenceCol && (
                                                            <td>
                                                                <div className="d-flex flex-column gap-1 align-items-start">
                                                                    {p.evidence_verified ? (
                                                                        <span className="badge bg-success">Sah ({p.realized_jp} JP)</span>
                                                                    ) : (p.evidence_file || p.evidence_url) ? (
                                                                        <span className="badge bg-warning-subtle text-dark border border-warning-subtle" style={{ fontSize: '0.67rem' }}>
                                                                            Menunggu KK/CLO
                                                                        </span>
                                                                    ) : p.is_completed ? (
                                                                        <span className="badge bg-success-subtle text-success">Selesai LMS ({p.realized_jp} JP)</span>
                                                                    ) : (
                                                                        <span className="text-muted" style={{ fontSize: '0.72rem' }}>Belum diunggah</span>
                                                                    )}
                                                                    {(p.evidence_file || p.evidence_url) && (
                                                                        <button
                                                                            type="button"
                                                                            className="btn btn-outline-info btn-sm py-0 px-2 d-inline-flex align-items-center gap-1"
                                                                            style={{ fontSize: '0.7rem' }}
                                                                            onClick={() => setPreviewEvidenceItem(p)}
                                                                        >
                                                                            <i className="fas fa-eye"></i>
                                                                            <span>Lihat Bukti</span>
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </td>
                                                        )}
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>

                                    {/* Form Dialog Kinerja & Keputusan Atasan (hanya tampil saat menunggu tindakan atasan) */}
                                    {isIdpActionableBySupervisor ? (
                                        <div className="border rounded p-3 bg-light mb-3">
                                            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                                                <h6 className="fw-semibold mb-0">
                                                    <i className="fas fa-handshake text-primary me-2"></i>
                                                    Form Dialog Kinerja &amp; Persetujuan Atasan
                                                </h6>
                                                <div className="d-flex flex-wrap align-items-center gap-1">
                                                    <span className="text-muted me-1" style={{ fontSize: '0.71rem' }}>Contoh Siap Pakai:</span>
                                                    {DIALOG_TEMPLATES.map((tpl) => (
                                                        <button
                                                            key={tpl.id}
                                                            type="button"
                                                            className={`btn btn-sm border py-0 px-2 ${tpl.badge}`}
                                                            style={{ fontSize: '0.71rem' }}
                                                            onClick={() => {
                                                                setDialogForm((prev) => ({
                                                                    supervisor_notes: tpl.supervisor_notes,
                                                                    agreed_summary: tpl.agreed_summary,
                                                                    skp_expectation_notes: tpl.skp_expectation_notes || prev.skp_expectation_notes,
                                                                }));
                                                                Toast().fire({ icon: 'info', title: `${tpl.label} dimuat ke form. Silakan sesuaikan.` });
                                                            }}
                                                        >
                                                            <i className="fas fa-magic me-1"></i>{tpl.label}
                                                        </button>
                                                    ))}
                                                </div>
                                            </div>

                                            <form onSubmit={handleRecordDialog}>
                                                <div className="row g-2 mb-2">
                                                    <div className="col-md-6">
                                                        <label className="form-label fw-semibold mb-1">1. Catatan Dialog Kinerja Atasan</label>
                                                        <AutoResizeTextarea
                                                            minRows={2}
                                                            className="form-control form-control-sm bg-white"
                                                            placeholder="Tuliskan arahan/evaluasi Anda terhadap kesesuaian rencana belajar dengan kebutuhan unit atau bagian yang perlu direvisi..."
                                                            value={dialogForm.supervisor_notes}
                                                            onChange={(e) => setDialogForm({ ...dialogForm, supervisor_notes: e.target.value })}
                                                            required
                                                        />
                                                        <div className="text-muted mt-1" style={{ fontSize: '0.7rem' }}>
                                                            Wajib diisi baik saat mencatat dialog maupun saat mengembalikan draf untuk revisi.
                                                        </div>
                                                    </div>
                                                    <div className="col-md-6">
                                                        <label className="form-label fw-semibold mb-1">2. Ringkasan Kesepakatan</label>
                                                        <AutoResizeTextarea
                                                            minRows={2}
                                                            className="form-control form-control-sm bg-white"
                                                            placeholder="Tuliskan poin yang disepakati bersama pegawai (prioritas kursus/kegiatan, target JP, & jadwal pelaksanaan)..."
                                                            value={dialogForm.agreed_summary}
                                                            onChange={(e) => setDialogForm({ ...dialogForm, agreed_summary: e.target.value })}
                                                            required
                                                        />
                                                        <div className="text-muted mt-1" style={{ fontSize: '0.7rem' }}>
                                                            Menjadi rekam jejak resmi komitmen bersama antara Atasan dan Pegawai.
                                                        </div>
                                                    </div>
                                                </div>
                                                <div className="mb-3">
                                                    <label className="form-label fw-semibold mb-1">
                                                        3. Ekspektasi Khusus Pimpinan (Cascading ke SKP Bagian D)
                                                    </label>
                                                    <AutoResizeTextarea
                                                        minRows={2}
                                                        className="form-control form-control-sm bg-white"
                                                        placeholder="Misal: Menguasai penyusunan kajian analisis kebijakan dan mendiseminasikan hasilnya pada rapat unit kerja Triwulan III."
                                                        value={dialogForm.skp_expectation_notes}
                                                        onChange={(e) => setDialogForm({ ...dialogForm, skp_expectation_notes: e.target.value })}
                                                    />
                                                    <div className="text-muted mt-1" style={{ fontSize: '0.7rem' }}>
                                                        Teks ini otomatis muncul di <strong>Bagian D (Ringkasan Cascading SKP)</strong> pegawai untuk disalin ke aplikasi e-Kinerja BKN.
                                                    </div>
                                                </div>
                                                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 pt-2 border-top">
                                                    <div className="d-flex flex-wrap gap-2">
                                                        <button type="submit" className="btn btn-outline-primary btn-sm" disabled={submitting}>
                                                            <i className="fas fa-save me-1"></i> Simpan Catatan Dialog
                                                        </button>
                                                        <button type="button" className="btn btn-outline-warning btn-sm text-dark" onClick={handleRequestRevision} disabled={submitting}>
                                                            <i className="fas fa-undo me-1"></i> Minta Revisi
                                                        </button>
                                                    </div>
                                                    <button type="button" className="btn btn-success btn-sm fw-semibold ms-auto" onClick={handleApprove} disabled={submitting}>
                                                        <i className="fas fa-check-circle me-1"></i> Setujui &amp; Teruskan ke Kelompok Keahlian
                                                    </button>
                                                </div>
                                            </form>
                                        </div>
                                    ) : ['DRAFT', 'REVISION_REQUESTED'].includes(selectedIdp.status) ? (
                                        <div className="alert alert-warning border-warning-subtle small mb-3 py-2 px-3">
                                            <i className="fas fa-hourglass-half me-2"></i>
                                            <strong>Menunggu Pengajuan / Revisi Pegawai:</strong>{' '}
                                            {selectedIdp.status === 'REVISION_REQUESTED'
                                                ? 'IDP telah dikembalikan kepada pegawai untuk revisi. Form Dialog Kinerja & Persetujuan akan terbuka kembali setelah pegawai mengajukan ulang.'
                                                : 'Pegawai masih menyusun draf IDP. Form Dialog Kinerja & Persetujuan akan terbuka setelah pegawai mengajukan IDP.'}
                                        </div>
                                    ) : (
                                        <div className="alert alert-success border-success-subtle small mb-3 py-2 px-3">
                                            <div className="fw-semibold mb-1">
                                                <i className="fas fa-check-circle me-2"></i>
                                                IDP Telah Disetujui Atasan ({selectedIdp.status_display})
                                            </div>
                                            <div className="text-dark">
                                                <strong>Ekspektasi Khusus Pimpinan (Cascading SKP):</strong>{' '}
                                                {selectedIdp.skp_expectation_notes || <span className="text-muted">-</span>}
                                            </div>
                                        </div>
                                    )}

                                    {(selectedIdp.dialogs || []).length > 0 && (
                                        <div className="mb-3">
                                            <div className="fw-semibold mb-1">Riwayat Dialog ({selectedIdp.dialogs.length})</div>
                                            <div className="list-group list-group-flush border rounded">
                                                {selectedIdp.dialogs.slice(0, 4).map((d) => (
                                                    <div key={d.id} className="list-group-item py-2 px-3" style={{ fontSize: '0.75rem' }}>
                                                        <div className="d-flex justify-content-between align-items-center mb-1">
                                                            <strong>{d.created_by_name || 'Atasan Langsung'}</strong>
                                                            <span className="text-muted">{new Date(d.created_at).toLocaleDateString('id-ID')}</span>
                                                        </div>
                                                        <div><strong>Catatan:</strong> {d.supervisor_notes || '-'}</div>
                                                        {d.agreed_summary && (
                                                            <div className="text-muted"><strong>Kesepakatan:</strong> {d.agreed_summary}</div>
                                                        )}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    <hr className="my-3" />
                                    {/* Evaluasi Triwulanan & Penilaian Kirkpatrick L3-L4 (hanya aktif setelah pegawai melaporkan Bagian E) */}
                                    {!hasEmployeeQuarterlyReports ? (
                                        <div className="alert alert-light border small text-muted mb-0 py-2 px-3">
                                            <i className="fas fa-lock me-2 text-secondary"></i>
                                            {selectedIdp.status === 'ACTIVE_SKP' ? (
                                                <>
                                                    <strong>Evaluasi Triwulanan &amp; Penilaian Kirkpatrick L3–L4 (Atasan)</strong> menunggu laporan pegawai. SKP Pegawai sudah aktif, namun pegawai belum mengajukan Laporan Kemajuan (Bagian E). Form penilaian L3–L4 akan otomatis terbuka setelah bawahan mengirimkan laporan triwulanannya.
                                                </>
                                            ) : (
                                                <>
                                                    <strong>Evaluasi Triwulanan &amp; Penilaian Kirkpatrick L3–L4 (Atasan)</strong> belum dibuka karena IDP belum berstatus <strong>Aktif di SKP</strong> dan pegawai belum melaporkan kemajuan Bagian E.
                                                </>
                                            )}
                                        </div>
                                    ) : (
                                        <div className="border rounded p-3 bg-light">
                                        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                            <div>
                                                <h6 className="fw-semibold mb-0">
                                                    <i className="fas fa-clipboard-check text-success me-2"></i>
                                                    Evaluasi Triwulanan &amp; Penilaian Kirkpatrick L3–L4 (Atasan)
                                                </h6>
                                                <div className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                    {isQuarterlyReady
                                                        ? 'IDP sudah Aktif di SKP. Silakan nilai perubahan perilaku (L3) dan dampak kinerja (L4) per triwulan berdasarkan laporan Bagian E pegawai.'
                                                        : 'Riwayat penilaian triwulanan yang telah tercatat pada siklus IDP ini.'}
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                className="btn btn-outline-secondary btn-sm py-0 px-2"
                                                style={{ fontSize: '0.72rem' }}
                                                onClick={() => setShowTriwulanForm((prev) => !prev)}
                                            >
                                                {showTriwulanForm ? 'Tutup Form L3–L4' : 'Buka Penilaian L3–L4'}
                                                <i className={`fas fa-chevron-${showTriwulanForm ? 'up' : 'down'} ms-1`}></i>
                                            </button>
                                        </div>
                                        {selectedIdp.status === 'ACTIVE_SKP' && (selectedIdp.quarterly_evaluations || []).length === 0 && (
                                            <div className="alert alert-info py-2 px-3 small mt-2 mb-0">
                                                <i className="fas fa-hourglass-half me-2"></i>
                                                <strong>SKP Pegawai Sudah Aktif:</strong> Menunggu pegawai mengisi laporan kemajuan Bagian E pada triwulan berjalan.
                                            </div>
                                        )}

                                        {showTriwulanForm && (
                                            <div className="mt-3 pt-2 border-top">
                                                {/* Pilih Triwulan & Status Pelaporan Pegawai */}
                                                <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-2">
                                                    <div className="d-flex flex-wrap gap-1">
                                                        {[1, 2, 3, 4].filter((q) => {
                                                            const hasEv = (selectedIdp.quarterly_evaluations || []).some((x) => Number(x.quarter) === q);
                                                            return hasEv || q >= maxReportedQuarter;
                                                        }).map((q) => {
                                                            const qEv = (selectedIdp.quarterly_evaluations || []).find((x) => Number(x.quarter) === q);
                                                            const isScored = Boolean(qEv?.kirkpatrick_l3_behavior_score && qEv?.kirkpatrick_l4_impact_score);
                                                            const isSel = Number(triwulanForm.quarter) === q;
                                                            const isSched = scheduledQuarters.has(q);
                                                            return (
                                                                <button
                                                                    key={q}
                                                                    type="button"
                                                                    className={`btn btn-sm py-0 px-2 ${isSel ? 'btn-primary' : isScored ? 'btn-outline-success' : qEv ? 'btn-warning text-dark' : 'btn-outline-secondary'}`}
                                                                    style={{ fontSize: '0.71rem' }}
                                                                    onClick={() => setTriwulanForm({
                                                                        quarter: q,
                                                                        kirkpatrick_l3_behavior_score: qEv?.kirkpatrick_l3_behavior_score || 4,
                                                                        kirkpatrick_l3_notes: qEv?.kirkpatrick_l3_notes || '',
                                                                        kirkpatrick_l4_impact_score: qEv?.kirkpatrick_l4_impact_score || 4,
                                                                        kirkpatrick_l4_notes: qEv?.kirkpatrick_l4_notes || '',
                                                                        supervisor_feedback: qEv?.supervisor_feedback || '',
                                                                    })}
                                                                >
                                                                    Tw {q}{' '}
                                                                    {isScored
                                                                        ? '✓ Dinilai'
                                                                        : qEv
                                                                            ? '• Siap Dinilai'
                                                                            : isSched
                                                                                ? '(Jadwal • Belum Lapor)'
                                                                                : '(Belum Lapor)'}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                    <span className="text-muted" style={{ fontSize: '0.7rem' }}>
                                                        {scheduledQuarters.size > 0
                                                            ? `Jadwal Bagian C: Tw ${Array.from(scheduledQuarters).sort().join(', ')}`
                                                            : 'Mengikuti laporan Bagian E pegawai'}
                                                    </span>
                                                </div>

                                                {/* Laporan Pegawai (Bagian E) untuk Triwulan yang Dipilih */}
                                                <div className="p-2 rounded bg-white border mb-3" style={{ fontSize: '0.75rem' }}>
                                                    <div className="fw-semibold text-primary mb-1">
                                                        <i className="fas fa-user-check me-1"></i>
                                                        Laporan Kemajuan Pegawai (Bagian E — Triwulan {triwulanForm.quarter})
                                                    </div>
                                                    {selectedQuarterEval && (selectedQuarterEval.plan_execution_alignment || selectedQuarterEval.performance_benefit_notes) ? (
                                                        <div>
                                                            <div><strong>Kesesuaian Pelaksanaan:</strong> {selectedQuarterEval.plan_execution_alignment || '-'}</div>
                                                            <div><strong>Kemanfaatan Kinerja:</strong> {selectedQuarterEval.performance_benefit_notes || '-'}</div>
                                                        </div>
                                                    ) : (
                                                        <div className="text-muted">Pegawai belum menginput laporan kemajuan Bagian E untuk Triwulan {triwulanForm.quarter}.</div>
                                                    )}
                                                    {selectedPlans.length > 0 && (
                                                        <div className="mt-2 pt-2 border-top">
                                                            <div className="d-flex flex-wrap align-items-center justify-content-between gap-1 mb-1">
                                                                <span className="fw-semibold text-dark" style={{ fontSize: '0.72rem' }}>
                                                                    <i className="fas fa-award text-success me-1"></i>
                                                                    Konteks Realisasi Bagian C Pegawai:
                                                                </span>
                                                                <span className={`badge ${selectedRealizedJp >= 20 ? 'bg-success' : 'bg-info text-dark'}`} style={{ fontSize: '0.67rem' }}>
                                                                    Realisasi Sah: {selectedRealizedJp} / 20 JP
                                                                </span>
                                                            </div>
                                                            <div className="d-flex flex-wrap gap-1">
                                                                {selectedPlans.map((p) => (
                                                                    <span
                                                                        key={p.id}
                                                                        className={`badge border d-inline-flex align-items-center gap-1 ${
                                                                            p.evidence_verified
                                                                                ? 'bg-success-subtle text-success border-success-subtle'
                                                                                : (p.evidence_file || p.evidence_url)
                                                                                    ? 'bg-warning-subtle text-dark border-warning-subtle'
                                                                                    : p.is_completed
                                                                                        ? 'bg-info-subtle text-dark border-info-subtle'
                                                                                        : 'bg-light text-muted'
                                                                        }`}
                                                                        style={{ fontSize: '0.67rem', whiteSpace: 'normal', textAlign: 'left' }}
                                                                    >
                                                                        <span>
                                                                            {p.competency_description} ({p.evidence_verified ? `Sah ${p.realized_jp} JP` : p.is_completed ? `LMS ${p.realized_jp} JP` : (p.evidence_file || p.evidence_url) ? 'Menunggu KK/CLO' : `Target ${p.target_jp} JP`})
                                                                        </span>
                                                                        {(p.evidence_file || p.evidence_url) && (
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-link btn-sm p-0 text-primary fw-semibold text-decoration-none"
                                                                                style={{ fontSize: '0.67rem' }}
                                                                                onClick={() => setPreviewEvidenceItem(p)}
                                                                            >
                                                                                [Lihat Bukti]
                                                                            </button>
                                                                        )}
                                                                    </span>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>

                                                {!selectedQuarterEval ? (
                                                    <div className="alert alert-light border small text-muted mb-0 py-2 px-3">
                                                        <i className="fas fa-lock me-2 text-secondary"></i>
                                                        Penilaian <strong>Kirkpatrick L3–L4 Triwulan {triwulanForm.quarter}</strong> terkunci karena pegawai belum melaporkan kemajuan Bagian E pada triwulan ini. Silakan pilih triwulan bertanda <strong>Siap Dinilai</strong> atau <strong>✓ Dinilai</strong> di atas.
                                                    </div>
                                                ) : isPreviousQuarterLocked ? (
                                                    <div className="alert alert-success border-success-subtle small mb-0 py-2 px-3">
                                                        <i className="fas fa-lock me-2"></i>
                                                        <strong>Penilaian Triwulan {triwulanForm.quarter} Terkunci:</strong>{' '}
                                                        Penilaian Kirkpatrick L3–L4 untuk Triwulan {triwulanForm.quarter} (L3: <strong>{selectedQuarterEval.kirkpatrick_l3_behavior_score ?? '-'}/5</strong>, L4: <strong>{selectedQuarterEval.kirkpatrick_l4_impact_score ?? '-'}/5</strong>) telah ditutup karena evaluasi triwulan berikutnya (Triwulan {maxReportedQuarter}) sudah diajukan. Lihat ringkasan pada tabel riwayat di bawah.
                                                    </div>
                                                ) : (
                                                    <>
                                                        <div className="p-2 px-3 rounded bg-white border mb-2" style={{ fontSize: '0.73rem' }}>
                                                            <div className="fw-semibold text-dark mb-1">
                                                                <i className="fas fa-magic text-primary me-1"></i>
                                                                Template Penilaian Kirkpatrick L3–L4 Atasan (klik untuk mengisi draf):
                                                            </div>
                                                            <div className="d-flex flex-wrap gap-1">
                                                                {SUPERVISOR_L3L4_TEMPLATES.map((tpl) => (
                                                                    <button
                                                                        key={tpl.id}
                                                                        type="button"
                                                                        className="btn btn-outline-primary btn-sm py-0 px-2 bg-light text-dark"
                                                                        style={{ fontSize: '0.71rem' }}
                                                                        onClick={() => {
                                                                            setTriwulanForm((prev) => ({
                                                                                ...prev,
                                                                                kirkpatrick_l3_behavior_score: tpl.l3Score,
                                                                                kirkpatrick_l4_impact_score: tpl.l4Score,
                                                                                kirkpatrick_l3_notes: tpl.l3Notes,
                                                                                kirkpatrick_l4_notes: tpl.l4Notes,
                                                                                supervisor_feedback: tpl.feedback,
                                                                            }));
                                                                            Toast().fire({ icon: 'info', title: `Template "${tpl.label}" dimuat. Silakan sesuaikan.` });
                                                                        }}
                                                                    >
                                                                        + {tpl.label}
                                                                    </button>
                                                                ))}
                                                            </div>
                                                        </div>

                                                <form onSubmit={handleSaveTriwulan}>
                                                    <div className="row g-2 mb-2">
                                                        <div className="col-md-4">
                                                            <label className="form-label fw-semibold mb-1">Triwulan Penilaian</label>
                                                            <select className="form-select form-select-sm bg-white" value={triwulanForm.quarter} onChange={(e) => setTriwulanForm({ ...triwulanForm, quarter: Number(e.target.value) })}>
                                                                <option value={1}>Triwulan I (Jan–Mar)</option>
                                                                <option value={2}>Triwulan II (Apr–Jun)</option>
                                                                <option value={3}>Triwulan III (Jul–Sep)</option>
                                                                <option value={4}>Triwulan IV (Okt–Des)</option>
                                                            </select>
                                                        </div>
                                                        <div className="col-md-4">
                                                            <label className="form-label fw-semibold mb-1">Skor L3: Perilaku Kerja (Behavior)</label>
                                                            <select
                                                                className="form-select form-select-sm bg-white"
                                                                value={triwulanForm.kirkpatrick_l3_behavior_score}
                                                                onChange={(e) => setTriwulanForm({ ...triwulanForm, kirkpatrick_l3_behavior_score: Number(e.target.value) })}
                                                            >
                                                                {KIRKPATRICK_L3_RUBRIC.map((r) => (
                                                                    <option key={r.value} value={r.value}>{r.label}</option>
                                                                ))}
                                                            </select>
                                                        </div>
                                                        <div className="col-md-4">
                                                            <label className="form-label fw-semibold mb-1">Skor L4: Dampak IKU (Result)</label>
                                                            <select
                                                                className="form-select form-select-sm bg-white"
                                                                value={triwulanForm.kirkpatrick_l4_impact_score}
                                                                onChange={(e) => setTriwulanForm({ ...triwulanForm, kirkpatrick_l4_impact_score: Number(e.target.value) })}
                                                            >
                                                                {KIRKPATRICK_L4_RUBRIC.map((r) => (
                                                                    <option key={r.value} value={r.value}>{r.label}</option>
                                                                ))}
                                                            </select>
                                                        </div>
                                                    </div>
                                                    <div className="row g-2 mb-2">
                                                        <div className="col-md-6">
                                                            <label className="form-label fw-semibold mb-1">Observasi L3 (Penerapan di Pekerjaan)</label>
                                                            <AutoResizeTextarea
                                                                minRows={2}
                                                                className="form-control form-control-sm bg-white"
                                                                placeholder="Contoh: Pegawai mulai menerapkan teknik analisis data/regulasi baru secara mandiri dalam penyusunan laporan."
                                                                value={triwulanForm.kirkpatrick_l3_notes}
                                                                onChange={(e) => setTriwulanForm({ ...triwulanForm, kirkpatrick_l3_notes: e.target.value })}
                                                            />
                                                        </div>
                                                        <div className="col-md-6">
                                                            <label className="form-label fw-semibold mb-1">Observasi L4 (Dampak ke Target / IKU Unit)</label>
                                                            <AutoResizeTextarea
                                                                minRows={2}
                                                                className="form-control form-control-sm bg-white"
                                                                placeholder="Contoh: Waktu penyelesaian telaah berkurang dan kualitas output kegiatan unit meningkat sesuai target IKU."
                                                                value={triwulanForm.kirkpatrick_l4_notes}
                                                                onChange={(e) => setTriwulanForm({ ...triwulanForm, kirkpatrick_l4_notes: e.target.value })}
                                                            />
                                                        </div>
                                                    </div>
                                                    <div className="mb-2">
                                                        <label className="form-label fw-semibold mb-1">Umpan Balik &amp; Tindak Lanjut Atasan</label>
                                                        <AutoResizeTextarea
                                                            minRows={2}
                                                            className="form-control form-control-sm bg-white"
                                                            placeholder="Rekomendasi penguatan lanjutan, penugasan proyek, atau pembinaan pada triwulan berikutnya..."
                                                            value={triwulanForm.supervisor_feedback}
                                                            onChange={(e) => setTriwulanForm({ ...triwulanForm, supervisor_feedback: e.target.value })}
                                                        />
                                                    </div>
                                                    <div className="text-end">
                                                        <button type="submit" className="btn btn-primary btn-sm" disabled={submitting}>
                                                            <i className="fas fa-save me-1"></i>{' '}
                                                            {isSelectedQuarterScored
                                                                ? `Simpan Update Evaluasi Triwulan ${triwulanForm.quarter} (L3–L4)`
                                                                : `Simpan Evaluasi Triwulan ${triwulanForm.quarter} (L3–L4)`}
                                                        </button>
                                                    </div>
                                                </form>
                                                    </>
                                                )}

                                                {(selectedIdp.quarterly_evaluations || []).length > 0 && (
                                                    <div className="table-responsive mt-3">
                                                        <table className="table table-sm table-bordered bg-white mb-0">
                                                            <thead className="table-light">
                                                                <tr>
                                                                    <th>Triwulan</th>
                                                                    <th>Skor L3 &amp; L4</th>
                                                                    <th>Catatan Atasan</th>
                                                                </tr>
                                                            </thead>
                                                            <tbody>
                                                                {selectedIdp.quarterly_evaluations.map((qe) => (
                                                                    <tr key={qe.id}>
                                                                        <td className="fw-semibold">{qe.quarter_display}</td>
                                                                        <td>
                                                                            <span className="badge bg-warning-subtle text-dark me-1">L3: {qe.kirkpatrick_l3_behavior_score || '-'}</span>
                                                                            <span className="badge bg-success-subtle text-success">L4: {qe.kirkpatrick_l4_impact_score || '-'}</span>
                                                                        </td>
                                                                        <td>{qe.supervisor_feedback || qe.kirkpatrick_l3_notes || '-'}</td>
                                                                    </tr>
                                                                ))}
                                                            </tbody>
                                                        </table>
                                                    </div>
                                                )}
                                            </div>
                                        )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
            <EvidencePreviewModal
                item={previewEvidenceItem}
                onClose={() => setPreviewEvidenceItem(null)}
            />
        </div>
    );
}

function SupervisorIDP() {
    const isCollapsed = useSidebarCollapse();
    return (
        <>
            <BaseHeader />
            <section className="dashboard-page modern-dashboard-page bg-light">
                <div className="container">
                    <Header />
                    <div className="row mt-0">
                        <Sidebar />
                        <div className={`col-lg-9 col-md-8 col-12 ${isCollapsed ? 'sidebar-collapsed-adapted' : ''}`}>
                            <SupervisorIDPPanel />
                        </div>
                    </div>
                </div>
            </section>
            <Footer />
        </>
    );
}

export default SupervisorIDP;
