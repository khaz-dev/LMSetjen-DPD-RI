import React, { useState, useEffect } from "react";
import apiInstance from "../../utils/axios";
import "./KirkpatrickAnalyticsView.css";

const DIMENSION_CONFIG = [
    {
        key: "material",
        label: "Materi & Relevansi Tupoksi",
        icon: "fas fa-book-open",
        color: "#0284c7",
        bg: "rgba(2, 132, 199, 0.08)",
        border: "#bae6fd",
        description: "Relevansi dengan tupoksi DPD RI, kejelasan sistematika modul, dan kedalaman studi kasus."
    },
    {
        key: "instructor",
        label: "Kualitas Pengajar / Fasilitator",
        icon: "fas fa-chalkboard-teacher",
        color: "#059669",
        bg: "rgba(5, 150, 105, 0.08)",
        border: "#a7f3d0",
        description: "Penguasaan materi, metode penyampaian komunikatif, dan interaksi responsif di forum Q&A."
    },
    {
        key: "platform",
        label: "Sarana & Platform LMS DPD RI",
        icon: "fas fa-laptop-code",
        color: "#d97706",
        bg: "rgba(217, 119, 6, 0.08)",
        border: "#fde68a",
        description: "Kemudahan navigasi antarmuka web, kelancaran akses, dan kejernihan media video/dokumen."
    },
    {
        key: "impact",
        label: "Kemanfaatan & Dampak Awal",
        icon: "fas fa-chart-line",
        color: "#7c3aed",
        bg: "rgba(124, 58, 237, 0.08)",
        border: "#ddd6fe",
        description: "Peningkatan pemahaman kerja kedinasan dan rekomendasi pelatihan bagi rekan di unit lain."
    }
];

const QUESTION_LABELS = {
    q1_material_relevance: "1.1 Relevansi materi dengan tugas dan fungsi di lingkungan DPD RI",
    q2_material_clarity: "1.2 Sistematika penyajian dan kejelasan modul materi",
    q3_material_depth: "1.3 Kedalaman materi dan contoh studi kasus kontekstual",
    q4_instructor_mastery: "2.1 Penguasaan materi secara komprehensif oleh pengajar",
    q5_instructor_delivery: "2.2 Kemampuan penyampaian pengajar komunikatif & interaktif",
    q6_instructor_interaction: "2.3 Responsivitas pengajar dalam forum tanya-jawab / Q&A",
    q7_platform_usability: "3.1 Kelancaran akses dan kemudahan navigasi platform LMSetjen",
    q8_platform_media_quality: "3.2 Kualitas video, dokumen pembelajaran, dan media ajar",
    q9_learning_impact: "4.1 Peningkatan pemahaman dan kompetensi kerja pasca-pelatihan",
    q10_recommendation: "4.2 Rekomendasi pelatihan kepada pegawai/unit lain di DPD RI",
};

