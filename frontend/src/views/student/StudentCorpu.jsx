import React, { useState, useEffect } from 'react';
import BaseHeader from '../partials/BaseHeader';
import Footer from '../partials/Footer';
import Sidebar from './Partials/Sidebar';
import Header from './Partials/Header';
import { useSidebarCollapse } from './Partials/useSidebarCollapse';
import api from '../../utils/useAxios';
import { HCDPWorkspacePanel } from '../admin/HCDPAdmin';
import { CorpuIDPVerificationPanel } from '../admin/CorpuIDPVerificationAdmin';
import CorpuExecutiveDashboard from '../../components/Corpu/CorpuExecutiveDashboard';
import CorpuLearningCalendarPanel from '../../components/Corpu/CorpuLearningCalendarPanel';
import './Dashboard.css';
import './StudentIDP.css';

function StudentCorpu() {
    const isCollapsed = useSidebarCollapse();
    const [roleInfo, setRoleInfo] = useState(null);
    const [loading, setLoading] = useState(true);
    const [activeTab, setActiveTab] = useState('');
    const [showCorpuGlossary, setShowCorpuGlossary] = useState(true);

    useEffect(() => {
        let mounted = true;
        api.get('corpu/my-roles/')
            .then((res) => {
                if (!mounted) return;
                const data = res.data || {};
                setRoleInfo(data);
                const codes = data.role_codes || [];
                const canHcdp = data.is_super_admin || codes.some((c) => ['DEWAN_PENGARAH', 'PPK', 'CLO'].includes(c));
                const canVerify = data.is_super_admin || codes.some((c) => ['KELOMPOK_KEAHLIAN', 'CLO', 'DEWAN_PENGARAH'].includes(c));
                if (canHcdp) setActiveTab('hcdp');
                else if (canVerify) setActiveTab('verify');
            })
            .catch(() => {
                if (mounted) setRoleInfo({ role_codes: [] });
            })
            .finally(() => {
                if (mounted) setLoading(false);
            });
        return () => { mounted = false; };
    }, []);

    useEffect(() => {
        const refreshRoles = () => {
            api.get('corpu/my-roles/')
                .then((res) => setRoleInfo(res.data || {}))
                .catch(() => {});
        };
        window.addEventListener('corpu-alerts-updated', refreshRoles);
        return () => window.removeEventListener('corpu-alerts-updated', refreshRoles);
    }, []);

    const codes = roleInfo?.role_codes || [];
    const canHcdp = Boolean(roleInfo?.is_super_admin || codes.some((c) => ['DEWAN_PENGARAH', 'PPK', 'CLO'].includes(c)));
    const canVerify = Boolean(roleInfo?.is_super_admin || codes.some((c) => ['KELOMPOK_KEAHLIAN', 'CLO', 'DEWAN_PENGARAH'].includes(c)));

    return (
        <>
            <BaseHeader />
            <section className="dashboard-page modern-dashboard-page bg-light">
                <div className="container">
                    <Header />
                    <div className="row mt-0">
                        <Sidebar />
                        <div className={`col-lg-9 col-md-8 col-12 ${isCollapsed ? 'sidebar-collapsed-adapted' : ''}`}>
                            {loading ? (
                                <div className="card border-0 shadow-sm p-5 text-center">Memuat hak akses ASN Corpu...</div>
                            ) : !canHcdp && !canVerify ? (
                                <div className="card border-0 shadow-sm p-4">
                                    <h5 className="fw-bold text-warning">Akses Terbatas ASN Corpu</h5>
                                    <p className="text-muted small mb-0">
                                        Menu ini khusus untuk pejabat/tim pelaksana yang ditugaskan sebagai <strong>Dewan Pengarah Pembelajaran</strong>, <strong>PPK</strong>, <strong>CLO</strong>, atau <strong>Kelompok Keahlian</strong>.
                                    </p>
                                </div>
                            ) : (
                                <>
                                    {/* Compact Corpu Hero Strip */}
                                    <div className="idp-hero-strip py-2 px-3 mb-2">
                                        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                            <div>
                                                <h5 className="fw-bold text-white mb-0">
                                                    <i className="fas fa-university me-2"></i>
                                                    ASN Corporate University — HCDP &amp; Tata Kelola
                                                </h5>
                                                <div className="small opacity-75">
                                                    Integrasi Rencana Pengembangan Kompetensi Instansi (Kepka LAN 604/2025) &amp; Verifikasi IDP
                                                </div>
                                            </div>
                                            <div className="d-flex flex-wrap gap-1">
                                                {(roleInfo?.roles || []).map((r) => (
                                                    <span key={r.id} className="badge bg-light text-dark">
                                                        {r.role_type_display}{r.is_chief ? ' (Ketua)' : ''}
                                                    </span>
                                                ))}
                                                {roleInfo?.is_super_admin && (
                                                    <span className="badge bg-warning text-dark">Super Admin</span>
                                                )}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="idp-compact-tabs">
                                        {canHcdp && (
                                            <button
                                                className={`idp-compact-tab-btn ${activeTab === 'hcdp' ? 'active' : ''}`}
                                                onClick={() => setActiveTab('hcdp')}
                                            >
                                                <i className="fas fa-sitemap me-1"></i>
                                                HCDP Instansi (604/2025)
                                                {(roleInfo?.idp_alerts?.hcdp_eval_pending_count || 0) > 0 && (
                                                    <span
                                                        className="badge bg-danger rounded-pill ms-1"
                                                        style={{ fontSize: '0.68rem' }}
                                                        title="Program HCDP tahun berjalan belum dievaluasi (Form 7–9)"
                                                    >
                                                        {roleInfo.idp_alerts.hcdp_eval_pending_count}
                                                    </span>
                                                )}
                                            </button>
                                        )}
                                        {canVerify && (
                                            <button
                                                className={`idp-compact-tab-btn ${activeTab === 'verify' ? 'active' : ''}`}
                                                onClick={() => setActiveTab('verify')}
                                            >
                                                <i className="fas fa-clipboard-check me-1"></i>
                                                Verifikasi IDP (Kel. Keahlian &amp; CLO)
                                                {(roleInfo?.idp_alerts?.corpu_verify_pending_count || 0) > 0 && (
                                                    <span className="badge bg-danger rounded-pill ms-1" style={{ fontSize: '0.68rem' }}>
                                                        {roleInfo.idp_alerts.corpu_verify_pending_count}
                                                    </span>
                                                )}
                                            </button>
                                        )}
                                        <button
                                            className={`idp-compact-tab-btn ${activeTab === 'analytics' ? 'active' : ''}`}
                                            onClick={() => setActiveTab('analytics')}
                                        >
                                            <i className="fas fa-chart-pie me-1"></i>
                                            Analitik Eksekutif &amp; Audit Trail
                                        </button>
                                        <button
                                            className={`idp-compact-tab-btn ${activeTab === 'calendar' ? 'active' : ''}`}
                                            onClick={() => setActiveTab('calendar')}
                                        >
                                            <i className="fas fa-calendar-alt me-1"></i>
                                            Kalender &amp; Kurikulum Wajib
                                        </button>
                                    </div>

                                    {/* Panduan & Kamus Singkatan / Istilah Corpu */}
                                    <div className="alert alert-primary bg-primary-subtle border-primary-subtle py-2 px-3 mb-3 small text-dark">
                                        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2">
                                            <div className="fw-bold">
                                                <i className="fas fa-book-open text-primary me-1"></i>
                                                Kamus Singkatan &amp; Istilah ASN Corpu / HCDP
                                            </div>
                                            <button
                                                type="button"
                                                className="btn btn-outline-primary btn-sm py-0 px-2"
                                                style={{ fontSize: '0.72rem' }}
                                                onClick={() => setShowCorpuGlossary((prev) => !prev)}
                                            >
                                                {showCorpuGlossary ? 'Sembunyikan Kamus Istilah' : 'Lihat Kamus Singkatan & Istilah (12)'}
                                            </button>
                                        </div>
                                        {showCorpuGlossary && (
                                            <div className="row g-1 mt-2 pt-2 border-top border-primary-subtle" style={{ fontSize: '0.74rem' }}>
                                                {[
                                                    { term: 'ASN Corpu', full: 'ASN Corporate University (Universitas Korporasi ASN)', desc: 'Sistem pembelajaran terintegrasi instansi untuk menyelaraskan kompetensi pegawai dengan strategi Setjen DPD RI.' },
                                                    { term: 'HCDP', full: 'Human Capital Development Plan (Rencana Pengembangan Kompetensi Instansi)', desc: 'Dokumen induk pengembangan kompetensi tingkat instansi sesuai Kepka LAN 604/2025 & Persesjen HCDP.' },
                                                    { term: 'Dewan Pengarah / PPK', full: 'Pejabat Pembina Kepegawaian', desc: 'Unsur pimpinan pengarah kebijakan pembelajaran instansi (Sekretaris Jenderal DPD RI).' },
                                                    { term: 'CLO', full: 'Chief Learning Officer (Pejabat Pengelola Pembelajaran)', desc: 'Pejabat pengelola Corpu/PKSDM yang mengoordinasikan HCDP dan memberikan persetujuan akhir IDP.' },
                                                    { term: 'Kelompok Keahlian (KK)', full: 'Tim Pakar / Pejabat Fungsional Bidang', desc: 'Memverifikasi kesesuaian substansi teknis, bukti pembelajaran eksternal, dan konversi JP/RPL pada IDP.' },
                                                    { term: 'RAP Unit Kerja', full: 'Rencana Aksi Pembelajaran Unit Kerja', desc: 'Konsolidasi kebutuhan & program belajar seluruh pegawai per unit kerja untuk 1 tahun anggaran (Pasal 5 Persesjen).' },
                                                    { term: 'IKK', full: 'Indeks Kesenjangan Kompetensi', desc: 'Skor/persentase selisih antara Standar Kompetensi Jabatan (SKJ) dan kompetensi pegawai saat ini.' },
                                                    { term: 'Kirkpatrick Level 1–4', full: 'Evaluasi Pelatihan 4 Tingkat', desc: 'L1 Reaction (Kepuasan), L2 Learning (Pemahaman), L3 Behavior (Penerapan di kerja), L4 Result (Dampak kinerja/IKU).' },
                                                    { term: 'Re-entry Program', full: 'Program Penempatan Kembali & Diseminasi Alumni', desc: 'Pemantauan kontribusi & berbagi pengetahuan (knowledge sharing) bagi alumni Tugas Belajar S2/S3 (Pasal 7 Persesjen).' },
                                                    { term: 'RPL', full: 'Rekognisi Pembelajaran Lampau', desc: 'Pengakuan resmi atas pelatihan/sertifikat dari luar LMS untuk dikonversi menjadi realisasi JP.' },
                                                    { term: 'Formulir 1–9 HCDP', full: 'Matriks Standar Kepka LAN 604/2025', desc: 'Rangkaian formulir: Mandat Strategis (F1), Kebutuhan (F2–3), Program Belajar (F4–6), dan Evaluasi (F7–9).' },
                                                    { term: 'Audit Trail', full: 'Jejak Audit Tata Kelola', desc: 'Rekaman riwayat perubahan status, verifikasi, dan persetujuan IDP/HCDP untuk akuntabilitas.' },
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

                                    {activeTab === 'hcdp' && canHcdp && <HCDPWorkspacePanel />}
                                    {activeTab === 'verify' && canVerify && <CorpuIDPVerificationPanel />}
                                    {activeTab === 'analytics' && (
                                        <CorpuExecutiveDashboard
                                            canHcdp={canHcdp}
                                            canVerify={canVerify}
                                            canAudit20Jp={Boolean(roleInfo?.is_super_admin)}
                                            onNavigateTab={(tabName) => setActiveTab(tabName)}
                                        />
                                    )}
                                    {activeTab === 'calendar' && <CorpuLearningCalendarPanel canManage={canHcdp} />}
                                </>
                            )}
                        </div>
                    </div>
                </div>
            </section>
            <Footer />
        </>
    );
}

export default StudentCorpu;
