import React, { useState, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import AdminHeader from '../partials/AdminHeader';
import Footer from '../partials/Footer';
import api from '../../utils/useAxios';
import Toast from '../plugin/Toast';
import { confirmAction, promptNumber } from '../../utils/confirmDialog';
import EvidencePreviewModal from '../../components/Common/EvidencePreviewModal';

const REVISION_TEMPLATES = [
    {
        id: 'jp_min',
        role: 'ALL',
        label: 'Target JP < 20 JP',
        text: 'Total target JP pada rencana pengembangan masih di bawah batas minimal 20 JP/tahun. Mohon tambahkan butir pembelajaran yang relevan.',
    },
    {
        id: 'diag_b',
        role: 'KK',
        label: 'Kurang Selaras Diagnosis B',
        text: 'Usulan kompetensi pada Bagian C belum sepenuhnya menjawab kesenjangan (gap) kompetensi pada Diagnosis Bagian B (1.1–5.3). Mohon sesuaikan butir rencana.',
    },
    {
        id: 'mix_70_20_10',
        role: 'KK',
        label: 'Komposisi 10:20:70',
        text: 'Komposisi metode belajar Formal, Social, dan Experiential belum berimbang. Mohon lengkapi pembelajaran Social (Coaching/Mentoring) atau Experiential di unit kerja.',
    },
    {
        id: 'output_spesifik',
        role: 'KK',
        label: 'Tujuan & Output Kurang Spesifik',
        text: 'Rumusan tujuan belajar dan output bukti pada beberapa butir masih terlalu umum. Mohon perjelas output terukur serta jadwal triwulannya.',
    },
    {
        id: 'iku_hcdp',
        role: 'CLO',
        label: 'Selaraskan IKU & HCDP',
        text: 'Mohon selaraskan prioritas dan level pelaksanaan butir IDP dengan target IKU unit kerja serta program prioritas HCDP instansi.',
    },
];

const EVIDENCE_REJECTION_TEMPLATES = [
    {
        id: 'comp_mismatch',
        label: 'Kompetensi Tidak Sesuai',
        text: 'Sertifikat/bukti yang diunggah belum sesuai dengan kompetensi dan tujuan pembelajaran pada butir rencana IDP.',
    },
    {
        id: 'no_jp',
        label: 'JP Tidak Tercantum',
        text: 'Dokumen sertifikat belum mencantumkan jumlah Jam Pelajaran (JP) atau durasi kegiatan secara jelas.',
    },
    {
        id: 'identity_mismatch',
        label: 'Identitas Tidak Cocok',
        text: 'Nama peserta atau identitas pada bukti/sertifikat tidak sesuai dengan data pegawai pengusul.',
    },
    {
        id: 'period_method',
        label: 'Periode / Metode Tidak Sesuai',
        text: 'Metode belajar atau tahun/periode pelaksanaan kegiatan tidak sesuai dengan siklus IDP tahun berjalan.',
    },
    {
        id: 'unreadable',
        label: 'Dokumen Tidak Terbaca',
        text: 'File bukti buram, terpotong, atau tidak terbaca dengan jelas. Mohon unggah ulang dokumen beresolusi baik.',
    },
];

const CORPU_VERIFY_GLOSSARY = [
    {
        term: 'Kelompok Keahlian (KK)',
        full: 'Tim Substansi & Fungsional Bidang',
        desc: 'Memverifikasi kesesuaian teknis usulan belajar, memvalidasi Level Pelaksanaan (Teknis/Operasional/Strategis), Prioritas, serta mengesahkan bukti RPL/eksternal.',
    },
    {
        term: 'CLO',
        full: 'Chief Learning Officer (PKSDM)',
        desc: 'Memberikan pengesahan akhir tingkat instansi agar IDP berstatus Disetujui CLO dan siap dituangkan ke Cascading SKP (Bagian D) pegawai.',
    },
    {
        term: 'Formulir 2',
        full: 'Rekapitulasi Kebutuhan & Verifikasi IDP',
        desc: 'Dokumen rekap seluruh usulan belajar pegawai beserta hasil telaah Kelompok Keahlian, Level Pelaksanaan, Prioritas, dan status verifikasi JP.',
    },
    {
        term: 'Level Pelaksanaan',
        full: 'Teknis / Operasional / Strategis',
        desc: 'Teknis = lingkup individu/subbagian; Operasional = lintas unit/biro; Strategis = berdampak kebijakan instansi/nasional.',
    },
    {
        term: 'Prioritas',
        full: 'Tinggi / Sedang / Rendah',
        desc: 'Urutan urgensi pemenuhan kompetensi berdasarkan kesenjangan (defisit SIMANTAP) dan sasaran kinerja/IKU unit kerja.',
    },
    {
        term: 'RPL & Bukti Eksternal',
        full: 'Rekognisi Pembelajaran Lampau',
        desc: 'Pengakuan sertifikat atau pembelajaran di luar LMS Setjen DPD RI yang dikonversi menjadi realisasi Jam Pelajaran (JP) resmi.',
    },
    {
        term: 'JP & Model 10-20-70',
        full: 'Jam Pelajaran (Min. 20 JP/Tahun)',
        desc: 'Kewajiban belajar ASN minimal 20 JP/tahun dengan komposisi Formal (10%: kursus/diklat), Social (20%: coaching/komunitas), dan Experiential (70%: magang/squad team).',
    },
    {
        term: 'Cascading SKP & SIMANTAP',
        full: 'Sasaran Kinerja Pegawai & Manajemen Talenta',
        desc: 'Penyelarasan rencana pengembangan kompetensi IDP dengan ekspektasi kinerja atasan (SKP) dan hasil pemetaan kompetensi (SIMANTAP).',
    },
];

const APPROVAL_STAGES = [
    { key: 'SUBMITTED_TO_SUPERVISOR', label: '1. Pengajuan Pegawai' },
    { key: 'VERIFIED_SUPERVISOR', label: '2. Persetujuan Atasan' },
    { key: 'VERIFIED_EXPERT_GROUP', label: '3. Kelompok Keahlian' },
    { key: 'APPROVED_CLO', label: '4. Pengesahan CLO' },
    { key: 'ACTIVE_SKP', label: '5. Aktif SKP' },
];

const LEVEL_LABELS = {
    TEKNIS: 'Teknis',
    OPERASIONAL: 'Operasional',
    STRATEGIS: 'Strategis',
};

function getRecommendedLevel(item) {
    if (item?.method === 'EXPERIENTIAL') {
        return { label: 'Operasional / Strategis', reason: 'Praktik kerja / proyek lintas unit' };
    }
    if (item?.method === 'SOCIAL') {
        return { label: 'Operasional', reason: 'Coaching / kolaborasi lintas tim' };
    }
    return { label: 'Teknis', reason: 'Kursus / diklat penguatan individu' };
}

function getRecommendedPriority(item) {
    const code = String(item?.relevance_code || '');
    const desc = String(item?.competency_description || '').toLowerCase();
    if (code === '4.1' || code === '4.2' || desc.includes('col')) {
        return { label: 'Tinggi', reason: 'Menutup gap SIMANTAP / prioritas SKJ' };
    }
    return { label: 'Sedang', reason: 'Penguatan kompetensi reguler unit' };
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

export function CorpuIDPVerificationPanel() {
    const [rekap, setRekap] = useState({ periods: [], idps: [], level_summary: [], priority_summary: [] });
    const [selectedPeriodId, setSelectedPeriodId] = useState('');
    const [statusFilter, setStatusFilter] = useState('');
    const [loading, setLoading] = useState(true);
    const [selectedIdp, setSelectedIdp] = useState(null);
    const [showGuide, setShowGuide] = useState(false);
    const [showGlossary, setShowGlossary] = useState(false);
    const [showContext, setShowContext] = useState(true);
    const [submitting, setSubmitting] = useState(false);
    const [idpSearch, setIdpSearch] = useState('');
    const [rumpunFilter, setRumpunFilter] = useState('');
    const [idpPage, setIdpPage] = useState(1);
    const [idpPageSize, setIdpPageSize] = useState(10);
    const [revisionModalIdp, setRevisionModalIdp] = useState(null);
    const [revisionNotes, setRevisionNotes] = useState('');
    const [previewEvidenceItem, setPreviewEvidenceItem] = useState(null);
    const [rejectEvidenceItem, setRejectEvidenceItem] = useState(null);
    const [rejectEvidenceNotes, setRejectEvidenceNotes] = useState('');
    const [selectedIdpIds, setSelectedIdpIds] = useState([]);
    const [deleteModal, setDeleteModal] = useState(null);
    const [deleteConfirmText, setDeleteConfirmText] = useState('');
    const [deletingIdps, setDeletingIdps] = useState(false);

    const loadRekap = useCallback(async (periodId = selectedPeriodId, st = statusFilter) => {
        setLoading(true);
        try {
            const params = new URLSearchParams();
            if (periodId) params.append('period_id', periodId);
            if (st) params.append('status', st);
            const res = await api.get(`corpu/idp/verification/rekap/?${params.toString()}`);
            const payload = res.data || {};
            setRekap(payload);
            if (!periodId && payload.selected_period_id) {
                setSelectedPeriodId(String(payload.selected_period_id));
            }
            const idpList = payload.idps || [];
            setSelectedIdp((prev) => {
                if (prev) {
                    const refreshed = idpList.find((x) => x.id === prev.id);
                    if (refreshed) return refreshed;
                }
                const actionable = idpList.find((x) => ['VERIFIED_SUPERVISOR', 'VERIFIED_EXPERT_GROUP'].includes(x.status));
                return actionable || idpList[0] || null;
            });
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memuat rekapitulasi IDP' });
        } finally {
            setLoading(false);
        }
    }, [selectedPeriodId, statusFilter]);

    useEffect(() => {
        loadRekap();
    }, []); // eslint-disable-line react-hooks/exhaustive-deps

    const handleUpdatePlanItem = async (itemId, payload) => {
        try {
            await api.patch(`corpu/idp/verification/plan-item/${itemId}/`, payload);
            Toast().fire({ icon: 'success', title: 'Butir rencana diperbarui' });
            loadRekap();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memperbarui butir rencana' });
        }
    };

    const handleVerifyAllItems = async (idp) => {
        const unverified = (idp?.plan_items || []).filter((it) => !it.is_verified);
        if (unverified.length === 0) {
            Toast().fire({ icon: 'info', title: 'Seluruh butir rencana sudah terverifikasi' });
            return;
        }
        const ok = await confirmAction({
            title: 'Verifikasi Semua Butir Rencana?',
            text: `Sebanyak ${unverified.length} butir rencana milik ${idp.user_detail?.full_name || 'pegawai'} akan ditandai Terverifikasi.`,
            confirmText: 'Ya, Verifikasi Semua',
            confirmButtonColor: '#0dcaf0',
        });
        if (!ok) return;
        setSubmitting(true);
        try {
            await Promise.all(
                unverified.map((it) => api.patch(`corpu/idp/verification/plan-item/${it.id}/`, { is_verified: true }))
            );
            Toast().fire({ icon: 'success', title: `${unverified.length} butir rencana ditandai Terverifikasi` });
            loadRekap();
        } catch {
            Toast().fire({ icon: 'error', title: 'Sebagian butir gagal diverifikasi' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleVerifyExpertGroup = async (idp) => {
        const ok = await confirmAction({
            title: 'Verifikasi oleh Kelompok Keahlian?',
            text: `IDP ${idp.user_detail?.full_name || 'pegawai'} akan ditandai Terverifikasi Kelompok Keahlian dan diteruskan ke CLO untuk pengesahan akhir.`,
            confirmText: 'Ya, Verifikasi KK',
            confirmButtonColor: '#0dcaf0',
        });
        if (!ok) return;
        setSubmitting(true);
        try {
            await api.post(`corpu/idp/verification/${idp.id}/verify-expert-group/`);
            Toast().fire({ icon: 'success', title: 'Diverifikasi oleh Kelompok Keahlian' });
            loadRekap();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal verifikasi Kelompok Keahlian' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleApproveCLO = async (idp) => {
        const ok = await confirmAction({
            title: 'Sahkan IDP oleh CLO?',
            text: `IDP ${idp.user_detail?.full_name || 'pegawai'} akan disahkan CLO dan siap dituangkan ke Cascading SKP (Bagian D) & Evaluasi Triwulanan.`,
            confirmText: 'Ya, Sahkan CLO',
            confirmButtonColor: '#198754',
        });
        if (!ok) return;
        setSubmitting(true);
        try {
            await api.post(`corpu/idp/verification/${idp.id}/approve-clo/`);
            Toast().fire({ icon: 'success', title: 'IDP disetujui CLO & siap Cascading SKP' });
            loadRekap();
        } catch (err) {
            Toast().fire({ icon: 'error', title: err?.response?.data?.error || 'Gagal persetujuan CLO' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleRequestRevision = (idp) => {
        setRevisionModalIdp(idp);
        setRevisionNotes('');
    };

    const handleSubmitRevision = async (e) => {
        e.preventDefault();
        if (!revisionModalIdp) return;
        const notes = revisionNotes.trim();
        if (!notes) {
            Toast().fire({ icon: 'warning', title: 'Catatan revisi wajib diisi.' });
            return;
        }
        setSubmitting(true);
        try {
            await api.post(`corpu/idp/verification/${revisionModalIdp.id}/request-revision/`, { notes });
            Toast().fire({ icon: 'info', title: 'IDP dikembalikan ke pegawai untuk revisi' });
            setRevisionModalIdp(null);
            setRevisionNotes('');
            setSelectedIdp(null);
            loadRekap();
        } catch (err) {
            Toast().fire({ icon: 'error', title: err?.response?.data?.error || 'Gagal mengembalikan IDP untuk revisi' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleAppendRevisionTemplate = (tplText) => {
        setRevisionNotes((prev) => {
            const trimmed = (prev || '').trim();
            if (!trimmed) return tplText;
            if (trimmed.includes(tplText)) return prev;
            return `${trimmed}\n- ${tplText}`;
        });
    };

    const handleVerifyEvidence = async (item, approved) => {
        if (!approved) {
            setRejectEvidenceNotes('');
            setRejectEvidenceItem(item);
            return;
        }
        const defaultJp = item.realized_jp || item.target_jp || 0;
        const inputJp = await promptNumber({
            title: 'Sahkan Realisasi JP',
            text: `Masukkan jumlah JP yang disahkan untuk "${item.competency_description}"`,
            defaultValue: defaultJp,
            confirmText: 'Sahkan JP',
        });
        if (inputJp === null) return;
        try {
            await api.post(`corpu/idp/verification/plan-item/${item.id}/verify-evidence/`, {
                evidence_verified: true,
                realized_jp: inputJp,
            });
            Toast().fire({ icon: 'success', title: 'Bukti belajar & JP disahkan' });
            setPreviewEvidenceItem(null);
            window.dispatchEvent(new Event('corpu-alerts-updated'));
            loadRekap();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memverifikasi bukti' });
        }
    };

    const handleAppendRejectTemplate = (tplText) => {
        setRejectEvidenceNotes((prev) => {
            const trimmed = (prev || '').trim();
            if (!trimmed) return tplText;
            if (trimmed.includes(tplText)) return prev;
            return `${trimmed}\n- ${tplText}`;
        });
    };

    const handleConfirmRejectEvidence = async (e) => {
        e.preventDefault();
        if (!rejectEvidenceItem) return;
        if (!rejectEvidenceNotes.trim()) {
            Toast().fire({ icon: 'warning', title: 'Pilih template atau tuliskan alasan penolakan terlebih dahulu.' });
            return;
        }
        setSubmitting(true);
        try {
            await api.post(`corpu/idp/verification/plan-item/${rejectEvidenceItem.id}/verify-evidence/`, {
                evidence_verified: false,
                realized_jp: 0,
                evidence_notes: rejectEvidenceNotes.trim(),
            });
            Toast().fire({ icon: 'success', title: 'Bukti ditolak & dikembalikan ke pegawai' });
            setRejectEvidenceItem(null);
            setRejectEvidenceNotes('');
            setPreviewEvidenceItem(null);
            window.dispatchEvent(new Event('corpu-alerts-updated'));
            loadRekap();
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal menolak bukti pembelajaran' });
        } finally {
            setSubmitting(false);
        }
    };

    const handleExportForm2 = async () => {
        try {
            const params = new URLSearchParams();
            if (selectedPeriodId) params.append('period_id', selectedPeriodId);
            if (rumpunFilter) params.append('rumpun', rumpunFilter);
            const qs = params.toString();
            const res = await api.get(`corpu/idp/verification/export-form2/${qs ? `?${qs}` : ''}`, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', 'Formulir_2_Rekap_IDP_Corpu.xlsx');
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal mengekspor Formulir 2' });
        }
    };

    const stageIdx = getStageIndex(selectedIdp?.status);
    const snap = selectedIdp?.profile_snapshot || {};
    const simantapReport = selectedIdp?.analysis_4_1_simantap_snapshot || snap.simantap_report || {};
    const simantapItems = Array.isArray(simantapReport.items) ? simantapReport.items : [];
    const simantapEvaluated = simantapReport.summary?.dinilai ?? simantapItems.length;
    const simantapMet = simantapReport.summary?.memenuhi ?? simantapItems.filter((x) => x.status === 'memenuhi').length;
    const simantapDeficits = simantapItems.filter((x) => x.status === 'defisit' || Number(x.gap) < 0);
    const totalTargetJp = (selectedIdp?.plan_items || []).reduce((acc, x) => acc + Number(x.target_jp || 0), 0);
    const verifiedItemsCount = (selectedIdp?.plan_items || []).filter((x) => x.is_verified).length;
    const totalItemsCount = (selectedIdp?.plan_items || []).length;
    const formalCount = (selectedIdp?.plan_items || []).filter((x) => x.method === 'FORMAL').length;
    const socialCount = (selectedIdp?.plan_items || []).filter((x) => x.method === 'SOCIAL').length;
    const experientialCount = (selectedIdp?.plan_items || []).filter((x) => x.method === 'EXPERIENTIAL').length;
    const isBalanced102070 = formalCount > 0 && (socialCount > 0 || experientialCount > 0);
    const saBagB = selectedIdp?.analysis_4_2_self_assessment || {};
    const bagianBPilarsCount = selectedIdp ? [
        Boolean((selectedIdp.analysis_1_1_org_learning || '').trim() || (selectedIdp.analysis_1_2_hcdp_ref || '').trim()),
        Boolean((selectedIdp.analysis_2_1_strategic_goal || '').trim() || (selectedIdp.analysis_2_2_program_goal || '').trim() || (selectedIdp.analysis_2_3_activity_goal || '').trim()),
        Boolean((selectedIdp.analysis_3_1_current_skp || '').trim() || (selectedIdp.analysis_3_2_last_eval || '').trim()),
        Boolean(simantapEvaluated > 0 || (saBagB.manajerial || '').trim() || (saBagB.soskul || '').trim() || (saBagB.teknis || '').trim()),
        Boolean((selectedIdp.analysis_5_1_career_overview || '').trim() || (selectedIdp.analysis_5_2_talent_info || '').trim() || (selectedIdp.analysis_5_3_career_comp_need || '').trim()),
    ].filter(Boolean).length : 0;
    const isJpCompliant = totalTargetJp >= 20;
    const isPostApproval = ['APPROVED_CLO', 'ACTIVE_SKP'].includes(selectedIdp?.status);

    const roleScope = rekap.user_role_scope || { can_verify_kk: true, can_approve_clo: true };
    const canDeleteIdp = Boolean(roleScope.can_delete_idp);
    const isKkEditable = selectedIdp?.status === 'VERIFIED_SUPERVISOR' && Boolean(roleScope.can_verify_kk);
    const allItemsVerified = totalItemsCount > 0 && verifiedItemsCount === totalItemsCount;
    const jobGroups = rekap.job_groups || [];

    const allIdps = rekap.idps || [];
    const filteredIdps = allIdps.filter((item) => {
        if (rumpunFilter && (item.job_group || '') !== rumpunFilter) return false;
        if (!idpSearch.trim()) return true;
        const q = idpSearch.trim().toLowerCase();
        return (
            (item.user_detail?.full_name || '').toLowerCase().includes(q) ||
            (item.user_detail?.nip || '').toLowerCase().includes(q) ||
            (item.organization_unit_name || '').toLowerCase().includes(q) ||
            (item.job_group || '').toLowerCase().includes(q)
        );
    });
    const totalIdpPages = Math.max(1, Math.ceil(filteredIdps.length / idpPageSize));
    const safeIdpPage = Math.min(idpPage, totalIdpPages);
    const paginatedIdps = filteredIdps.slice((safeIdpPage - 1) * idpPageSize, safeIdpPage * idpPageSize);

    const countMenungguKK = allIdps.filter((x) => x.status === 'VERIFIED_SUPERVISOR').length;
    const countMenungguCLO = allIdps.filter((x) => x.status === 'VERIFIED_EXPERT_GROUP').length;
    const countDisetujui = allIdps.filter((x) => ['APPROVED_CLO', 'ACTIVE_SKP'].includes(x.status)).length;

    return (
        <div>
            <div className="d-flex flex-wrap justify-content-between align-items-end gap-2 mb-3">
                <div>
                    <h5 className="fw-bold mb-0">
                        <i className="fas fa-clipboard-check text-primary me-2"></i>
                        Verifikasi &amp; Rekapitulasi IDP (Formulir 2)
                    </h5>
                    <p className="text-muted small mb-0">
                        Telaah substansi, level pelaksanaan, prioritas, bukti RPL, dan pengesahan SKP oleh Kelompok Keahlian &amp; CLO.
                    </p>
                    <div className="d-flex flex-wrap gap-1 mt-1">
                        <span className="badge bg-light text-dark border" style={{ fontSize: '0.7rem' }}>
                            Peran Aktif:{' '}
                            {roleScope.is_super_admin
                                ? 'Super Admin (KK & CLO)'
                                : roleScope.can_verify_kk && roleScope.can_approve_clo
                                ? 'Kelompok Keahlian & CLO'
                                : roleScope.can_verify_kk
                                ? 'Kelompok Keahlian (KK)'
                                : roleScope.can_approve_clo
                                ? 'Chief Learning Officer (CLO)'
                                : 'Pemantau'}
                        </span>
                        {(roleScope.kk_expertise_fields || []).map((ef) => (
                            <span key={ef} className="badge bg-info-subtle text-dark" style={{ fontSize: '0.7rem' }}>
                                Rumpun Binaan: {ef}
                            </span>
                        ))}
                    </div>
                </div>
                <div className="d-flex flex-wrap gap-2 align-items-end ms-auto justify-content-end">
                    <div>
                        <label className="form-label small fw-semibold mb-1">1. Siklus IDP</label>
                        <select
                            className="form-select form-select-sm"
                            style={{ minWidth: '240px', width: 'auto' }}
                            value={selectedPeriodId}
                            onChange={(e) => {
                                setSelectedPeriodId(e.target.value);
                                loadRekap(e.target.value, statusFilter);
                            }}
                        >
                            {(rekap.periods || []).map((p) => (
                                <option key={p.id} value={p.id}>{p.title}</option>
                            ))}
                        </select>
                    </div>
                    <div>
                        <label className="form-label small fw-semibold mb-1">2. Filter Status</label>
                        <select
                            className="form-select form-select-sm"
                            style={{ minWidth: '220px', width: 'auto' }}
                            value={statusFilter}
                            onChange={(e) => {
                                setStatusFilter(e.target.value);
                                loadRekap(selectedPeriodId, e.target.value);
                            }}
                        >
                            <option value="">Semua Status IDP</option>
                            {canDeleteIdp && (
                                <>
                                    <option value="DRAFT">Draf Diagnosis &amp; Usulan</option>
                                    <option value="SUBMITTED_TO_SUPERVISOR">Menunggu Dialog Kinerja Atasan</option>
                                    <option value="PERFORMANCE_DIALOG">Dalam Proses Dialog Kinerja</option>
                                    <option value="REVISION_REQUESTED">Perlu Revisi Pegawai</option>
                                </>
                            )}
                            <option value="VERIFIED_SUPERVISOR">Menunggu Kelompok Keahlian</option>
                            <option value="VERIFIED_EXPERT_GROUP">Menunggu CLO</option>
                            <option value="APPROVED_CLO">Disetujui CLO</option>
                            <option value="ACTIVE_SKP">Aktif di SKP</option>
                        </select>
                    </div>
                    <button
                        className="btn btn-outline-success btn-sm"
                        onClick={handleExportForm2}
                        title="Unduh rekapitulasi resmi Formulir 2 IDP ASN dalam format Excel (.xlsx)"
                    >
                        <i className="fas fa-file-excel me-1"></i> Ekspor Formulir 2 (.xlsx)
                    </button>
                </div>
            </div>

            {/* Panduan Peran Kelompok Keahlian & CLO */}
            <div className="alert alert-primary bg-primary-subtle border-primary-subtle py-2 px-3 mb-3 small text-dark">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <div className="fw-bold">
                        <i className="fas fa-route text-primary me-1"></i>
                        Panduan Telaah Kelompok Keahlian &amp; CLO (2 Tahap Pengesahan)
                    </div>
                    <div className="d-flex flex-wrap gap-1">
                        <button
                            type="button"
                            className="btn btn-outline-info btn-sm py-0 px-2 text-dark"
                            style={{ fontSize: '0.72rem' }}
                            onClick={() => setShowGlossary((prev) => !prev)}
                        >
                            <i className="fas fa-book-open me-1"></i>
                            {showGlossary ? 'Sembunyikan Kamus Istilah' : 'Kamus Singkatan & Istilah (8)'}
                        </button>
                        <button
                            type="button"
                            className="btn btn-outline-primary btn-sm py-0 px-2"
                            style={{ fontSize: '0.72rem' }}
                            onClick={() => setShowGuide((prev) => !prev)}
                        >
                            <i className="fas fa-info-circle me-1"></i>
                            {showGuide ? 'Sembunyikan Panduan' : 'Lihat Panduan Telaah'}
                        </button>
                    </div>
                </div>
                {showGuide && (
                    <div className="row g-2 mt-2 pt-2 border-top border-primary-subtle" style={{ fontSize: '0.74rem' }}>
                        <div className="col-md-4">
                            <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                <div className="fw-bold text-primary">1. Telaah Kelompok Keahlian (Disetujui Atasan)</div>
                                <div className="text-muted">Periksa kesesuaian kompetensi dengan diagnosis Bagian B, sesuaikan <em>Level Pelaksanaan</em> &amp; <em>Prioritas</em>, centang verifikasi tiap butir, lalu klik <strong>Verifikasi Kelompok Keahlian</strong>.</div>
                            </div>
                        </div>
                        <div className="col-md-4">
                            <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                <div className="fw-bold text-success">2. Pengesahan CLO (Terverifikasi KK)</div>
                                <div className="text-muted">Tinjau kelengkapan <strong>Target Total JP (≥ 20 JP)</strong> &amp; komposisi rencana belajar, lalu klik <strong>Setujui CLO</strong> agar pegawai dapat mencetak Formulir 1 &amp; mengaktifkan Cascading SKP (Bagian D–E).</div>
                            </div>
                        </div>
                        <div className="col-md-4">
                            <div className="bg-white bg-opacity-75 rounded p-2 border border-primary-subtle h-100">
                                <div className="fw-bold text-info">3. Pasca-CLO: Verifikasi Bukti RPL &amp; JP</div>
                                <div className="text-muted">Setelah IDP disahkan CLO, pegawai dapat mengunggah <strong>Bukti Eksternal / RPL</strong>. Kolom bukti akan terbuka otomatis untuk mengesahkan <strong>Realisasi JP</strong> pegawai.</div>
                            </div>
                        </div>
                    </div>
                )}
                {showGlossary && (
                    <div className="row g-1 mt-2 pt-2 border-top border-primary-subtle" style={{ fontSize: '0.72rem' }}>
                        {CORPU_VERIFY_GLOSSARY.map((item) => (
                            <div key={item.term} className="col-md-6 col-xl-3">
                                <div className="bg-white rounded px-2 py-2 border border-primary-subtle h-100">
                                    <div><span className="fw-bold text-primary">{item.term}</span></div>
                                    <div className="text-dark fw-semibold" style={{ fontSize: '0.69rem' }}>{item.full}</div>
                                    <div className="text-muted mt-1">{item.desc}</div>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* Ringkasan Status (Klik untuk Filter) & Rekap Level/Prioritas */}
            <div className="row g-2 mb-3">
                <div className="col-6 col-md-3">
                    <div
                        className={`card border-0 shadow-sm h-100 ${statusFilter === '' ? 'border border-primary bg-primary-subtle' : ''}`}
                        style={{ cursor: 'pointer' }}
                        onClick={() => {
                            setIdpPage(1);
                            setStatusFilter('');
                            loadRekap(selectedPeriodId, '');
                        }}
                    >
                        <div className="card-body py-2 px-3">
                            <div className="small text-muted">Total Dokumen IDP</div>
                            <div className="h5 fw-bold mb-0">{allIdps.length}</div>
                        </div>
                    </div>
                </div>
                <div className="col-6 col-md-3">
                    <div
                        className={`card border-0 shadow-sm h-100 ${statusFilter === 'VERIFIED_SUPERVISOR' ? 'border border-info bg-info-subtle' : ''}`}
                        style={{ cursor: 'pointer' }}
                        onClick={() => {
                            const next = statusFilter === 'VERIFIED_SUPERVISOR' ? '' : 'VERIFIED_SUPERVISOR';
                            setIdpPage(1);
                            setStatusFilter(next);
                            loadRekap(selectedPeriodId, next);
                        }}
                    >
                        <div className="card-body py-2 px-3">
                            <div className="small text-muted">Menunggu Kelompok Keahlian</div>
                            <div className="h5 fw-bold text-info mb-0">{countMenungguKK}</div>
                        </div>
                    </div>
                </div>
                <div className="col-6 col-md-3">
                    <div
                        className={`card border-0 shadow-sm h-100 ${statusFilter === 'VERIFIED_EXPERT_GROUP' ? 'border border-warning bg-warning-subtle' : ''}`}
                        style={{ cursor: 'pointer' }}
                        onClick={() => {
                            const next = statusFilter === 'VERIFIED_EXPERT_GROUP' ? '' : 'VERIFIED_EXPERT_GROUP';
                            setIdpPage(1);
                            setStatusFilter(next);
                            loadRekap(selectedPeriodId, next);
                        }}
                    >
                        <div className="card-body py-2 px-3">
                            <div className="small text-muted">Menunggu Pengesahan CLO</div>
                            <div className="h5 fw-bold text-warning mb-0">{countMenungguCLO}</div>
                        </div>
                    </div>
                </div>
                <div className="col-6 col-md-3">
                    <div
                        className={`card border-0 shadow-sm h-100 ${statusFilter === 'APPROVED_CLO' ? 'border border-success bg-success-subtle' : ''}`}
                        style={{ cursor: 'pointer' }}
                        onClick={() => {
                            const next = statusFilter === 'APPROVED_CLO' ? '' : 'APPROVED_CLO';
                            setIdpPage(1);
                            setStatusFilter(next);
                            loadRekap(selectedPeriodId, next);
                        }}
                    >
                        <div className="card-body py-2 px-3">
                            <div className="small text-muted">Disetujui CLO / Aktif SKP</div>
                            <div className="h5 fw-bold text-success mb-0">{countDisetujui}</div>
                        </div>
                    </div>
                </div>
                <div className="col-md-6">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body py-2 px-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
                            <span className="small text-muted fw-semibold">Rekap Level Pelaksanaan:</span>
                            <div className="d-flex flex-wrap gap-1">
                                {(rekap.level_summary || []).length === 0 ? (
                                    <span className="small text-muted">-</span>
                                ) : (rekap.level_summary || []).map((lv) => (
                                    <span key={lv.proposed_level} className="badge bg-info-subtle text-info">
                                        {lv.proposed_level}: {lv.total}
                                    </span>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
                <div className="col-md-6">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body py-2 px-3 d-flex flex-wrap align-items-center justify-content-between gap-2">
                            <span className="small text-muted fw-semibold">Rekap Prioritas Kebutuhan:</span>
                            <div className="d-flex flex-wrap gap-1">
                                {(rekap.priority_summary || []).length === 0 ? (
                                    <span className="small text-muted">-</span>
                                ) : (rekap.priority_summary || []).map((pr) => (
                                    <span key={pr.priority} className="badge bg-warning-subtle text-dark">
                                        {pr.priority}: {pr.total}
                                    </span>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            <div className="row g-3">
                <div className="col-lg-4">
                    <div className="card border-0 shadow-sm">
                        <div className="card-header bg-white">
                            <div className="fw-semibold mb-2">
                                Daftar Pengajuan IDP Pegawai ({filteredIdps.length})
                            </div>
                            <div className="d-flex flex-column gap-1">
                                <input
                                    type="search"
                                    className="form-control form-control-sm"
                                    placeholder="Cari nama, NIP, atau unit..."
                                    value={idpSearch}
                                    onChange={(e) => {
                                        setIdpPage(1);
                                        setIdpSearch(e.target.value);
                                    }}
                                />
                                {jobGroups.length > 0 && (
                                    <select
                                        className="form-select form-select-sm"
                                        value={rumpunFilter}
                                        onChange={(e) => {
                                            setIdpPage(1);
                                            setRumpunFilter(e.target.value);
                                        }}
                                    >
                                        <option value="">-- Semua Rumpun Kepakaran --</option>
                                        {jobGroups.map((jg) => (
                                            <option key={jg} value={jg}>{jg}</option>
                                        ))}
                                    </select>
                                )}
                                {canDeleteIdp && paginatedIdps.length > 0 && (
                                    <div className="d-flex align-items-center justify-content-between gap-2 pt-1 mt-1 border-top">
                                        <label className="form-check-label small d-flex align-items-center gap-1 mb-0" style={{ cursor: 'pointer' }}>
                                            <input
                                                type="checkbox"
                                                className="form-check-input mt-0"
                                                checked={paginatedIdps.every((x) => selectedIdpIds.includes(x.id))}
                                                onChange={(e) => {
                                                    const pageIds = paginatedIdps.map((x) => x.id);
                                                    if (e.target.checked) {
                                                        setSelectedIdpIds((prev) => Array.from(new Set([...prev, ...pageIds])));
                                                    } else {
                                                        setSelectedIdpIds((prev) => prev.filter((id) => !pageIds.includes(id)));
                                                    }
                                                }}
                                            />
                                            <span>Pilih Semua ({selectedIdpIds.length})</span>
                                        </label>
                                        <button
                                            type="button"
                                            className="btn btn-outline-danger btn-sm py-0 px-2"
                                            style={{ fontSize: '0.7rem' }}
                                            disabled={selectedIdpIds.length === 0}
                                            onClick={() => {
                                                const items = allIdps.filter((x) => selectedIdpIds.includes(x.id));
                                                if (items.length === 0) return;
                                                setDeleteConfirmText('');
                                                setDeleteModal({ items });
                                            }}
                                        >
                                            <i className="fas fa-trash-alt me-1"></i>
                                            Hapus Terpilih ({selectedIdpIds.length})
                                        </button>
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className="list-group list-group-flush" style={{ maxHeight: '520px', overflowY: 'auto', overflowX: 'hidden' }}>
                            {loading ? (
                                <div className="p-4 text-center small">Memuat data...</div>
                            ) : paginatedIdps.length === 0 ? (
                                <div className="p-4 text-center text-muted small">Belum ada IDP pada filter ini.</div>
                            ) : paginatedIdps.map((item, idx) => {
                                const isActive = selectedIdp?.id === item.id;
                                const isPendingAction = ['VERIFIED_SUPERVISOR', 'VERIFIED_EXPERT_GROUP'].includes(item.status);
                                const globalNo = ((safeIdpPage - 1) * idpPageSize) + idx + 1;
                                const isChecked = selectedIdpIds.includes(item.id);
                                return (
                                    <div
                                        key={item.id}
                                        role="button"
                                        tabIndex={0}
                                        className={`list-group-item list-group-item-action text-start ${isActive ? 'active' : ''}`}
                                        style={{ width: '100%', boxSizing: 'border-box', cursor: 'pointer' }}
                                        onClick={() => setSelectedIdp(item)}
                                        onKeyDown={(e) => {
                                            if (e.key === 'Enter' || e.key === ' ') setSelectedIdp(item);
                                        }}
                                    >
                                        <div className="d-flex flex-wrap justify-content-between align-items-start gap-1">
                                            <strong className="small text-truncate d-flex align-items-center gap-1" style={{ maxWidth: '72%' }}>
                                                {canDeleteIdp && (
                                                    <input
                                                        type="checkbox"
                                                        className="form-check-input mt-0 me-1 flex-shrink-0"
                                                        checked={isChecked}
                                                        onClick={(e) => e.stopPropagation()}
                                                        onChange={(e) => {
                                                            if (e.target.checked) {
                                                                setSelectedIdpIds((prev) => Array.from(new Set([...prev, item.id])));
                                                            } else {
                                                                setSelectedIdpIds((prev) => prev.filter((id) => id !== item.id));
                                                            }
                                                        }}
                                                    />
                                                )}
                                                <span className={`me-1 ${isActive ? 'opacity-75' : 'text-muted'}`}>#{globalNo}</span>
                                                <span className="text-truncate">{item.user_detail?.full_name}</span>
                                            </strong>
                                            <div className="d-flex align-items-center gap-1 flex-shrink-0">
                                                <span className={`badge ${isActive ? 'bg-light text-dark' : isPendingAction ? 'bg-warning text-dark' : 'bg-primary'}`}>
                                                    {item.status_display}
                                                </span>
                                                {canDeleteIdp && (
                                                    <button
                                                        type="button"
                                                        className={`btn btn-sm py-0 px-1 ${isActive ? 'btn-outline-light' : 'btn-outline-danger'}`}
                                                        style={{ fontSize: '0.66rem' }}
                                                        title="Hapus / Reset IDP Pegawai ini dari awal"
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            setDeleteConfirmText('');
                                                            setDeleteModal({ items: [item] });
                                                        }}
                                                    >
                                                        <i className="fas fa-trash"></i>
                                                    </button>
                                                )}
                                            </div>
                                        </div>
                                        <div className="small opacity-75 text-truncate">
                                            {item.organization_unit_name || '-'} • {item.plan_items?.length || 0} Butir • {(item.plan_items || []).reduce((acc, x) => acc + Number(x.target_jp || 0), 0)} JP
                                        </div>
                                        {item.job_group && (
                                            <div className={`text-truncate mt-1 ${isActive ? 'opacity-75' : 'text-primary'}`} style={{ fontSize: '0.68rem' }}>
                                                <i className="fas fa-layer-group me-1"></i>{item.job_group}
                                            </div>
                                        )}
                                    </div>
                                );
                            })}
                        </div>
                        {filteredIdps.length > 0 && (
                            <div className="card-footer bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                <div className="d-flex flex-wrap align-items-center gap-2">
                                    <span className="text-muted">Hal. {safeIdpPage}/{totalIdpPages} ({filteredIdps.length})</span>
                                    <div className="d-flex align-items-center gap-1">
                                        <span className="text-muted">Baris:</span>
                                        <select
                                            className="form-select form-select-sm py-0"
                                            style={{ width: 'auto', fontSize: '0.75rem' }}
                                            value={idpPageSize}
                                            onChange={(e) => {
                                                setIdpPage(1);
                                                setIdpPageSize(Number(e.target.value));
                                            }}
                                        >
                                            {[10, 20, 50, 100].map((sz) => (
                                                <option key={sz} value={sz}>{sz}</option>
                                            ))}
                                        </select>
                                    </div>
                                </div>
                                <div className="d-flex justify-content-between align-items-center gap-2 w-100 mt-1">
                                    <button
                                        type="button"
                                        className="btn btn-outline-secondary btn-sm"
                                        disabled={safeIdpPage <= 1}
                                        onClick={() => setIdpPage((p) => Math.max(1, p - 1))}
                                    >
                                        <i className="fas fa-chevron-left me-1"></i>Sebelumnya
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-outline-secondary btn-sm ms-auto"
                                        disabled={safeIdpPage >= totalIdpPages}
                                        onClick={() => setIdpPage((p) => p + 1)}
                                    >
                                        Berikutnya<i className="fas fa-chevron-right ms-1"></i>
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                <div className="col-lg-8">
                    {!selectedIdp ? (
                        <div className="card border-0 shadow-sm p-5 text-center text-muted small">
                            Pilih salah satu IDP di sebelah kiri untuk melakukan verifikasi Kelompok Keahlian dan persetujuan CLO.
                        </div>
                    ) : (
                        <div className="card border-0 shadow-sm">
                            <div className="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
                                <div>
                                    <div className="fw-bold">{selectedIdp.user_detail?.full_name}</div>
                                    <div className="small text-muted">
                                        NIP: {selectedIdp.user_detail?.nip || '-'} | {selectedIdp.organization_unit_name || '-'}
                                    </div>
                                    <div className="d-flex flex-wrap gap-1 mt-1">
                                        {selectedIdp.job_group && (
                                            <span className="badge bg-primary-subtle text-primary border border-primary-subtle">
                                                <i className="fas fa-layer-group me-1"></i>{selectedIdp.job_group}
                                            </span>
                                        )}
                                        <span className={`badge ${isJpCompliant ? 'bg-success-subtle text-success' : 'bg-warning-subtle text-dark'}`}>
                                            {isJpCompliant ? `Memenuhi ≥ 20 JP (${totalTargetJp} JP)` : `Target JP: ${totalTargetJp} / 20 JP`}
                                        </span>
                                        <span className={`badge ${isBalanced102070 ? 'bg-success-subtle text-success' : 'bg-warning-subtle text-dark'}`} title="Komposisi Model Belajar 10-20-70">
                                            10–20–70: F:{formalCount} • S:{socialCount} • E:{experientialCount}
                                        </span>
                                        <span className={`badge ${bagianBPilarsCount >= 4 ? 'bg-info-subtle text-info-emphasis' : 'bg-secondary-subtle text-dark'}`}>
                                            Bagian B: {bagianBPilarsCount}/5 Pilar
                                        </span>
                                        <span className={`badge ${simantapDeficits.length > 0 ? 'bg-warning-subtle text-dark' : simantapEvaluated > 0 ? 'bg-success-subtle text-success' : 'bg-light text-muted border'}`}>
                                            {simantapEvaluated > 0
                                                ? `SIMANTAP: ${simantapMet}/${simantapEvaluated}${simantapDeficits.length > 0 ? ` (${simantapDeficits.length} Defisit)` : ''}`
                                                : 'SIMANTAP: Belum tersinkron'}
                                        </span>
                                        <span className={`badge ${allItemsVerified ? 'bg-info-subtle text-dark' : 'bg-secondary-subtle text-dark'}`}>
                                            {verifiedItemsCount} / {totalItemsCount} Butir Terverifikasi
                                        </span>
                                    </div>
                                </div>
                                <div className="d-flex flex-wrap gap-2 align-items-center ms-auto justify-content-end">
                                    {canDeleteIdp && selectedIdp.status !== 'DRAFT' && (
                                        <button
                                            type="button"
                                            className="btn btn-outline-secondary btn-sm"
                                            disabled={submitting}
                                            title="Kembalikan status IDP ke Draf tanpa menghapus butir rencana belajar"
                                            onClick={async () => {
                                                const ok = await confirmAction({
                                                    title: `Kembalikan IDP ${selectedIdp.user_detail?.full_name} ke Draf?`,
                                                    text: `Seluruh ${selectedIdp.plan_items?.length || 0} butir rencana belajar tetap dipertahankan, namun status persetujuan akan dibuka kembali menjadi Draf agar pegawai dapat menyunting dan mengajukan ulang.`,
                                                    confirmText: 'Ya, Kembalikan ke Draf',
                                                });
                                                if (!ok) return;
                                                setSubmitting(true);
                                                try {
                                                    await api.post(`corpu/idp/verification/${selectedIdp.id}/reset-to-draft/`);
                                                    Toast().fire({
                                                        icon: 'success',
                                                        title: `IDP ${selectedIdp.user_detail?.full_name} dikembalikan ke Draf (butir tetap aman).`,
                                                    });
                                                    loadRekap(selectedPeriodId, statusFilter);
                                                } catch (err) {
                                                    Toast().fire({
                                                        icon: 'error',
                                                        title: err?.response?.data?.error || 'Gagal mengembalikan IDP ke Draf',
                                                    });
                                                } finally {
                                                    setSubmitting(false);
                                                }
                                            }}
                                        >
                                            <i className="fas fa-history me-1"></i> Kembalikan ke Draft
                                        </button>
                                    )}
                                    {canDeleteIdp && (
                                        <button
                                            type="button"
                                            className="btn btn-outline-danger btn-sm"
                                            disabled={submitting}
                                            title="Hapus permanen IDP siklus ini agar pegawai mulai dari awal"
                                            onClick={() => {
                                                setDeleteConfirmText('');
                                                setDeleteModal({ items: [selectedIdp] });
                                            }}
                                        >
                                            <i className="fas fa-trash-alt me-1"></i> Hapus IDP
                                        </button>
                                    )}
                                    {((selectedIdp.status === 'VERIFIED_SUPERVISOR' && roleScope.can_verify_kk) ||
                                        (selectedIdp.status === 'VERIFIED_EXPERT_GROUP' && roleScope.can_approve_clo)) && (
                                        <button
                                            type="button"
                                            className="btn btn-outline-warning btn-sm text-dark"
                                            disabled={submitting}
                                            onClick={() => handleRequestRevision(selectedIdp)}
                                        >
                                            <i className="fas fa-undo me-1"></i> Minta Revisi
                                        </button>
                                    )}
                                    {roleScope.can_verify_kk ? (
                                        <button
                                            type="button"
                                            className={`btn btn-sm ${selectedIdp.status === 'VERIFIED_SUPERVISOR' ? (allItemsVerified ? 'btn-info text-dark fw-semibold' : 'btn-outline-secondary') : 'btn-outline-info'}`}
                                            disabled={submitting || selectedIdp.status !== 'VERIFIED_SUPERVISOR' || !allItemsVerified}
                                            title={
                                                selectedIdp.status !== 'VERIFIED_SUPERVISOR'
                                                    ? 'Sudah melewati tahap verifikasi Kelompok Keahlian'
                                                    : !allItemsVerified
                                                        ? `Verifikasi semua butir terlebih dahulu (${verifiedItemsCount}/${totalItemsCount})`
                                                        : 'Sahkan telaah Kelompok Keahlian dan teruskan ke CLO'
                                            }
                                            onClick={() => handleVerifyExpertGroup(selectedIdp)}
                                        >
                                            <i className="fas fa-user-check me-1"></i>
                                            {['VERIFIED_EXPERT_GROUP', 'APPROVED_CLO', 'ACTIVE_SKP'].includes(selectedIdp.status)
                                                ? 'Sudah Diverifikasi KK'
                                                : !allItemsVerified
                                                    ? `Verifikasi KK (${verifiedItemsCount}/${totalItemsCount})`
                                                    : 'Verifikasi Kelompok Keahlian'}
                                        </button>
                                    ) : (
                                        <span className="badge bg-light text-muted border" title="Wewenang Kelompok Keahlian">
                                            {selectedIdp.status === 'VERIFIED_SUPERVISOR' ? 'Menunggu Verifikasi KK' : 'Sudah Diverifikasi KK'}
                                        </span>
                                    )}
                                    {roleScope.can_approve_clo ? (
                                        <button
                                            type="button"
                                            className={`btn btn-sm ${selectedIdp.status === 'VERIFIED_EXPERT_GROUP' ? 'btn-success fw-semibold' : 'btn-outline-success'}`}
                                            disabled={submitting || selectedIdp.status !== 'VERIFIED_EXPERT_GROUP'}
                                            onClick={() => handleApproveCLO(selectedIdp)}
                                        >
                                            <i className="fas fa-stamp me-1"></i>
                                            {['APPROVED_CLO', 'ACTIVE_SKP'].includes(selectedIdp.status)
                                                ? 'Sudah Disahkan CLO'
                                                : 'Setujui CLO'}
                                        </button>
                                    ) : (
                                        <span className="badge bg-light text-muted border" title="Pengesahan akhir khusus CLO">
                                            {['APPROVED_CLO', 'ACTIVE_SKP'].includes(selectedIdp.status) ? 'Sudah Disahkan CLO' : 'Pengesahan Khusus CLO'}
                                        </span>
                                    )}
                                </div>
                            </div>

                            <div className="card-body small">
                                {/* Posisi Alur */}
                                <div className="d-flex flex-wrap align-items-center gap-1 mb-3 p-2 rounded bg-light border" style={{ fontSize: '0.72rem' }}>
                                    <span className="fw-semibold text-muted me-1">Posisi Alur:</span>
                                    {APPROVAL_STAGES.map((st, idx) => {
                                        const done = stageIdx > idx;
                                        const current = stageIdx === idx;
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

                                {/* Banner Checklist Tugas Sesuai Tahap Alur */}
                                {selectedIdp.status === 'VERIFIED_SUPERVISOR' && (
                                    <div className="alert alert-info py-2 px-3 mb-3 d-flex flex-wrap justify-content-between align-items-center gap-2" style={{ fontSize: '0.76rem' }}>
                                        <div className="flex-grow-1" style={{ minWidth: '240px' }}>
                                            <strong className="text-dark">
                                                <i className="fas fa-tasks text-primary me-1"></i>
                                                Checklist Tugas Kelompok Keahlian:
                                            </strong>{' '}
                                            <span className="text-dark">
                                                (1) Cek konteks Bagian B &amp; Catatan Atasan → (2) Sesuaikan Level &amp; Prioritas tiap butir → (3) Verifikasi seluruh butir ({verifiedItemsCount}/{totalItemsCount}) → (4) Klik <strong>Verifikasi Kelompok Keahlian</strong>.
                                            </span>
                                        </div>
                                        {verifiedItemsCount < totalItemsCount && roleScope.can_verify_kk && (
                                            <button
                                                type="button"
                                                className="btn btn-primary btn-sm py-1 px-2 ms-auto flex-shrink-0"
                                                style={{ fontSize: '0.72rem' }}
                                                disabled={submitting}
                                                onClick={() => handleVerifyAllItems(selectedIdp)}
                                            >
                                                <i className="fas fa-check-double me-1"></i>Verifikasi Semua Butir
                                            </button>
                                        )}
                                    </div>
                                )}
                                {selectedIdp.status === 'VERIFIED_EXPERT_GROUP' && (
                                    <div className="alert alert-success py-2 px-3 mb-3" style={{ fontSize: '0.76rem' }}>
                                        <strong>
                                            <i className="fas fa-stamp me-1"></i>
                                            Checklist Tugas CLO (Pengesahan Akhir):
                                        </strong>{' '}
                                        Kelompok Keahlian telah memverifikasi butir rencana. Tinjau kelengkapan Target Total JP ({totalTargetJp} JP) &amp; komposisi metode belajar, lalu klik <strong>Setujui CLO</strong> di kanan atas agar pegawai dapat mengunggah bukti RPL serta melanjutkan ke Cascading SKP (Bagian D–E).
                                    </div>
                                )}
                                {isPostApproval && (
                                    <div className="alert alert-success py-2 px-3 mb-3" style={{ fontSize: '0.76rem' }}>
                                        <strong>
                                            <i className="fas fa-check-circle me-1"></i>
                                            Tahap Pelaksanaan (Disahkan CLO):
                                        </strong>{' '}
                                        IDP telah disahkan CLO. Gunakan kolom <strong>Bukti Eksternal / RPL &amp; Realisasi JP</strong> di bawah untuk memverifikasi sertifikat/bukti belajar yang diunggah pegawai.
                                    </div>
                                )}

                                {/* Konteks Pegawai: SIMANTAP, Diagnosis Bagian B & Dialog Atasan */}
                                <div className="border rounded mb-3 bg-light">
                                    <button
                                        type="button"
                                        className="btn btn-sm w-100 d-flex justify-content-between align-items-center px-3 py-2 text-start fw-semibold text-dark"
                                        onClick={() => setShowContext((prev) => !prev)}
                                    >
                                        <span>
                                            <i className="fas fa-id-card text-primary me-2"></i>
                                            Konteks Telaah: SIMANTAP, Diagnosis Bagian B, &amp; Catatan Atasan
                                        </span>
                                        <span className="badge bg-white text-primary border">
                                            {showContext ? 'Tutup Detail' : 'Lihat Konteks'}
                                            <i className={`fas fa-chevron-${showContext ? 'up' : 'down'} ms-1`}></i>
                                        </span>
                                    </button>
                                    {showContext && (
                                        <div className="p-3 pt-2 border-top bg-white">
                                            <div className="row g-2 mb-2" style={{ fontSize: '0.74rem' }}>
                                                <div className="col-md-4">
                                                    <div className="p-2 rounded bg-light border h-100">
                                                        <div className="text-muted fw-semibold">Status SIMANTAP</div>
                                                        <div className="fw-bold text-dark">
                                                            {simantapEvaluated > 0 ? `${simantapMet}/${simantapEvaluated} Memenuhi` : 'Belum tersinkron'}
                                                        </div>
                                                        {simantapDeficits.length > 0 && (
                                                            <div className="text-danger mt-1" style={{ fontSize: '0.7rem' }}>
                                                                Defisit ({simantapDeficits.length}): {simantapDeficits.slice(0, 3).map((g) => g.competency || g.kompetensi || g.name || g).join(', ')}
                                                            </div>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="col-md-4">
                                                    <div className="p-2 rounded bg-light border h-100">
                                                        <div className="text-muted fw-semibold">Kinerja &amp; Talenta (Bagian B)</div>
                                                        <div>{selectedIdp.analysis_3_1_current_skp || '-'}</div>
                                                        <div className="text-muted mt-1" style={{ fontSize: '0.7rem' }}>{selectedIdp.analysis_5_2_talent_info || '-'}</div>
                                                    </div>
                                                </div>
                                                <div className="col-md-4">
                                                    <div className="p-2 rounded bg-light border h-100">
                                                        <div className="text-muted fw-semibold">Ekspektasi Atasan (SKP)</div>
                                                        <div>{selectedIdp.skp_expectation_notes || <span className="text-muted">Belum diisi atasan</span>}</div>
                                                    </div>
                                                </div>
                                            </div>
                                            {(selectedIdp.dialogs || []).length > 0 && (
                                                <div className="p-2 rounded bg-light border" style={{ fontSize: '0.73rem' }}>
                                                    <strong>Catatan Dialog Atasan Terakhir:</strong>{' '}
                                                    {selectedIdp.dialogs[0].supervisor_notes || '-'} — <em>{selectedIdp.dialogs[0].agreed_summary || '-'}</em>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>

                                <div className="px-2 py-1 mb-2 rounded bg-light border text-muted" style={{ fontSize: '0.71rem' }}>
                                    <i className="fas fa-info-circle text-primary me-1"></i>
                                    <strong>Panduan Penilaian Level &amp; Prioritas:</strong>{' '}
                                    <strong>Teknis</strong> = individu/subbagian; <strong>Operasional</strong> = lintas unit/biro; <strong>Strategis</strong> = dampak kebijakan instansi.{' '}
                                    <strong>Prioritas Tinggi</strong> = menutup gap SIMANTAP (Kode 4.1–4.2) / COL. Nilai awal berasal dari usulan pegawai / program HCDP.
                                </div>

                                <div className="table-responsive">
                                    <table className="table table-hover align-middle mb-0 small">
                                        <thead className="table-light">
                                            <tr>
                                                <th className="text-center" style={{ width: '44px' }}>No.</th>
                                                <th>Kode &amp; Kompetensi</th>
                                                <th title="Teknis = lingkup individu/subbagian; Operasional = lintas unit/biro; Strategis = kebijakan instansi">
                                                    Level Pelaksanaan
                                                    <div className="text-muted fw-normal" style={{ fontSize: '0.67rem' }}>Teknis / Ops / Strategis</div>
                                                </th>
                                                <th title="Tinggi = menutup gap SIMANTAP/COL; Sedang = penguatan reguler; Rendah = pengayaan">
                                                    Prioritas
                                                    <div className="text-muted fw-normal" style={{ fontSize: '0.67rem' }}>Tinggi / Sedang / Rendah</div>
                                                </th>
                                                {isPostApproval && <th>Bukti Eksternal / RPL</th>}
                                                <th>Verifikasi Butir</th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            {(selectedIdp.plan_items || []).map((it, idx) => {
                                                const recLevel = getRecommendedLevel(it);
                                                const recPrio = getRecommendedPriority(it);
                                                return (
                                                <tr key={it.id}>
                                                    <td className="text-muted text-center">{idx + 1}</td>
                                                    <td>
                                                        <div className="d-flex align-items-center gap-1 mb-1">
                                                            <span className="badge bg-light text-dark border">{it.relevance_code || '-'}</span>
                                                            <span className="fw-semibold">{it.competency_description}</span>
                                                        </div>
                                                        {it.learning_goal && (
                                                            <div className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                                <strong>Tujuan:</strong> {it.learning_goal}
                                                            </div>
                                                        )}
                                                        {it.learning_output && (
                                                            <div className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                                <strong>Output:</strong> {it.learning_output}
                                                            </div>
                                                        )}
                                                        <div className="text-muted mt-1" style={{ fontSize: '0.72rem' }}>
                                                            {it.method} • {it.pathway_display} ({it.target_jp} JP) • {it.linked_course_title || it.learning_source || '-'}
                                                        </div>
                                                    </td>
                                                    <td>
                                                        <select
                                                            className="form-select form-select-sm"
                                                            value={it.verified_level || it.proposed_level}
                                                            disabled={!isKkEditable}
                                                            onChange={(e) => handleUpdatePlanItem(it.id, { verified_level: e.target.value })}
                                                        >
                                                            <option value="TEKNIS">Teknis</option>
                                                            <option value="OPERASIONAL">Operasional</option>
                                                            <option value="STRATEGIS">Strategis</option>
                                                        </select>
                                                        <div className="text-muted mt-1" style={{ fontSize: '0.67rem', lineHeight: 1.2 }}>
                                                            Usulan: <strong>{LEVEL_LABELS[it.proposed_level] || it.proposed_level || 'Teknis'}</strong> • Saran: <span className="text-primary fw-semibold">{recLevel.label}</span>
                                                        </div>
                                                    </td>
                                                    <td>
                                                        <select
                                                            className="form-select form-select-sm"
                                                            value={it.priority}
                                                            disabled={!isKkEditable}
                                                            onChange={(e) => handleUpdatePlanItem(it.id, { priority: e.target.value })}
                                                        >
                                                            <option value="TINGGI">Tinggi</option>
                                                            <option value="SEDANG">Sedang</option>
                                                            <option value="RENDAH">Rendah</option>
                                                        </select>
                                                        <div className="text-muted mt-1" style={{ fontSize: '0.67rem', lineHeight: 1.2 }}>
                                                            Saran: <span className="text-primary fw-semibold">{recPrio.label}</span> ({recPrio.reason})
                                                        </div>
                                                    </td>
                                                    {isPostApproval && (
                                                        <td>
                                                            {(it.evidence_file || it.evidence_url) ? (
                                                                <div className="d-flex flex-column gap-1">
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-info btn-sm py-0 px-2 text-start"
                                                                        style={{ fontSize: '0.72rem' }}
                                                                        onClick={() => setPreviewEvidenceItem(it)}
                                                                    >
                                                                        <i className="fas fa-eye me-1"></i>Lihat Bukti
                                                                    </button>
                                                                    {it.evidence_verified ? (
                                                                        <span className="badge bg-success-subtle text-success">Sah ({it.realized_jp} JP)</span>
                                                                    ) : (
                                                                        <div className="d-flex gap-1">
                                                                            <button type="button" className="btn btn-xs btn-success" style={{ fontSize: '0.7rem', padding: '1px 6px' }} onClick={() => handleVerifyEvidence(it, true)}>Sahkan JP</button>
                                                                            <button type="button" className="btn btn-xs btn-outline-danger" style={{ fontSize: '0.7rem', padding: '1px 6px' }} onClick={() => handleVerifyEvidence(it, false)}>Tolak</button>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            ) : (
                                                                <span className="text-muted">
                                                                    {it.is_completed ? `Selesai LMS (${it.realized_jp} JP)` : 'Belum diunggah'}
                                                                </span>
                                                            )}
                                                        </td>
                                                    )}
                                                    <td>
                                                        {isKkEditable ? (
                                                            <button
                                                                type="button"
                                                                className={`btn btn-sm text-nowrap ${it.is_verified ? 'btn-success' : 'btn-outline-primary'}`}
                                                                onClick={() => handleUpdatePlanItem(it.id, { is_verified: !it.is_verified })}
                                                                title={it.is_verified ? 'Klik untuk membatalkan verifikasi butir ini' : 'Klik untuk menandai butir ini sesuai & terverifikasi'}
                                                            >
                                                                {it.is_verified ? (
                                                                    <><i className="fas fa-check me-1"></i>Terverifikasi</>
                                                                ) : (
                                                                    <><i className="far fa-square me-1"></i>Verifikasi</>
                                                                )}
                                                            </button>
                                                        ) : (
                                                            <span
                                                                className={`badge ${it.is_verified ? 'bg-success-subtle text-success border border-success-subtle' : 'bg-secondary-subtle text-dark'}`}
                                                                title={selectedIdp.status !== 'VERIFIED_SUPERVISOR' ? 'Terkunci setelah tahap Kelompok Keahlian selesai' : 'Hanya Kelompok Keahlian yang dapat mengubah verifikasi butir'}
                                                            >
                                                                {it.is_verified ? (
                                                                    <><i className="fas fa-lock me-1"></i>Terverifikasi KK</>
                                                                ) : (
                                                                    'Belum Diverifikasi'
                                                                )}
                                                            </span>
                                                        )}
                                                    </td>
                                                </tr>
                                                );
                                            })}
                                        </tbody>
                                    </table>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Modal Minta Revisi Terstruktur dengan Template Cepat */}
            {revisionModalIdp && (
                <div
                    className="modal d-block"
                    tabIndex="-1"
                    role="dialog"
                    style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)', zIndex: 1060 }}
                    onClick={() => !submitting && setRevisionModalIdp(null)}
                >
                    <div className="modal-dialog modal-lg modal-dialog-centered" onClick={(e) => e.stopPropagation()}>
                        <form className="modal-content border-0 shadow-lg" onSubmit={handleSubmitRevision}>
                            <div className="modal-header bg-warning-subtle border-bottom py-2 px-3">
                                <div>
                                    <h6 className="modal-title fw-bold text-dark mb-0">
                                        <i className="fas fa-undo-alt text-warning me-2"></i>
                                        Kembalikan IDP untuk Revisi
                                    </h6>
                                    <div className="text-muted" style={{ fontSize: '0.74rem' }}>
                                        Pegawai: <strong>{revisionModalIdp.user_detail?.full_name || revisionModalIdp.user_detail?.username}</strong>
                                        {' • '}
                                        Peminta Revisi:{' '}
                                        <span className="badge bg-warning text-dark">
                                            {revisionModalIdp.status === 'VERIFIED_EXPERT_GROUP' ? 'CLO' : 'Kelompok Keahlian'}
                                        </span>
                                    </div>
                                </div>
                                <button
                                    type="button"
                                    className="btn-close"
                                    disabled={submitting}
                                    onClick={() => setRevisionModalIdp(null)}
                                />
                            </div>
                            <div className="modal-body p-3">
                                <div className="mb-2">
                                    <div className="d-flex flex-wrap align-items-center justify-content-between gap-1 mb-1">
                                        <span className="fw-semibold text-dark" style={{ fontSize: '0.78rem' }}>
                                            <i className="fas fa-magic text-primary me-1"></i>
                                            Tempel Template Alasan Revisi (klik untuk menambahkan):
                                        </span>
                                        {revisionNotes && (
                                            <button
                                                type="button"
                                                className="btn btn-link btn-sm text-danger p-0 text-decoration-none"
                                                style={{ fontSize: '0.72rem' }}
                                                onClick={() => setRevisionNotes('')}
                                            >
                                                Kosongkan Catatan
                                            </button>
                                        )}
                                    </div>
                                    <div className="d-flex flex-wrap gap-1">
                                        {REVISION_TEMPLATES.map((tpl) => (
                                            <button
                                                key={tpl.id}
                                                type="button"
                                                className="btn btn-sm btn-outline-secondary bg-light text-dark"
                                                style={{ fontSize: '0.72rem', padding: '3px 8px' }}
                                                onClick={() => handleAppendRevisionTemplate(tpl.text)}
                                            >
                                                + {tpl.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="mt-2">
                                    <label className="form-label fw-semibold mb-1" style={{ fontSize: '0.8rem' }}>
                                        Catatan Perbaikan untuk Pegawai <span className="text-danger">*</span>
                                    </label>
                                    <textarea
                                        rows={4}
                                        className="form-control form-control-sm"
                                        placeholder="Pilih template di atas atau tuliskan langsung bagian yang perlu diperbaiki pegawai sebelum diajukan ulang ke Atasan Langsung..."
                                        value={revisionNotes}
                                        onChange={(e) => setRevisionNotes(e.target.value)}
                                        required
                                        autoFocus
                                    />
                                    <div className="text-muted mt-1" style={{ fontSize: '0.71rem' }}>
                                        Catatan ini akan tampil di notifikasi dan banner pengingat pegawai beserta identitas peran Anda (
                                        {revisionModalIdp.status === 'VERIFIED_EXPERT_GROUP' ? 'CLO' : 'Kelompok Keahlian'}).
                                    </div>
                                </div>
                            </div>
                            <div className="modal-footer bg-light py-2 px-3">
                                <button
                                    type="button"
                                    className="btn btn-sm btn-outline-secondary"
                                    disabled={submitting}
                                    onClick={() => setRevisionModalIdp(null)}
                                >
                                    Batal
                                </button>
                                <button
                                    type="submit"
                                    className="btn btn-sm btn-warning text-dark fw-semibold"
                                    disabled={submitting || !revisionNotes.trim()}
                                >
                                    <i className="fas fa-undo me-1"></i>
                                    {submitting ? 'Mengembalikan...' : 'Kembalikan untuk Revisi'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
            <EvidencePreviewModal
                item={previewEvidenceItem}
                onClose={() => setPreviewEvidenceItem(null)}
                onVerify={(it, approved) => handleVerifyEvidence(it, approved)}
                busy={submitting}
            />
            {rejectEvidenceItem && createPortal(
                <div
                    className="modal d-block"
                    tabIndex="-1"
                    role="dialog"
                    style={{ backgroundColor: 'rgba(15, 23, 42, 0.58)', zIndex: 2060 }}
                    onClick={() => !submitting && setRejectEvidenceItem(null)}
                >
                    <div className="modal-dialog modal-dialog-centered" onClick={(e) => e.stopPropagation()}>
                        <form className="modal-content border-0 shadow" onSubmit={handleConfirmRejectEvidence}>
                            <div className="modal-header bg-danger-subtle py-2 px-3">
                                <h6 className="modal-title fw-bold mb-0 text-danger">
                                    <i className="fas fa-times-circle me-2"></i>
                                    Tolak Bukti / RPL Pembelajaran
                                </h6>
                                <button
                                    type="button"
                                    className="btn-close"
                                    disabled={submitting}
                                    onClick={() => setRejectEvidenceItem(null)}
                                ></button>
                            </div>
                            <div className="modal-body small">
                                <div className="p-2 px-3 rounded border bg-light mb-2">
                                    <div className="fw-semibold text-dark">{rejectEvidenceItem.competency_description}</div>
                                    <div className="text-muted mt-1" style={{ fontSize: '0.73rem' }}>
                                        File bukti akan dihapus dari server dan status butir pada Bagian C pegawai akan ditandai <strong>Ditolak KK/CLO</strong> beserta alasan ini agar pegawai dapat mengunggah ulang sertifikat yang sesuai.
                                    </div>
                                </div>

                                <div className="mb-2">
                                    <div className="d-flex justify-content-between align-items-center mb-1">
                                        <span className="fw-semibold text-dark" style={{ fontSize: '0.76rem' }}>
                                            <i className="fas fa-magic text-danger me-1"></i>
                                            Template Alasan Penolakan (klik untuk menempel):
                                        </span>
                                        {rejectEvidenceNotes && (
                                            <button
                                                type="button"
                                                className="btn btn-link btn-sm p-0 text-decoration-none text-muted"
                                                style={{ fontSize: '0.72rem' }}
                                                onClick={() => setRejectEvidenceNotes('')}
                                            >
                                                Kosongkan
                                            </button>
                                        )}
                                    </div>
                                    <div className="d-flex flex-wrap gap-1">
                                        {EVIDENCE_REJECTION_TEMPLATES.map((tpl) => (
                                            <button
                                                key={tpl.id}
                                                type="button"
                                                className="btn btn-sm btn-outline-secondary bg-light text-dark"
                                                style={{ fontSize: '0.71rem', padding: '3px 8px' }}
                                                onClick={() => handleAppendRejectTemplate(tpl.text)}
                                            >
                                                + {tpl.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>

                                <div className="mt-2">
                                    <label className="form-label fw-semibold mb-1" style={{ fontSize: '0.78rem' }}>
                                        Alasan Penolakan untuk Pegawai <span className="text-danger">*</span>
                                    </label>
                                    <textarea
                                        rows={3}
                                        className="form-control form-control-sm"
                                        placeholder="Pilih template di atas atau tuliskan alasan penolakan sertifikat/bukti..."
                                        value={rejectEvidenceNotes}
                                        onChange={(e) => setRejectEvidenceNotes(e.target.value)}
                                        required
                                        autoFocus
                                    />
                                </div>
                            </div>
                            <div className="modal-footer bg-light py-2 px-3">
                                <button
                                    type="button"
                                    className="btn btn-sm btn-outline-secondary"
                                    disabled={submitting}
                                    onClick={() => setRejectEvidenceItem(null)}
                                >
                                    Batal
                                </button>
                                <button
                                    type="submit"
                                    className="btn btn-sm btn-danger fw-semibold"
                                    disabled={submitting || !rejectEvidenceNotes.trim()}
                                >
                                    <i className="fas fa-times me-1"></i>
                                    {submitting ? 'Menolak...' : 'Ya, Tolak Bukti'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>,
                document.body
            )}

            {/* Modal Konfirmasi Hapus / Reset IDP Pegawai (Khusus Admin / Super Admin) */}
            {deleteModal && createPortal(
                <div
                    className="modal d-block"
                    tabIndex="-1"
                    role="dialog"
                    style={{ backgroundColor: 'rgba(15, 23, 42, 0.55)', zIndex: 1060 }}
                >
                    <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable" role="document">
                        <div className="modal-content border-0 shadow">
                            <div className="modal-header bg-danger-subtle py-2 px-3">
                                <h6 className="modal-title fw-bold text-danger mb-0">
                                    <i className="fas fa-exclamation-triangle me-2"></i>
                                    Hapus &amp; Reset IDP Pegawai ({deleteModal.items.length} IDP)
                                </h6>
                                <button
                                    type="button"
                                    className="btn-close"
                                    aria-label="Close"
                                    disabled={deletingIdps}
                                    onClick={() => setDeleteModal(null)}
                                />
                            </div>
                            <div className="modal-body small">
                                <div className="alert alert-danger py-2 px-3 mb-2">
                                    <strong>Perhatian (Tindakan Permanen):</strong> Menghapus IDP akan menghapus seluruh butir rencana belajar (<code>IDPPlanItem</code>), file bukti unggahan, catatan Dialog Kinerja, dan Evaluasi Triwulanan L3–L4 pada siklus tahun terkait agar pegawai dapat menyusun IDP baru dari awal. Data sertifikat LMS dan RAP Instansi tidak terpengaruh.
                                </div>
                                <div className="fw-semibold mb-1">Daftar IDP yang akan dihapus:</div>
                                <ul className="list-group list-group-flush border rounded mb-3" style={{ maxHeight: '180px', overflowY: 'auto' }}>
                                    {deleteModal.items.map((it) => (
                                        <li key={it.id} className="list-group-item py-1 px-2 d-flex justify-content-between align-items-center gap-2">
                                            <div className="text-truncate">
                                                <strong>{it.user_detail?.full_name}</strong>
                                                <span className="text-muted ms-1">({it.user_detail?.nip || it.user_detail?.username})</span>
                                                <div className="text-muted" style={{ fontSize: '0.7rem' }}>
                                                    Siklus {it.period_year || '-'} • {it.plan_items?.length || 0} Butir
                                                </div>
                                            </div>
                                            <span className="badge bg-secondary flex-shrink-0">{it.status_display}</span>
                                        </li>
                                    ))}
                                </ul>
                                <label className="form-label fw-semibold mb-1">
                                    Ketik <code className="text-danger fw-bold">HAPUS</code> untuk mengonfirmasi:
                                </label>
                                <input
                                    type="text"
                                    className="form-control form-control-sm"
                                    placeholder="Ketik HAPUS..."
                                    value={deleteConfirmText}
                                    onChange={(e) => setDeleteConfirmText(e.target.value)}
                                    disabled={deletingIdps}
                                />
                            </div>
                            <div className="modal-footer py-2 px-3">
                                <button
                                    type="button"
                                    className="btn btn-outline-secondary btn-sm"
                                    disabled={deletingIdps}
                                    onClick={() => setDeleteModal(null)}
                                >
                                    Batal
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-danger btn-sm fw-semibold"
                                    disabled={deletingIdps || deleteConfirmText.trim().toUpperCase() !== 'HAPUS'}
                                    onClick={async () => {
                                        setDeletingIdps(true);
                                        try {
                                            const ids = deleteModal.items.map((x) => x.id);
                                            const res = ids.length === 1
                                                ? await api.delete(`corpu/idp/verification/${ids[0]}/delete-idp/`)
                                                : await api.post('corpu/idp/verification/bulk-delete/', { idp_ids: ids });
                                            const { deleted_count = 0, deleted_items_count = 0 } = res.data || {};
                                            Toast().fire({
                                                icon: 'success',
                                                title: `${deleted_count} IDP (${deleted_items_count} butir) berhasil dihapus & direset.`,
                                            });
                                            setSelectedIdpIds((prev) => prev.filter((id) => !ids.includes(id)));
                                            if (selectedIdp && ids.includes(selectedIdp.id)) {
                                                setSelectedIdp(null);
                                            }
                                            setDeleteModal(null);
                                            loadRekap(selectedPeriodId, statusFilter);
                                        } catch (err) {
                                            Toast().fire({
                                                icon: 'error',
                                                title: err?.response?.data?.error || err?.response?.data?.detail || 'Gagal menghapus IDP pegawai',
                                            });
                                        } finally {
                                            setDeletingIdps(false);
                                        }
                                    }}
                                >
                                    <i className="fas fa-trash-alt me-1"></i>
                                    {deletingIdps ? 'Menghapus...' : `Hapus Permanen (${deleteModal.items.length})`}
                                </button>
                            </div>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
}

function CorpuIDPVerificationAdmin() {
    return (
        <div className="admin-page-wrapper">
            <AdminHeader />
            <main className="admin-dashboard-container">
                <div className="container-fluid px-3 px-xl-4 footer-container">
                    <CorpuIDPVerificationPanel />
                </div>
            </main>
            <Footer />
        </div>
    );
}

export default React.memo(CorpuIDPVerificationAdmin);
