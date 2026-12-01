import React, { useState, useEffect } from "react";
import { createPortal } from "react-dom";
import apiInstance from "../../utils/axios";
import UserData from "../../views/plugin/UserData";
import "./StudentLearningReportModal.css";

function StudentLearningReportModal({ show, onClose, courseId, courseTitle }) {
    const [report, setReport] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState(null);

    // Lock body scroll and listen for Escape key
    useEffect(() => {
        if (!show) return;

        const originalOverflow = document.body.style.overflow;
        document.body.style.overflow = "hidden";

        const handleKeyDown = (e) => {
            if (e.key === "Escape") {
                onClose();
            }
        };
        window.addEventListener("keydown", handleKeyDown);

        return () => {
            document.body.style.overflow = originalOverflow;
            window.removeEventListener("keydown", handleKeyDown);
        };
    }, [show, onClose]);

    useEffect(() => {
        if (!show || !courseId) return;

        let isMounted = true;
        const fetchReport = async () => {
            try {
                setLoading(true);
                setError(null);
                const res = await apiInstance.get(`student/course/${courseId}/learning-report/`);
                if (isMounted && res.data) {
                    setReport(res.data);
                }
            } catch (err) {
                if (isMounted) {
                    console.error("Gagal memuat rapor hasil belajar siswa:", err);
                    setError(err.response?.data?.error || "Gagal memuat data rapor hasil belajar.");
                }
            } finally {
                if (isMounted) {
                    setLoading(false);
                }
            }
        };

        fetchReport();

        return () => {
            isMounted = false;
        };
    }, [show, courseId]);

    if (!show) return null;

    const user = UserData();
    const studentName = user?.full_name || user?.username || "Aparatur Setjen DPD RI";

    const getBadgeClass = (badge) => {
        if (badge === "success") return "bg-success text-white";
        if (badge === "primary") return "bg-primary text-white";
        if (badge === "warning") return "bg-warning text-dark";
        if (badge === "info") return "bg-info text-white";
        return "bg-secondary text-white";
    };

    const modalContent = (
        <div className="slr-modal-overlay" onClick={onClose}>
            <div className="slr-modal-container" onClick={(e) => e.stopPropagation()}>
                {/* Header Modal */}
                <div className="slr-modal-header">
                    <div className="d-flex align-items-center gap-2">
                        <i className="fas fa-award fs-5 text-light"></i>
                        <div>
                            <h6 className="mb-0 fw-bold text-white">
                                Rapor Capaian Pembelajaran & Akuisisi Kompetensi
                            </h6>
                            <small className="text-white-50" style={{ fontSize: "0.72rem" }}>
                                Evaluasi Kirkpatrick Level 2 • Metode Baku N-Gain Hake
                            </small>
                        </div>
                    </div>
                    <div className="d-flex align-items-center gap-2 ms-auto justify-content-end text-end">
                        <span className="slr-instansi-pill text-end">
                            <i className="fas fa-check-circle me-1"></i> LAN RI Standard
                        </span>
                        <button
                            type="button"
                            className="btn btn-sm text-white-50 p-0 fs-5 border-0 ms-1"
                            onClick={onClose}
                            title="Tutup"
                        >
                            <i className="fas fa-times"></i>
                        </button>
                    </div>
                </div>

                {/* Modal Body */}
                <div className="slr-modal-body">
                    {loading || (!report && !error) ? (
                        <div className="text-center py-5">
                            <div className="spinner-border text-success mb-2"></div>
                            <p className="text-muted small mb-0">Memuat Rapor Hasil Belajar Anda...</p>
                        </div>
                    ) : error ? (
                        <div className="alert alert-danger py-2 px-3 small my-3" role="alert">
                            <i className="fas fa-exclamation-triangle me-2"></i>
                            {error}
                        </div>
                    ) : (
                        <>
                            {/* Course & Student Header Strip */}
                            <div className="slr-course-title-strip">
                                <div className="d-flex justify-content-between align-items-center flex-wrap gap-1">
                                    <div>
                                        <small className="text-muted" style={{ fontSize: "0.72rem" }}>NAMA PESERTA / APARATUR</small>
                                        <h6 className="mb-0 fw-bold text-dark">{studentName}</h6>
                                    </div>
                                    <div className="text-end ms-auto">
                                        <small className="text-muted d-block text-end" style={{ fontSize: "0.72rem" }}>Kursus LMSetjen DPD RI</small>
                                        <div className="fw-semibold text-success small text-end">{courseTitle || report?.course_title || "Pelatihan Mandiri"}</div>
                                    </div>
                                </div>
                            </div>

                            {/* 3-Column Score Flow: Pre-test -> Post-test -> Delta */}
                            <div className="row g-2 mb-3">
                                <div className="col-4">
                                    <div className="slr-stat-box">
                                        <span className="slr-stat-label">Pre-Test (Baseline)</span>
                                        <div className="slr-stat-number text-slate-700">
                                            {report?.has_pre && report?.pre_test_score != null ? report.pre_test_score : "-"}
                                        </div>
                                        <span className="slr-stat-sub">
                                            {report?.has_pre ? "Kompetensi Awal" : "Belum Dikerjakan"}
                                        </span>
                                    </div>
                                </div>
                                <div className="col-4">
                                    <div className="slr-stat-box border-success-subtle">
                                        <span className="slr-stat-label">Post-Test (Akhir)</span>
                                        <div className="slr-stat-number text-success">
                                            {report?.has_post && report?.post_test_score != null ? report.post_test_score : "-"}
                                        </div>
                                        <span className="slr-stat-sub">
                                            {report?.has_post ? (report?.is_passed ? "Lulus Passing Grade" : "Belum Lulus") : "Menunggu Ujian"}
                                        </span>
                                    </div>
                                </div>
                                <div className="col-4">
                                    <div className="slr-stat-box">
                                        <span className="slr-stat-label">Lonjakan Nilai (Δ)</span>
                                        <div className="slr-stat-number text-primary">
                                            {report?.raw_gain != null ? (report.raw_gain > 0 ? `+${report.raw_gain}` : report.raw_gain) : "-"}
                                        </div>
                                        <span className="slr-stat-sub">
                                            {report?.raw_gain != null ? "Poin Peningkatan" : "-"}
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* N-Gain Hero Banner */}
                            <div className="slr-gain-hero">
                                <div>
                                    <div className="d-flex align-items-center gap-2 mb-1">
                                        <i className="fas fa-chart-line text-success"></i>
                                        <span className="fw-bold text-success" style={{ fontSize: "0.82rem" }}>
                                            Indeks Efektivitas N-Gain (Hake's Formula)
                                        </span>
                                    </div>
                                    <div className="slr-gain-score-wrap">
                                        <span className="slr-gain-big">
                                            {report?.normalized_gain != null ? report.normalized_gain : "-"}
                                        </span>
                                        {report?.normalized_gain != null && (
                                            <span className="fw-bold text-success" style={{ fontSize: "1.1rem" }}>%</span>
                                        )}
                                    </div>
                                    <div className="text-muted mt-1" style={{ fontSize: "0.72rem" }}>
                                        Formula: <code>g = (Post - Pre) / (100 - Pre) × 100%</code>
                                    </div>
                                </div>

                                <div className="text-end">
                                    <span className="d-block text-muted mb-1" style={{ fontSize: "0.72rem" }}>Predikat Efektivitas:</span>
                                    <span className={`badge ${getBadgeClass(report?.gain_badge)} py-2 px-3 fs-6 shadow-sm`}>
                                        {report?.gain_status || "Belum Terukur"}
                                    </span>
                                </div>
                            </div>

                            {/* Benchmark Kriteria Standar LAN RI */}
                            <div className="slr-benchmark-card">
                                <h6 className="fw-bold text-dark mb-2" style={{ fontSize: "0.8rem" }}>
                                    <i className="fas fa-ruler-combined text-primary me-2"></i>
                                    Kriteria Interpretasi Efektivitas Pembelajaran (Standar LAN RI)
                                </h6>
                                <div className="slr-benchmark-row">
                                    <span>
                                        <i className="fas fa-circle text-success me-1" style={{ fontSize: "0.55rem" }}></i>
                                        <strong>g ≥ 70%</strong>: Efektivitas Sangat Tinggi
                                    </span>
                                    <span className="text-muted">Peningkatan penguasaan materi sangat optimal</span>
                                </div>
                                <div className="slr-benchmark-row">
                                    <span>
                                        <i className="fas fa-circle text-primary me-1" style={{ fontSize: "0.55rem" }}></i>
                                        <strong>30% ≤ g &lt; 70%</strong>: Efektivitas Sedang
                                    </span>
                                    <span className="text-muted">Peningkatan pemahaman materi memadai</span>
                                </div>
                                <div className="slr-benchmark-row">
                                    <span>
                                        <i className="fas fa-circle text-warning me-1" style={{ fontSize: "0.55rem" }}></i>
                                        <strong>g &lt; 30%</strong>: Peningkatan Terbatas
                                    </span>
                                    <span className="text-muted">Disarankan pendalaman materi mandiri</span>
                                </div>
                            </div>

                            {/* Ketuntasan Modul Pembelajaran */}
                            <div className="row g-2 mb-3">
                                <div className="col-6">
                                    <div className="p-2 bg-light rounded border text-center">
                                        <small className="text-muted d-block" style={{ fontSize: "0.7rem" }}>KETUNTASAN MATERI</small>
                                        <span className="fw-bold text-dark" style={{ fontSize: "0.95rem" }}>
                                            {report?.completion_percentage || 0}% Selesai
                                        </span>
                                    </div>
                                </div>
                                <div className="col-6">
                                    <div className="p-2 bg-light rounded border text-center">
                                        <small className="text-muted d-block" style={{ fontSize: "0.7rem" }}>KUIS PEMBELAJARAN</small>
                                        <span className="fw-bold text-dark" style={{ fontSize: "0.95rem" }}>
                                            {report?.regular_quizzes_passed || 0} / {report?.regular_quizzes_total || 0} Kuis Lulus
                                        </span>
                                    </div>
                                </div>
                            </div>

                            {/* Catatan Resmi Penjaminan Mutu */}
                            <div className="slr-official-note">
                                <div className="d-flex align-items-start gap-2">
                                    <i className="fas fa-info-circle fs-6 mt-1 flex-shrink-0 text-success"></i>
                                    <div>
                                        <strong>Catatan Penjaminan Mutu Kursus LMSetjen DPD RI:</strong>
                                        <div className="mt-1">
                                            Rapor perolehan kompetensi ini tercatat secara permanen dalam pangkalan data
                                            Bagian Pengembangan SDM Sekretariat Jenderal Dewan Perwakilan Daerah RI sebagai bukti
                                            akuntabilitas efektivitas pelatihan aparatur.
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </>
                    )}
                </div>

                {/* Footer Modal */}
                <div className="slr-modal-footer">
                    <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary px-3"
                        onClick={onClose}
                    >
                        <i className="fas fa-times me-1"></i> Tutup
                    </button>
                    <button
                        type="button"
                        className="btn btn-sm btn-success px-3 shadow-sm fw-semibold"
                        onClick={() => window.print()}
                    >
                        <i className="fas fa-print me-1"></i> Cetak Rapor
                    </button>
                </div>
            </div>
        </div>
    );

    return createPortal(modalContent, document.body);
}

export default StudentLearningReportModal;
