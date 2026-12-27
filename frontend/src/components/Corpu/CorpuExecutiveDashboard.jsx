import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import api from '../../utils/useAxios';
import Toast from '../../views/plugin/Toast';
import { confirmAction } from '../../utils/confirmDialog';

const formatRupiah = (val) =>
    new Intl.NumberFormat('id-ID', { style: 'currency', currency: 'IDR', maximumFractionDigits: 0 }).format(Number(val || 0));

const getAuditBadge = (a) => {
    const title = (a?.title || '').toLowerCase();
    const desc = (a?.description || '').toLowerCase();
    const act = (a?.action || '').toLowerCase();
    if (desc.includes('ditolak') || act.includes('reject')) {
        return { key: 'REJECTED', label: 'Ditolak', cls: 'bg-danger-subtle text-danger' };
    }
    if (title.includes('revisi') || desc.includes('revisi') || act.includes('revision')) {
        return { key: 'REVISION', label: 'Revisi', cls: 'bg-warning-subtle text-dark' };
    }
    if (title.includes('bukti') || act.includes('evidence')) {
        return { key: 'EVIDENCE_OK', label: 'Bukti Sah', cls: 'bg-success-subtle text-success' };
    }
    if (title.includes('persetujuan clo') || act.includes('clo')) {
        return { key: 'CLO', label: 'Sah CLO', cls: 'bg-primary-subtle text-primary' };
    }
    if (title.includes('kelompok keahlian') || act.includes('expert')) {
        return { key: 'KK', label: 'Verif. KK', cls: 'bg-info-subtle text-dark' };
    }
    return { key: 'HCDP', label: 'HCDP / Sistem', cls: 'bg-secondary-subtle text-dark' };
};