function KirkpatrickAnalyticsView({ courseId, courseTitle }) {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [feedbackFilter, setFeedbackFilter] = useState("all"); // 'all' | 'positive' | 'improvement'
    const [showAllQuestions, setShowAllQuestions] = useState(false);

    useEffect(() => {
        const fetchAnalytics = async () => {
            if (!courseId) return;
            try {
                setLoading(true);
                const res = await apiInstance.get(`course/evaluation-analytics/${courseId}/`);
                if (res.data) {
                    setData(res.data);
                }
            } catch (err) {
                console.error("Gagal memuat analitik evaluasi Kirkpatrick:", err);
            } finally {
                setLoading(false);
            }
        };

        fetchAnalytics();
    }, [courseId]);

    if (loading) {
        return (
            <div className="text-center py-5">
                <div className="spinner-border text-primary mb-3"></div>
                <p className="text-muted small">Memuat Rekapitulasi Evaluasi Kirkpatrick Level 1...</p>
            </div>
        );
    }

    const totalRespondents = data?.total_respondents || 0;
    const avgScore = Number(data?.average_score || 0);
    const satisfactionPct = Number(data?.satisfaction_percentage || 0);

    const getSatisfactionBadge = (score) => {
        if (score >= 4.5) return { label: "Sangat Memuaskan", color: "bg-success text-white" };
        if (score >= 3.75) return { label: "Memuaskan", color: "bg-primary text-white" };
        if (score >= 3.0) return { label: "Cukup Memuaskan", color: "bg-warning text-dark" };
        return { label: "Perlu Peningkatan", color: "bg-danger text-white" };
    };

    const satBadge = getSatisfactionBadge(avgScore);

    return (
        <div className="kirkpatrick-analytics-container">
            {/* 1. Header Banner */}
            <div className="kpa-header-banner mb-3">
                <div className="d-flex align-items-center justify-content-between flex-wrap gap-2">
                    <div className="d-flex align-items-center gap-2">
                        <span className="kpa-instansi-pill">
                            <i className="fas fa-building-columns me-1"></i> Bagian Pengembangan SDM
                        </span>
                        <span className="badge bg-light text-dark border">
                            Model Evaluasi Kirkpatrick Level 1 (Reaction)
                        </span>
                    </div>
                    <span className="text-white-50 small">
                        Standar Evaluasi Kediklatan Sekretariat Jenderal DPD RI
                    </span>
                </div>
            </div>

            {totalRespondents === 0 ? (
                /* Empty state */
                <div className="kpa-empty-state card text-center py-5 px-4 mb-3">
                    <div className="empty-icon-wrap mb-3 mx-auto">
                        <i className="fas fa-clipboard-question fa-3x text-muted"></i>
                    </div>
                    <h5 className="fw-bold text-slate-800 mb-2">Belum Ada Respon Evaluasi Reaksi</h5>
                    <p className="text-muted small max-w-lg mx-auto mb-3">
                        Kuesioner Evaluasi Kirkpatrick Level 1 menjadi prasyarat wajib penerbitan sertifikat.
                        Begitu peserta menuntaskan seluruh modul dan kuis, data kepuasan peserta akan teragregasi secara otomatis di halaman ini.
                    </p>
                    <div className="d-inline-flex align-items-center justify-content-center gap-2 p-2 rounded bg-light border text-muted small mx-auto">
                        <i className="fas fa-info-circle text-primary"></i>
                        <span>Instrumen baku memuat 10 butir pertanyaan skala Likert 1–5 serta 2 umpan balik kualitatif.</span>
                    </div>
                </div>
            ) : (
                <>
                    {/* 2. Executive Hero Metrics Grid */}
                    <div className="row g-3 mb-3">
                        {/* Overall IKP Card */}
                        <div className="col-lg-4 col-md-5">
                            <div className="kpa-metric-card kpa-hero-score-card h-100">
                                <div className="d-flex justify-content-between align-items-center mb-1">
                                    <span className="kpa-card-subtitle">Indeks Kepuasan (IKP)</span>
                                    <span className={`badge ${satBadge.color} px-2 py-1`}>
                                        {satBadge.label}
                                    </span>
                                </div>
                                <div className="kpa-big-number">
                                    {avgScore.toFixed(2)}
                                    <span className="kpa-max-num">/ 5.00</span>
                                </div>
                                <div className="kpa-stars-row mb-2">
                                    {[1, 2, 3, 4, 5].map((star) => (
                                        <i
                                            key={star}
                                            className={`fas fa-star ${star <= Math.round(avgScore) ? "text-amber" : "text-muted"}`}
                                        ></i>
                                    ))}
                                    <span className="ms-2 fw-bold text-dark">{satisfactionPct}%</span>
                                </div>
                                <div className="kpa-respondents-info">
                                    <i className="fas fa-users text-teal me-1"></i>
                                    Total <strong>{totalRespondents} Pegawai</strong> telah mengisi evaluasi reaksi.
                                </div>
                            </div>
                        </div>

                        {/* 4 Dimension Summary Grid */}
                        <div className="col-lg-8 col-md-7">
                            <div className="row g-2 h-100">
                                {DIMENSION_CONFIG.map((dim) => {
                                    const score = Number(data?.dimensions?.[dim.key] || 0);
                                    const pct = Math.round((score / 5.0) * 100);
                                    return (
                                        <div key={dim.key} className="col-sm-6">
                                            <div
                                                className="kpa-dimension-card p-3 h-100 rounded-3"
                                                style={{ backgroundColor: dim.bg, border: `1px solid ${dim.border}` }}
                                            >
                                                <div className="d-flex justify-content-between align-items-start mb-2">
                                                    <div className="d-flex align-items-center gap-2">
                                                        <div
                                                            className="kpa-dim-icon-pill"
                                                            style={{ backgroundColor: dim.color, color: "#fff" }}
                                                        >
                                                            <i className={dim.icon}></i>
                                                        </div>
                                                        <span className="fw-bold small text-slate-800" style={{ lineHeight: 1.2 }}>
                                                            {dim.label}
                                                        </span>
                                                    </div>
                                                    <span className="fw-bold fs-6" style={{ color: dim.color }}>
                                                        {score.toFixed(2)}
                                                    </span>
                                                </div>
                                                <div className="progress" style={{ height: "6px", backgroundColor: "#e2e8f0" }}>
                                                    <div
                                                        className="progress-bar"
                                                        style={{ width: `${pct}%`, backgroundColor: dim.color }}
                                                    ></div>
                                                </div>
                                                <div className="d-flex justify-content-between align-items-center mt-1">
                                                    <small className="text-muted" style={{ fontSize: "11px" }}>Tingkat Reaksi</small>
                                                    <small className="fw-bold" style={{ fontSize: "11px", color: dim.color }}>{pct}%</small>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {/* 3. Question Item Breakdown (Q1 - Q10) */}
                    <div className="card border-slate-200 mb-3 shadow-2xs">
                        <div className="card-header bg-white py-2 px-3 d-flex justify-content-between align-items-center">
                            <h6 className="mb-0 fw-bold text-slate-800 small">
                                <i className="fas fa-list-check text-primary me-2"></i>
                                Rincian Penilaian per Butir Pertanyaan Evaluasi Reaksi
                            </h6>
                            <button
                                type="button"
                                className="btn btn-xs btn-outline-secondary py-0 px-2 small"
                                onClick={() => setShowAllQuestions(!showAllQuestions)}
                            >
                                {showAllQuestions ? "Sembunyikan Rincian" : "Lihat Semua (10 Butir)"}
                            </button>
                        </div>
                        {showAllQuestions && (
                            <div className="card-body p-3">
                                <div className="row g-2">
                                    {Object.entries(QUESTION_LABELS).map(([qKey, label]) => {
                                        const qScore = Number(data?.question_averages?.[qKey] || 0);
                                        const qPct = Math.round((qScore / 5.0) * 100);
                                        return (
                                            <div key={qKey} className="col-md-6">
                                                <div className="p-2 rounded bg-light border d-flex flex-column justify-content-between h-100">
                                                    <div className="d-flex justify-content-between align-items-start gap-2 mb-1">
                                                        <span className="small text-slate-700" style={{ fontSize: "12px", lineHeight: 1.3 }}>
                                                            {label}
                                                        </span>
                                                        <span className="badge bg-white text-dark border fw-bold">
                                                            {qScore.toFixed(2)} / 5
                                                        </span>
                                                    </div>
                                                    <div className="progress" style={{ height: "4px" }}>
                                                        <div
                                                            className="progress-bar bg-teal"
                                                            style={{ width: `${qPct}%` }}
                                                        ></div>
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* 4. Qualitative Feedback Cards */}
                    {data?.feedbacks && data.feedbacks.length > 0 && (
                        <div className="card border-slate-200 shadow-2xs">
                            <div className="card-header bg-white py-2 px-3 d-flex justify-content-between align-items-center flex-wrap gap-2">
                                <h6 className="mb-0 fw-bold text-slate-800 small">
                                    <i className="fas fa-comments text-amber me-2"></i>
                                    Aspirasi & Umpan Balik Kualitatif Peserta Pelatihan ({data.feedbacks.length})
                                </h6>
                                <div className="btn-group btn-group-sm">
                                    <button
                                        type="button"
                                        className={`btn btn-xs ${feedbackFilter === "all" ? "btn-primary" : "btn-outline-secondary"} py-0 px-2`}
                                        onClick={() => setFeedbackFilter("all")}
                                    >
                                        Semua Masukan
                                    </button>
                                    <button
                                        type="button"
                                        className={`btn btn-xs ${feedbackFilter === "positive" ? "btn-primary" : "btn-outline-secondary"} py-0 px-2`}
                                        onClick={() => setFeedbackFilter("positive")}
                                    >
                                        Aspek Bermanfaat
                                    </button>
                                    <button
                                        type="button"
                                        className={`btn btn-xs ${feedbackFilter === "improvement" ? "btn-primary" : "btn-outline-secondary"} py-0 px-2`}
                                        onClick={() => setFeedbackFilter("improvement")}
                                    >
                                        Saran Perbaikan
                                    </button>
                                </div>
                            </div>
                            <div className="card-body p-3">
                                <div className="d-flex flex-column gap-2 max-h-96 overflow-y-auto">
                                    {data.feedbacks.map((fb) => {
                                        const showPos = (feedbackFilter === "all" || feedbackFilter === "positive") && fb.positive_feedback;
                                        const showImp = (feedbackFilter === "all" || feedbackFilter === "improvement") && fb.improvement_feedback;
                                        if (!showPos && !showImp) return null;

                                        return (
                                            <div key={fb.id} className="p-2 rounded border bg-white shadow-2xs">
                                                <div className="d-flex justify-content-between align-items-center mb-1">
                                                    <span className="badge bg-light text-muted border" style={{ fontSize: "10px" }}>
                                                        <i className="fas fa-calendar-alt me-1"></i> {fb.date}
                                                    </span>
                                                    <span className="badge bg-primary-subtle text-primary border border-primary-subtle" style={{ fontSize: "10px" }}>
                                                        IKP Responden: <strong>{fb.average_score.toFixed(2)}</strong>/5
                                                    </span>
                                                </div>

                                                {showPos && (
                                                    <div className="mb-1">
                                                        <small className="fw-bold text-primary d-block" style={{ fontSize: "11px" }}>
                                                            <i className="fas fa-thumbs-up me-1"></i> Aspek Paling Bermanfaat:
                                                        </small>
                                                        <p className="small text-slate-700 mb-0 ps-2 border-start border-2 border-primary fst-italic" style={{ fontSize: "12px" }}>
                                                            "{fb.positive_feedback}"
                                                        </p>
                                                    </div>
                                                )}

                                                {showImp && (
                                                    <div>
                                                        <small className="fw-bold text-amber d-block" style={{ fontSize: "11px" }}>
                                                            <i className="fas fa-lightbulb me-1"></i> Saran Perbaikan:
                                                        </small>
                                                        <p className="small text-slate-700 mb-0 ps-2 border-start border-2 border-warning fst-italic" style={{ fontSize: "12px" }}>
                                                            "{fb.improvement_feedback}"
                                                        </p>
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}

export default KirkpatrickAnalyticsView;