function CorpuExecutiveDashboard({
    refreshTrigger = 0,
    canHcdp = true,
    canVerify = true,
    canAudit20Jp = true,
    onNavigateTab = null,
}) {
    const [year, setYear] = useState(Math.max(2027, new Date().getFullYear()));
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [sendingReminders, setSendingReminders] = useState(false);
    const [showExecGuide, setShowExecGuide] = useState(false);
    const [execPageSize, setExecPageSize] = useState(10);
    const [ikkUnitSearch, setIkkUnitSearch] = useState('');
    const [ikkUnitPage, setIkkUnitPage] = useState(1);
    const [progUnitSearch, setProgUnitSearch] = useState('');
    const [progUnitPage, setProgUnitPage] = useState(1);
    const [auditSearch, setAuditSearch] = useState('');
    const [auditCategory, setAuditCategory] = useState('ALL');
    const [auditPage, setAuditPage] = useState(1);

    const loadAnalytics = useCallback(async (yr = year) => {
        setLoading(true);
        try {
            const res = await api.get(`corpu/executive-analytics/?year=${yr}`);
            setData(res.data);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal memuat Analitik Eksekutif Corpu' });
        } finally {
            setLoading(false);
        }
    }, [year]);

    useEffect(() => {
        loadAnalytics(year);
    }, [year, loadAnalytics, refreshTrigger]);

    const handleExportExecutive = async () => {
        try {
            const res = await api.get(`corpu/executive-analytics/?year=${year}&export=xlsx`, { responseType: 'blob' });
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', `Laporan_Eksekutif_Corpu_${year}.xlsx`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal mengekspor Laporan Eksekutif Corpu' });
        }
    };

    const handleSendReminders = async () => {
        const jpInfo = data?.jp_compliance || {};
        const queueInfo = data?.idp_summary?.queue || {};
        const ok = await confirmAction({
            title: `Kirim Pengingat Siklus IDP ${year}?`,
            text: `Notifikasi akan dikirim ke pegawai yang belum tuntas (${jpInfo.not_started || 0} belum mulai JP, ${queueInfo.draft_or_revision || 0} draf/revisi) dan atasan/penelaah dengan antrean (${queueInfo.pending_supervisor || 0} dialog atasan).`,
            confirmText: 'Ya, Kirim Pengingat',
        });
        if (!ok) return;
        setSendingReminders(true);
        try {
            const res = await api.post('corpu/idp/periods/send-reminders/', { year, mode: 'all' });
            const s = res.data || {};
            Toast().fire({
                icon: 'success',
                title: `Pengingat terkirim (TW ${s.quarter}): IDP Pegawai ${s.submission_reminded || 0}, Dialog Atasan ${s.supervisor_reminded || 0}, Triwulan ${(s.quarterly_employee_reminded || 0) + (s.quarterly_supervisor_reminded || 0)}`,
            });
            loadAnalytics(year);
        } catch {
            Toast().fire({ icon: 'error', title: 'Gagal mengirim pengingat otomatis (pastikan periode IDP tahun tersebut ada)' });
        } finally {
            setSendingReminders(false);
        }
    };

    if (loading && !data) {
        return <div className="card border-0 shadow-sm p-5 text-center">Memuat analitik eksekutif ASN Corpu...</div>;
    }

    const jp = data?.jp_compliance || {};
    const idpSum = data?.idp_summary || {};
    const idpQueue = idpSum.queue || {};
    const budget = data?.hcdp_budget || {};
    const ikk = data?.ikk_summary || {};
    const kirk = data?.kirkpatrick_summary || {};
    const reentry = data?.reentry_summary || {};
    const audits = data?.audit_logs || [];
    const periodContext = data?.period_context || {};
    const availableYears = data?.available_years || [];
    const activePeriod = availableYears.find((p) => p.is_active);
    const yearOptionsMap = new Map();
    [2025, 2026, 2027, 2028, 2029].forEach((y) => yearOptionsMap.set(y, { year: y, label: `${y}` }));
    availableYears.forEach((p) => {
        const tag = p.is_active ? 'Siklus Aktif' : (p.year <= 2026 ? 'Arsip / Manual' : 'Arsip');
        yearOptionsMap.set(p.year, { year: p.year, label: `${p.year} (${tag})` });
    });
    const yearOptions = Array.from(yearOptionsMap.values()).sort((a, b) => b.year - a.year);

    const ikkUnitsAll = ikk.by_unit || [];
    const filteredIkkUnits = ikkUnitsAll.filter((u) => !ikkUnitSearch.trim() || (u.unit_name || '').toLowerCase().includes(ikkUnitSearch.trim().toLowerCase()));
    const totalIkkPages = Math.max(1, Math.ceil(filteredIkkUnits.length / execPageSize));
    const safeIkkPage = Math.min(ikkUnitPage, totalIkkPages);
    const pagedIkkUnits = filteredIkkUnits.slice((safeIkkPage - 1) * execPageSize, safeIkkPage * execPageSize);

    const progUnitsAll = idpSum.by_unit || [];
    const filteredProgUnits = progUnitsAll.filter((u) => !progUnitSearch.trim() || (u.unit_name || '').toLowerCase().includes(progUnitSearch.trim().toLowerCase()));
    const totalProgUnitPages = Math.max(1, Math.ceil(filteredProgUnits.length / execPageSize));
    const safeProgUnitPage = Math.min(progUnitPage, totalProgUnitPages);
    const pagedProgUnits = filteredProgUnits.slice((safeProgUnitPage - 1) * execPageSize, safeProgUnitPage * execPageSize);

    const qAudit = auditSearch.trim().toLowerCase();
    const filteredAudits = audits.filter((a) => {
        const badge = getAuditBadge(a);
        if (auditCategory !== 'ALL' && badge.key !== auditCategory) return false;
        if (!qAudit) return true;
        return (
            (a.actor || '').toLowerCase().includes(qAudit) ||
            (a.title || '').toLowerCase().includes(qAudit) ||
            (a.description || '').toLowerCase().includes(qAudit)
        );
    });
    const totalAuditPages = Math.max(1, Math.ceil(filteredAudits.length / execPageSize));
    const safeAuditPage = Math.min(auditPage, totalAuditPages);
    const pagedAudits = filteredAudits.slice((safeAuditPage - 1) * execPageSize, safeAuditPage * execPageSize);

    return (
        <div>
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                <div>
                    <h5 className="fw-bold mb-0">
                        <i className="fas fa-chart-pie text-primary me-2"></i>
                        Dashboard Analitik Eksekutif &amp; Audit Trail ASN Corpu
                    </h5>
                    <p className="text-muted small mb-0">
                        Pemantauan real-time kepatuhan 20 JP, IKK, Kirkpatrick L1–L4, serapan anggaran tahunan, &amp; audit trail.
                        {data?.last_updated && (
                            <span className="ms-2 badge bg-light text-dark border">
                                Live: {new Date(data.last_updated).toLocaleTimeString('id-ID')}
                            </span>
                        )}
                    </p>
                </div>
                <div className="d-flex flex-wrap gap-1 align-items-center ms-auto">
                    <label className="small fw-semibold mb-0">Tahun:</label>
                    <select
                        className="form-select form-select-sm"
                        style={{ width: 'auto' }}
                        value={year}
                        onChange={(e) => { setYear(Number(e.target.value)); setIkkUnitPage(1); setProgUnitPage(1); setAuditPage(1); }}
                    >
                        {yearOptions.map((opt) => (
                            <option key={opt.year} value={opt.year}>{opt.label}</option>
                        ))}
                    </select>
                    <button className="btn btn-outline-secondary btn-sm" onClick={() => loadAnalytics(year)} disabled={loading} title="Muat ulang data live">
                        <i className={`fas fa-sync-alt ${loading ? 'fa-spin' : ''}`}></i>
                    </button>
                    <button className="btn btn-outline-primary btn-sm" onClick={handleSendReminders} disabled={sendingReminders}>
                        <i className="fas fa-bell me-1"></i>{sendingReminders ? 'Mengirim...' : 'Kirim Pengingat'}
                    </button>
                    <button className="btn btn-outline-success btn-sm" onClick={handleExportExecutive}>
                        <i className="fas fa-file-excel me-1"></i>Ekspor (.xlsx)
                    </button>
                </div>
            </div>

            {(periodContext.is_manual_archive || (idpSum.total_idps || 0) === 0) && (
                <div className="alert alert-warning border-warning-subtle py-2 px-3 mb-3 small d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <div style={{ flex: '1 1 260px', minWidth: 0 }}>
                        <i className="fas fa-info-circle me-2"></i>
                        <strong>Konteks Tahun {year}:</strong>{' '}
                        {periodContext.is_manual_archive
                            ? `Siklus tahun ${year} merupakan periode transisi/manual luring (referensi penyusunan RAP & HCDP 2025–2029), sehingga dokumen IDP digital dan realisasi berbasis LMS belum tercatat.`
                            : `Belum ada dokumen IDP yang tersimpan pada tahun ${year}.`}
                    </div>
                    {activePeriod && activePeriod.year !== year && (
                        <button
                            type="button"
                            className="btn btn-warning btn-sm fw-semibold py-1 px-2 flex-shrink-0 ms-auto d-inline-flex align-items-center justify-content-center"
                            onClick={() => setYear(activePeriod.year)}
                        >
                            Lihat Siklus Aktif ({activePeriod.year}) &rarr;
                        </button>
                    )}
                </div>
            )}

            <div className="alert alert-light border py-2 px-3 mb-3 small">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <span className="fw-bold text-dark">
                        <i className="fas fa-info-circle text-primary me-1"></i>
                        Panduan Membaca &amp; Menindaklanjuti Analitik Eksekutif ASN Corpu
                    </span>
                    <button
                        type="button"
                        className="btn btn-outline-primary btn-sm py-0 px-2"
                        style={{ fontSize: '0.72rem' }}
                        onClick={() => setShowExecGuide((prev) => !prev)}
                    >
                        {showExecGuide ? 'Sembunyikan Panduan' : 'Lihat Panduan Analitik'}
                    </button>
                </div>
                {showExecGuide && (
                    <div className="row g-2 mt-2 pt-2 border-top" style={{ fontSize: '0.74rem' }}>
                        <div className="col-md-4">
                            <div className="p-2 rounded bg-white border h-100">
                                <div className="fw-bold text-primary mb-1">1. Apa yang Anda Baca</div>
                                <div className="text-muted">Ringkasan tahunan mencakup kepatuhan ≥20 JP (LMS + RPL sah), antrean dokumen IDP, porsi pagu anggaran HCDP tahun berjalan, skor IKK, serta rata-rata Kirkpatrick L1–L4.</div>
                            </div>
                        </div>
                        <div className="col-md-4">
                            <div className="p-2 rounded bg-white border h-100">
                                <div className="fw-bold text-success mb-1">2. Cara Menafsirkan Skor</div>
                                <div className="text-muted"><strong>IKK</strong>: 0 = optimal (gap selesai), 100 = gap prioritas tinggi belum selesai. <strong>Kirkpatrick</strong>: target sehat L1 ≥4.0/5, L2 ≥70%, L3 ≥3.5/5, dan L4 ≥3.5/5.</div>
                            </div>
                        </div>
                        <div className="col-md-4">
                            <div className="p-2 rounded bg-white border h-100">
                                <div className="fw-bold text-info mb-1">3. Tindakan Prioritas</div>
                                <div className="text-muted">Gunakan <strong>Panel Tindakan Prioritas</strong> di bawah untuk mengecek antrean persetujuan KK/CLO, menuntaskan Form 7–9 HCDP, mengirim pengingat, atau mengekspor laporan resmi Excel.</div>
                            </div>
                        </div>
                    </div>
                )}
            </div>

            {/* Executive Action Center */}
            <div className="card border-0 shadow-sm mb-3 border-start border-4 border-primary">
                <div className="card-header bg-white py-2 d-flex flex-wrap justify-content-between align-items-center gap-2">
                    <span className="fw-semibold small text-dark">
                        <i className="fas fa-tasks text-primary me-2"></i>
                        Ringkasan Eksekutif &amp; Tindakan Prioritas ({year})
                    </span>
                    <span className="text-muted" style={{ fontSize: '0.72rem' }}>
                        Langkah cepat menindaklanjuti bottleneck pengembangan kompetensi
                    </span>
                </div>
                <div className="card-body py-2 px-3 small">
                    <div className="row g-2">
                        <div className="col-md-4">
                            <div className="p-2 rounded bg-light border h-100 d-flex flex-column justify-content-between">
                                <div>
                                    <div className="fw-semibold text-dark mb-1">1. Kepatuhan 20 JP Pegawai</div>
                                    <div className="text-muted" style={{ fontSize: '0.74rem' }}>
                                        Patuh: <strong className="text-success">{jp.compliant || 0}</strong> &bull;
                                        Proses: <strong className="text-warning">{jp.in_progress || 0}</strong> &bull;
                                        Belum Mulai: <strong className="text-danger">{jp.not_started || 0}</strong>
                                    </div>
                                </div>
                                {canAudit20Jp && (
                                    <div className="mt-2 d-flex justify-content-end">
                                        <Link
                                            to="/admin/evaluation/?tab=asn-audit"
                                            className="btn btn-outline-primary btn-sm py-1 px-2 d-inline-flex align-items-center justify-content-center"
                                            style={{ fontSize: '0.71rem', lineHeight: 1.25 }}
                                        >
                                            Buka Audit 20 JP &rarr;
                                        </Link>
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className="col-md-4">
                            <div className="p-2 rounded bg-light border h-100 d-flex flex-column justify-content-between">
                                <div>
                                    <div className="fw-semibold text-dark mb-1">2. Antrean Persetujuan IDP</div>
                                    <div className="text-muted" style={{ fontSize: '0.74rem' }}>
                                        Atasan: <strong>{idpQueue.pending_supervisor || 0}</strong> &bull;
                                        Kel. Keahlian: <strong>{idpQueue.pending_kk || 0}</strong> &bull;
                                        CLO: <strong>{idpQueue.pending_clo || 0}</strong>
                                    </div>
                                </div>
                                {canVerify && (
                                    <div className="mt-2 d-flex justify-content-end">
                                        {onNavigateTab ? (
                                            <button
                                                type="button"
                                                className="btn btn-outline-primary btn-sm py-1 px-2 d-inline-flex align-items-center justify-content-center"
                                                style={{ fontSize: '0.71rem', lineHeight: 1.25 }}
                                                onClick={() => onNavigateTab('verify')}
                                            >
                                                Verifikasi IDP (Form 2) &rarr;
                                            </button>
                                        ) : (
                                            <Link
                                                to="/admin/corpu-idp-rekap/"
                                                className="btn btn-outline-primary btn-sm py-1 px-2 d-inline-flex align-items-center justify-content-center"
                                                style={{ fontSize: '0.71rem', lineHeight: 1.25 }}
                                            >
                                                Verifikasi IDP (Form 2) &rarr;
                                            </Link>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className="col-md-4">
                            <div className="p-2 rounded bg-light border h-100 d-flex flex-column justify-content-between">
                                <div>
                                    <div className="fw-semibold text-dark mb-1">3. Evaluasi Program HCDP</div>
                                    <div className="text-muted" style={{ fontSize: '0.74rem' }}>
                                        <strong>{budget.pending_eval_count || 0}</strong> program bertarget tahun {year} belum memiliki catatan Evaluasi Form 7–9.
                                    </div>
                                </div>
                                {canHcdp && (
                                    <div className="mt-2 d-flex justify-content-end">
                                        {onNavigateTab ? (
                                            <button
                                                type="button"
                                                className="btn btn-outline-primary btn-sm py-1 px-2 d-inline-flex align-items-center justify-content-center"
                                                style={{ fontSize: '0.71rem', lineHeight: 1.25 }}
                                                onClick={() => onNavigateTab('hcdp')}
                                            >
                                                Buka HCDP (Form 7–9) &rarr;
                                            </button>
                                        ) : (
                                            <Link
                                                to="/admin/hcdp/"
                                                className="btn btn-outline-primary btn-sm py-1 px-2 d-inline-flex align-items-center justify-content-center"
                                                style={{ fontSize: '0.71rem', lineHeight: 1.25 }}
                                            >
                                                Buka HCDP (Form 7–9) &rarr;
                                            </Link>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* KPI Cards */}
            <div className="row g-2 mb-3">
                <div className="col-md-3 col-6">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body">
                            <div className="small text-muted">Kepatuhan ≥ 20 JP ({year})</div>
                            <div className="h3 fw-bold text-success mb-1">{jp.compliance_rate || 0}%</div>
                            <div className="small text-muted">
                                {jp.compliant || 0} / {jp.total_internal || 0} Pegawai Internal
                            </div>
                        </div>
                    </div>
                </div>
                <div className="col-md-3 col-6">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body">
                            <div className="small text-muted">Total Dokumen IDP ({year})</div>
                            <div className="h3 fw-bold text-primary mb-1">{idpSum.total_idps || 0}</div>
                            <div className="small text-muted">
                                Sah CLO/SKP: {idpQueue.approved_or_active || 0} &bull; Belum mulai JP: {jp.not_started || 0}
                            </div>
                        </div>
                    </div>
                </div>
                <div className="col-md-3 col-6">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body">
                            <div className="small text-muted">Est. Pagu HCDP ({year})</div>
                            <div className="h5 fw-bold mb-1">{formatRupiah(budget.annual_estimated_budget)}</div>
                            <div className="small text-muted">
                                Pagu 5 Thn: {formatRupiah(budget.estimated_budget)} ({budget.programs_count || 0} Prog.)
                            </div>
                        </div>
                    </div>
                </div>
                <div className="col-md-3 col-6">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body">
                            <div className="small text-muted">Serapan Anggaran ({year})</div>
                            <div className="h5 fw-bold text-info mb-1">{formatRupiah(budget.annual_realized_budget)}</div>
                            <div className="small text-muted">
                                Serapan {year}: <strong>{budget.annual_absorption_rate || 0}%</strong> (5 Thn: {budget.absorption_rate || 0}%)
                            </div>
                            {(Number(budget.cost_per_participant) > 0 || Number(budget.cost_per_jp) > 0 || Number(budget.roti_effectiveness_index) > 0) && (
                                <div className="mt-1 pt-1 border-top d-flex flex-wrap gap-1" style={{ fontSize: "0.7rem" }}>
                                    {Number(budget.cost_per_participant) > 0 && (
                                        <span className="badge bg-light text-dark border">
                                            Biaya/Org: {formatRupiah(budget.cost_per_participant)}
                                        </span>
                                    )}
                                    {Number(budget.cost_per_jp) > 0 && (
                                        <span className="badge bg-light text-dark border">
                                            Biaya/JP: {formatRupiah(budget.cost_per_jp)}
                                        </span>
                                    )}
                                    {Number(budget.roti_effectiveness_index) > 0 && (
                                        <span className="badge bg-success-subtle text-success border border-success-subtle">
                                            Indeks RoTI: {budget.roti_effectiveness_index}/5
                                        </span>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>
                </div>
            </div>

            {/* KPI Cards Baris 2: IKK, Kirkpatrick L1-L4, Re-entry Alumni S2/S3 */}
            <div className="row g-2 mb-3">
                <div className="col-md-4">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body">
                            <div className="d-flex justify-content-between align-items-center mb-1">
                                <span className="small text-muted fw-semibold">Indeks Kesenjangan Kompetensi (IKK)</span>
                                {(ikk.total_items || 0) === 0 ? (
                                    <span className="badge bg-secondary-subtle text-secondary">Belum Ada Data</span>
                                ) : (
                                    <span className={`badge ${(ikk.overall_ikk_index || 0) <= 30 ? 'bg-success' : (ikk.overall_ikk_index || 0) <= 60 ? 'bg-warning text-dark' : 'bg-danger'}`}>
                                        {(ikk.overall_ikk_index || 0) <= 30 ? 'Rendah / Optimal' : (ikk.overall_ikk_index || 0) <= 60 ? 'Sedang' : 'Tinggi (Prioritas)'}
                                    </span>
                                )}
                            </div>
                            <div className="h3 fw-bold text-dark mb-1">
                                {(ikk.total_items || 0) === 0 ? '-' : (ikk.overall_ikk_index || 0)}{' '}
                                <span className="fs-6 text-muted fw-normal">/ 100</span>
                            </div>
                            <div className="progress mb-2" style={{ height: '6px' }}>
                                <div
                                    className={`progress-bar ${(ikk.total_items || 0) === 0 ? 'bg-secondary' : (ikk.overall_ikk_index || 0) <= 30 ? 'bg-success' : (ikk.overall_ikk_index || 0) <= 60 ? 'bg-warning' : 'bg-danger'}`}
                                    style={{ width: `${(ikk.total_items || 0) === 0 ? 0 : Math.min(100, ikk.overall_ikk_index || 0)}%` }}
                                />
                            </div>
                            <div className="small text-muted">
                                Dihitung dari {ikk.total_items || 0} butir IDP ({year}) &bull; 0 = gap tuntas, 100 = gap tinggi.
                            </div>
                        </div>
                    </div>
                </div>
                <div className="col-md-5">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body">
                            <div className="small text-muted fw-semibold mb-2">Evaluasi Kirkpatrick Berlapis (Level 1–4)</div>
                            <div className="row g-2 text-center">
                                <div className="col-3">
                                    <div className="p-2 rounded bg-light h-100">
                                        <div className="small text-muted">L1 Reaction</div>
                                        <div className="fw-bold text-primary">{kirk.l1_reaction_avg || 0}<span className="small text-muted">/5</span></div>
                                        <div className="text-muted" style={{ fontSize: '0.65rem' }}>Ulasan LMS (≥4.0)</div>
                                    </div>
                                </div>
                                <div className="col-3">
                                    <div className="p-2 rounded bg-light h-100">
                                        <div className="small text-muted">L2 Learning</div>
                                        <div className="fw-bold text-info">{kirk.l2_learning_avg || 0}%</div>
                                        <div className="text-muted" style={{ fontSize: '0.65rem' }}>Kuis LMS (≥70%)</div>
                                    </div>
                                </div>
                                <div className="col-3">
                                    <div className="p-2 rounded bg-light h-100">
                                        <div className="small text-muted">L3 Behavior</div>
                                        <div className="fw-bold text-warning">{kirk.l3_behavior_avg || 0}<span className="small text-muted">/5</span></div>
                                        <div className="text-muted" style={{ fontSize: '0.65rem' }}>Atasan IDP (≥3.5)</div>
                                    </div>
                                </div>
                                <div className="col-3">
                                    <div className="p-2 rounded bg-light h-100">
                                        <div className="small text-muted">L4 Result</div>
                                        <div className="fw-bold text-success">{kirk.l4_result_avg || 0}<span className="small text-muted">/5</span></div>
                                        <div className="text-muted" style={{ fontSize: '0.65rem' }}>Dampak IKU (≥3.5)</div>
                                    </div>
                                </div>
                            </div>
                            <div className="small text-muted mt-2">Basis: {kirk.hcdp_eval_count || 0} evaluasi program HCDP &amp; triwulan IDP ({year})</div>
                        </div>
                    </div>
                </div>
                <div className="col-md-3">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body">
                            <div className="small text-muted fw-semibold mb-1">Re-entry &amp; Diseminasi S2/S3</div>
                            <div className="h3 fw-bold text-primary mb-1">{reentry.total || 0} <span className="fs-6 text-muted fw-normal">Alumni</span></div>
                            <div className="d-flex flex-wrap gap-1 small">
                                <span className="badge bg-secondary-subtle text-dark">Rencana: {reentry.planned || 0}</span>
                                <span className="badge bg-warning-subtle text-dark">Proses: {reentry.in_progress || 0}</span>
                                <span className="badge bg-success-subtle text-success">Selesai: {reentry.completed || 0}</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* IKK Breakdown per Kategori & Unit */}
            <div className="row g-3 mb-3">
                <div className="col-lg-5">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-header bg-white fw-semibold">IKK per Kategori Kompetensi ({year})</div>
                        <div className="card-body">
                            {(ikk.by_category || []).length === 0 ? (
                                <div className="text-center text-muted small py-3">Belum ada butir kompetensi IDP pada tahun {year}.</div>
                            ) : (ikk.by_category || []).map((c) => (
                                <div key={c.category} className="mb-3">
                                    <div className="d-flex justify-content-between small mb-1">
                                        <span className="fw-semibold">{c.category}</span>
                                        <span className="text-muted">IKK: <strong>{c.ikk_index}</strong> ({c.completed}/{c.total} selesai)</span>
                                    </div>
                                    <div className="progress" style={{ height: '8px' }}>
                                        <div
                                            className={`progress-bar ${c.ikk_index <= 30 ? 'bg-success' : c.ikk_index <= 60 ? 'bg-warning' : 'bg-danger'}`}
                                            style={{ width: `${Math.min(100, c.ikk_index)}%` }}
                                        />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
                <div className="col-lg-7">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
                            <span className="fw-semibold">Peringkat Kesenjangan Kompetensi (IKK) per Unit ({filteredIkkUnits.length})</span>
                            <input
                                type="search"
                                className="form-control form-control-sm"
                                style={{ width: '185px' }}
                                placeholder="Cari unit kerja..."
                                value={ikkUnitSearch}
                                onChange={(e) => { setIkkUnitSearch(e.target.value); setIkkUnitPage(1); }}
                            />
                        </div>
                        <div className="table-responsive">
                            <table className="table table-sm table-hover align-middle mb-0 small">
                                <thead className="table-light">
                                    <tr>
                                        <th className="text-center" style={{ width: '44px' }}>No.</th>
                                        <th>Unit Organisasi</th>
                                        <th className="text-center">Butir IDP</th>
                                        <th className="text-center">Gap Prioritas Tinggi</th>
                                        <th className="text-center">Selesai</th>
                                        <th className="text-center">Skor IKK</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {pagedIkkUnits.length === 0 ? (
                                        <tr><td colSpan="6" className="text-center py-4 text-muted">Belum ada data IKK unit kerja.</td></tr>
                                    ) : pagedIkkUnits.map((u, idx) => (
                                        <tr key={u.unit_name}>
                                            <td className="text-muted text-center">{(safeIkkPage - 1) * execPageSize + idx + 1}</td>
                                            <td className="fw-semibold">{u.unit_name}</td>
                                            <td className="text-center">{u.total_items}</td>
                                            <td className="text-center"><span className="badge bg-danger-subtle text-danger">{u.high_priority_gaps}</span></td>
                                            <td className="text-center">{u.completed_items}</td>
                                            <td className="text-center">
                                                <span className={`badge ${u.ikk_index <= 30 ? 'bg-success' : u.ikk_index <= 60 ? 'bg-warning text-dark' : 'bg-danger'}`}>
                                                    {u.ikk_index}
                                                </span>
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {filteredIkkUnits.length > 0 && (
                            <div className="card-footer bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                <div className="d-flex flex-wrap align-items-center gap-2">
                                    <span className="text-muted">Hal. {safeIkkPage}/{totalIkkPages} ({filteredIkkUnits.length})</span>
                                    <div className="d-flex align-items-center gap-1">
                                        <span className="text-muted">Baris:</span>
                                        <select
                                            className="form-select form-select-sm"
                                            style={{ width: 'auto' }}
                                            value={execPageSize}
                                            onChange={(e) => {
                                                setIkkUnitPage(1); setProgUnitPage(1); setAuditPage(1);
                                                setExecPageSize(Number(e.target.value));
                                            }}
                                        >
                                            {[10, 20, 50, 100].map((sz) => <option key={sz} value={sz}>{sz}</option>)}
                                        </select>
                                    </div>
                                </div>
                                <div className="btn-group btn-group-sm">
                                    <button type="button" className="btn btn-outline-secondary" disabled={safeIkkPage <= 1} onClick={() => setIkkUnitPage((p) => Math.max(1, p - 1))}>Sebelumnya</button>
                                    <button type="button" className="btn btn-outline-secondary" disabled={safeIkkPage >= totalIkkPages} onClick={() => setIkkUnitPage((p) => p + 1)}>Berikutnya</button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>

            {/* KPI Agregat 10-20-70 Tingkat Instansi */}
            {(data?.learning_mix_10_20_70?.by_method || []).length > 0 && (() => {
                const mix = data.learning_mix_10_20_70;
                return (
                    <div className="card border-0 shadow-sm mb-3">
                        <div className="card-header bg-white fw-semibold d-flex flex-wrap justify-content-between align-items-center gap-2">
                            <span>
                                <i className="fas fa-sliders-h text-primary me-2"></i>
                                KPI Agregat Pembelajaran 10–20–70 Tingkat Instansi ({year})
                            </span>
                            <span className="small text-muted fw-normal">
                                Total Rencana: <strong>{mix.total_target_jp || 0} JP</strong> &bull; Realisasi Sah: <strong className="text-success">{mix.total_realized_jp || 0} JP</strong>
                            </span>
                        </div>
                        <div className="card-body py-2">
                            <div className="row g-2">
                                {mix.by_method.map((m) => {
                                    const barCls = m.method === 'FORMAL' ? 'bg-primary' : m.method === 'SOCIAL' ? 'bg-info' : 'bg-success';
                                    const activeShare = (mix.total_realized_jp || 0) > 0 ? m.realized_share_pct : m.target_share_pct;
                                    return (
                                        <div key={m.method} className="col-md-4">
                                            <div className="p-2 rounded border bg-light h-100 small">
                                                <div className="d-flex justify-content-between align-items-center mb-1">
                                                    <span className="fw-bold text-dark">{m.label}</span>
                                                    <span className="badge bg-white text-dark border">
                                                        Porsi {(mix.total_realized_jp || 0) > 0 ? 'Realisasi' : 'Rencana'}: <strong>{activeShare}%</strong>
                                                    </span>
                                                </div>
                                                <div className="progress mb-1" style={{ height: '7px' }}>
                                                    <div className={`progress-bar ${barCls}`} style={{ width: `${Math.min(100, activeShare)}%` }} />
                                                </div>
                                                <div className="d-flex justify-content-between text-muted" style={{ fontSize: '0.72rem' }}>
                                                    <span>{m.items} butir IDP • Target: <strong>{m.target_jp} JP</strong> ({m.target_share_pct}%)</span>
                                                    <span>Real: <strong className="text-success">{m.realized_jp} JP</strong></span>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>
                );
            })()}

            {/* Peta Rumpun SKJ Teknis Persesjen 5/2023 */}
            {(data?.skj_domain_summary || []).length > 0 && (
                <div className="card border-0 shadow-sm mb-3">
                    <div className="card-header bg-white fw-semibold d-flex justify-content-between align-items-center">
                        <span>
                            <i className="fas fa-book text-primary me-2"></i>
                            Sebaran Kebutuhan per Rumpun SKJ Teknis (Persesjen 5/2023)
                        </span>
                        <span className="small text-muted fw-normal">Tahun {year}</span>
                    </div>
                    <div className="card-body py-2">
                        <div className="row g-2">
                            {data.skj_domain_summary.map((dom) => (
                                <div key={dom.code} className="col-md-6 col-xl-4">
                                    <div className="p-2 rounded border bg-light h-100 small">
                                        <div className="d-flex justify-content-between align-items-center mb-1">
                                            <span className="badge bg-primary">{dom.code}</span>
                                            <span className="text-muted" style={{ fontSize: '0.72rem' }}>
                                                {dom.idp_items_count} Butir IDP • {dom.target_jp} JP ({dom.realized_jp} Real.) • {dom.hcdp_needs_count} Gap HCDP
                                            </span>
                                        </div>
                                        <div className="fw-semibold text-dark" style={{ fontSize: '0.78rem' }}>{dom.name}</div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            <div className="row g-3">
                {/* Progres IDP per Unit Kerja */}
                <div className="col-lg-6">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
                            <span className="fw-semibold">Progres Penyusunan IDP per Unit ({filteredProgUnits.length})</span>
                            <input
                                type="search"
                                className="form-control form-control-sm"
                                style={{ width: '175px' }}
                                placeholder="Cari unit..."
                                value={progUnitSearch}
                                onChange={(e) => { setProgUnitSearch(e.target.value); setProgUnitPage(1); }}
                            />
                        </div>
                        <div className="table-responsive">
                            <table className="table table-sm table-hover align-middle mb-0 small">
                                <thead className="table-light">
                                    <tr>
                                        <th className="text-center" style={{ width: '44px' }}>No.</th>
                                        <th>Unit Organisasi</th>
                                        <th className="text-center">Total</th>
                                        <th className="text-center">Draf/Revisi</th>
                                        <th className="text-center">Proses Review</th>
                                        <th className="text-center">CLO / SKP</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {pagedProgUnits.length === 0 ? (
                                        <tr><td colSpan="6" className="text-center py-4 text-muted">Belum ada data IDP pada tahun {year}.</td></tr>
                                    ) : pagedProgUnits.map((u, idx) => (
                                        <tr key={u.unit_name}>
                                            <td className="text-muted text-center">{(safeProgUnitPage - 1) * execPageSize + idx + 1}</td>
                                            <td className="fw-semibold">{u.unit_name}</td>
                                            <td className="text-center">{u.total}</td>
                                            <td className="text-center"><span className="badge bg-secondary-subtle text-dark">{u.draft}</span></td>
                                            <td className="text-center"><span className="badge bg-warning-subtle text-dark">{u.in_review}</span></td>
                                            <td className="text-center"><span className="badge bg-success-subtle text-success">{u.approved_or_active}</span></td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                        {filteredProgUnits.length > 0 && (
                            <div className="card-footer bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                <div className="d-flex flex-wrap align-items-center gap-2">
                                    <span className="text-muted">Hal. {safeProgUnitPage}/{totalProgUnitPages} ({filteredProgUnits.length})</span>
                                    <div className="d-flex align-items-center gap-1">
                                        <span className="text-muted">Baris:</span>
                                        <select
                                            className="form-select form-select-sm"
                                            style={{ width: 'auto' }}
                                            value={execPageSize}
                                            onChange={(e) => {
                                                setIkkUnitPage(1); setProgUnitPage(1); setAuditPage(1);
                                                setExecPageSize(Number(e.target.value));
                                            }}
                                        >
                                            {[10, 20, 50, 100].map((sz) => <option key={sz} value={sz}>{sz}</option>)}
                                        </select>
                                    </div>
                                </div>
                                <div className="btn-group btn-group-sm">
                                    <button type="button" className="btn btn-outline-secondary" disabled={safeProgUnitPage <= 1} onClick={() => setProgUnitPage((p) => Math.max(1, p - 1))}>Sebelumnya</button>
                                    <button type="button" className="btn btn-outline-secondary" disabled={safeProgUnitPage >= totalProgUnitPages} onClick={() => setProgUnitPage((p) => p + 1)}>Berikutnya</button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Audit Trail Tata Kelola Corpu */}
                <div className="col-lg-6">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-header bg-white d-flex flex-wrap justify-content-between align-items-center gap-2">
                            <span className="fw-semibold">Audit Trail Tata Kelola Corpu ({filteredAudits.length})</span>
                            <div className="d-flex flex-wrap gap-1 align-items-center ms-auto">
                                <select
                                    className="form-select form-select-sm"
                                    style={{ width: 'auto' }}
                                    value={auditCategory}
                                    onChange={(e) => { setAuditCategory(e.target.value); setAuditPage(1); }}
                                >
                                    <option value="ALL">Semua Aksi</option>
                                    <option value="EVIDENCE_OK">Bukti Sah</option>
                                    <option value="REJECTED">Ditolak</option>
                                    <option value="KK">Verifikasi KK</option>
                                    <option value="CLO">Sah CLO</option>
                                    <option value="REVISION">Revisi</option>
                                    <option value="HCDP">HCDP / Lainnya</option>
                                </select>
                                <input
                                    type="search"
                                    className="form-control form-control-sm"
                                    style={{ width: '165px' }}
                                    placeholder="Cari aktor/aktivitas..."
                                    value={auditSearch}
                                    onChange={(e) => { setAuditSearch(e.target.value); setAuditPage(1); }}
                                />
                            </div>
                        </div>
                        <div className="table-responsive">
                            <table className="table table-sm table-hover align-middle mb-0 small">
                                <thead className="table-light">
                                    <tr>
                                        <th className="text-center" style={{ width: '44px' }}>No.</th>
                                        <th>Waktu</th>
                                        <th>Aktor</th>
                                        <th>Aktivitas</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {pagedAudits.length === 0 ? (
                                        <tr><td colSpan="4" className="text-center py-4 text-muted">Belum ada catatan audit trail Corpu sesuai filter.</td></tr>
                                    ) : pagedAudits.map((a, idx) => {
                                        const badge = getAuditBadge(a);
                                        return (
                                            <tr key={a.id}>
                                                <td className="text-muted text-center">{(safeAuditPage - 1) * execPageSize + idx + 1}</td>
                                                <td className="text-muted" style={{ whiteSpace: 'nowrap', fontSize: '0.72rem' }}>
                                                    {new Date(a.timestamp).toLocaleString('id-ID')}
                                                </td>
                                                <td className="fw-semibold">{a.actor}</td>
                                                <td>
                                                    <div className="d-flex flex-wrap align-items-center gap-1">
                                                        <span className={`badge ${badge.cls}`} style={{ fontSize: '0.67rem' }}>{badge.label}</span>
                                                        <span>{a.title}</span>
                                                    </div>
                                                    <div className="text-muted" style={{ fontSize: '0.72rem' }}>{a.description}</div>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                        {filteredAudits.length > 0 && (
                            <div className="card-footer bg-white d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                                <div className="d-flex flex-wrap align-items-center gap-2">
                                    <span className="text-muted">Hal. {safeAuditPage}/{totalAuditPages} ({filteredAudits.length})</span>
                                    <div className="d-flex align-items-center gap-1">
                                        <span className="text-muted">Baris:</span>
                                        <select
                                            className="form-select form-select-sm"
                                            style={{ width: 'auto' }}
                                            value={execPageSize}
                                            onChange={(e) => {
                                                setIkkUnitPage(1); setProgUnitPage(1); setAuditPage(1);
                                                setExecPageSize(Number(e.target.value));
                                            }}
                                        >
                                            {[10, 20, 50, 100].map((sz) => <option key={sz} value={sz}>{sz}</option>)}
                                        </select>
                                    </div>
                                </div>
                                <div className="btn-group btn-group-sm">
                                    <button type="button" className="btn btn-outline-secondary" disabled={safeAuditPage <= 1} onClick={() => setAuditPage((p) => Math.max(1, p - 1))}>Sebelumnya</button>
                                    <button type="button" className="btn btn-outline-secondary" disabled={safeAuditPage >= totalAuditPages} onClick={() => setAuditPage((p) => p + 1)}>Berikutnya</button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
}

export default CorpuExecutiveDashboard;
