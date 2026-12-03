import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import apiInstance from '../../utils/axios';
import Toast from '../../views/plugin/Toast';
import './KirkpatrickEvaluationModal.css';

const DEFAULT_QUESTIONS = [
    {
        id: "dim1",
        dimension: "Materi Kursus & Relevansi",
        icon: "fas fa-book-open text-primary",
        description: "Kesesuaian dan kualitas konten kurikulum pembelajaran dengan tupoksi DPD RI.",
        questions: [
            {
                key: "q1_material_relevance",
                label: "Materi pelatihan relevan dan aplikatif terhadap tugas dan fungsi (tupoksi) di lingkungan DPD RI.",
                hint: "1 = Sangat Tidak Relevan, 5 = Sangat Relevan"
            },
            {
                key: "q2_material_clarity",
                label: "Sistematika penyajian dan kejelasan modul materi mudah dipahami secara runut.",
                hint: "1 = Sangat Sulit Dipahami, 5 = Sangat Jelas & Terstruktur"
            },
            {
                key: "q3_material_depth",
                label: "Kedalaman materi dan contoh studi kasus memadai serta kontekstual bagi aparatur DPD RI.",
                hint: "1 = Sangat Dangkal, 5 = Sangat Mendalam & Kontekstual"
            }
        ]
    },
    {
        id: "dim2",
        dimension: "Kualitas Pengajar / Widyaiswara / Instruktur",
        icon: "fas fa-chalkboard-teacher text-success",
        description: "Kompetensi, artikulasi, dan daya tanggap interaksi fasilitator.",
        questions: [
            {
                key: "q4_instructor_mastery",
                label: "Pengajar menguasai topik bahasan secara komprehensif dan profesional.",
                hint: "1 = Sangat Kurang Menguasai, 5 = Sangat Menguasai"
            },
            {
                key: "q5_instructor_delivery",
                label: "Kemampuan penyampaian pengajar komunikatif, interaktif, dan mudah dicerna.",
                hint: "1 = Monoton/Membosankan, 5 = Sangat Komunikatif & Menarik"
            },
            {
                key: "q6_instructor_interaction",
                label: "Pengajar responsif dan solutif dalam forum diskusi serta interaksi Q&A.",
                hint: "1 = Tidak Responsif, 5 = Sangat Responsif & Solutif"
            }
        ]
    },
    {
        id: "dim3",
        dimension: "Sarana & Platform LMSetjen DPD RI",
        icon: "fas fa-laptop-code text-info",
        description: "Kenyamanan akses sistem digital dan kualitas media ajar asinkron.",
        questions: [
            {
                key: "q7_platform_usability",
                label: "Akses platform LMSetjen DPD RI lancar, navigasi antarmuka intuitif, dan responsif.",
                hint: "1 = Sulit/Banyak Kendala, 5 = Sangat Lancar & Intuitif"
            },
            {
                key: "q8_platform_media_quality",
                label: "Kualitas video, dokumen pendukung, dan evaluasi kuis/game disajikan dengan visual yang baik.",
                hint: "1 = Kualitas Rendah, 5 = Kualitas Sangat Baik"
            }
        ]
    },
    {
        id: "dim4",
        dimension: "Kemanfaatan & Dampak Awal Pelatihan",
        icon: "fas fa-chart-line text-warning",
        description: "Peningkatan kompetensi pribadi dan rekomendasi kursus.",
        questions: [
            {
                key: "q9_learning_impact",
                label: "Pelatihan ini meningkatkan pemahaman dan kompetensi kerja saya di Sekretariat Jenderal DPD RI.",
                hint: "1 = Tidak Berpengaruh, 5 = Sangat Meningkatkan Kompetensi"
            },
            {
                key: "q10_recommendation",
                label: "Saya merekomendasikan pelatihan ini untuk diikuti oleh rekan kerja / unit kerja lain di DPD RI.",
                hint: "1 = Tidak Merekomendasikan, 5 = Sangat Merekomendasikan"
            }
        ]
    }
];

const LIKERT_OPTIONS = [
    { value: 1, label: "Sangat Tidak Setuju", short: "STS", colorClass: "sts" },
    { value: 2, label: "Tidak Setuju", short: "TS", colorClass: "ts" },
    { value: 3, label: "Cukup / Netral", short: "N", colorClass: "n" },
    { value: 4, label: "Setuju", short: "S", colorClass: "s" },
    { value: 5, label: "Sangat Tepat / Sangat Setuju", short: "ST", altShort: "SS", colorClass: "st" }
];

function KirkpatrickEvaluationModal({
    show,
    onClose,
    courseId,
    courseTitle,
    onSubmitted
}) {
    const [loading, setLoading] = useState(false);
    const [submitting, setSubmitting] = useState(false);
    const [hasSubmitted, setHasSubmitted] = useState(false);
    const [evaluationData, setEvaluationData] = useState(null);
    const [canSubmit, setCanSubmit] = useState(true);
    const [lockReason, setLockReason] = useState(null);

    // Form state
    const [ratings, setRatings] = useState({
        q1_material_relevance: 5,
        q2_material_clarity: 5,
        q3_material_depth: 5,
        q4_instructor_mastery: 5,
        q5_instructor_delivery: 5,
        q6_instructor_interaction: 5,
        q7_platform_usability: 5,
        q8_platform_media_quality: 5,
        q9_learning_impact: 5,
        q10_recommendation: 5,
    });
    const [positiveFeedback, setPositiveFeedback] = useState("");
    const [improvementFeedback, setImprovementFeedback] = useState("");

    // ✨ Lock body scroll when modal is active to ignore background scrolling
    useEffect(() => {
        if (!show) return;

        const originalOverflow = document.body.style.overflow;
        const originalPaddingRight = document.body.style.paddingRight;

        // Prevent layout shift from scrollbar disappearing
        const scrollBarWidth = window.innerWidth - document.documentElement.clientWidth;
        if (scrollBarWidth > 0) {
            document.body.style.paddingRight = `${scrollBarWidth}px`;
        }
        document.body.style.overflow = 'hidden';

        return () => {
            document.body.style.overflow = originalOverflow;
            document.body.style.paddingRight = originalPaddingRight;
        };
    }, [show]);

    // Fetch existing status or standard questions
    useEffect(() => {
        if (!show || !courseId) return;

        const fetchEvaluationStatus = async () => {
            setLoading(true);
            try {
                const res = await apiInstance.get(`student/evaluation/${courseId}/`);
                if (res.data) {
                    setHasSubmitted(Boolean(res.data.has_submitted));
                    setCanSubmit(res.data.can_submit !== false);
                    setLockReason(res.data.lock_reason || null);
                    if (res.data.evaluation) {
                        setEvaluationData(res.data.evaluation);
                        setRatings({
                            q1_material_relevance: res.data.evaluation.q1_material_relevance,
                            q2_material_clarity: res.data.evaluation.q2_material_clarity,
                            q3_material_depth: res.data.evaluation.q3_material_depth,
                            q4_instructor_mastery: res.data.evaluation.q4_instructor_mastery,
                            q5_instructor_delivery: res.data.evaluation.q5_instructor_delivery,
                            q6_instructor_interaction: res.data.evaluation.q6_instructor_interaction,
                            q7_platform_usability: res.data.evaluation.q7_platform_usability,
                            q8_platform_media_quality: res.data.evaluation.q8_platform_media_quality,
                            q9_learning_impact: res.data.evaluation.q9_learning_impact,
                            q10_recommendation: res.data.evaluation.q10_recommendation,
                        });
                        setPositiveFeedback(res.data.evaluation.positive_feedback || "");
                        setImprovementFeedback(res.data.evaluation.improvement_feedback || "");
                    }
                }
            } catch (err) {
                console.error("Gagal memuat status evaluasi Kirkpatrick:", err);
            } finally {
                setLoading(false);
            }
        };

        fetchEvaluationStatus();
    }, [show, courseId]);

    if (!show) return null;

    const handleRatingChange = (key, value) => {
        if (hasSubmitted) return;
        setRatings(prev => ({
            ...prev,
            [key]: value
        }));
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!canSubmit) {
            Toast().fire({
                icon: "warning",
                title: "Belum Dapat Mengisi Evaluasi",
                text: lockReason || "Selesaikan seluruh materi pelajaran dan kuis terlebih dahulu."
            });
            return;
        }

        setSubmitting(true);
        try {
            const payload = {
                ...ratings,
                positive_feedback: positiveFeedback,
                improvement_feedback: improvementFeedback
            };

            const res = await apiInstance.post(`student/evaluation/${courseId}/`, payload);
            if (res.data && res.data.success) {
                Toast().fire({
                    icon: "success",
                    title: "Evaluasi Berhasil Terkirim!",
                    text: "Sertifikat kelulusan Anda kini telah dibuka dan siap diterbitkan."
                });
                setHasSubmitted(true);
                setEvaluationData(res.data.evaluation);
                if (onSubmitted) {
                    onSubmitted(res.data);
                }
            }
        } catch (err) {
            console.error("Error submitting evaluation:", err);
            const errMsg = err?.response?.data?.detail || err?.response?.data?.error || "Gagal menyimpan evaluasi. Silakan coba beberapa saat lagi.";
            Toast().fire({
                icon: "error",
                title: "Gagal Mengirim",
                text: errMsg
            });
        } finally {
            setSubmitting(false);
        }
    };

    // Calculate live score preview
    const scores = Object.values(ratings);
    const liveAverage = (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(2);

    const modalContent = (
        <div className="kirkpatrick-modal-overlay">
            <div className="kirkpatrick-modal-dialog">
                <div className="kirkpatrick-modal-content">
                    {/* Header Eksekutif Setjen DPD RI */}
                    <div className="kirkpatrick-modal-header">
                        <div className="kirkpatrick-header-meta">
                            <span className="kirkpatrick-badge-instansi">
                                <i className="fas fa-building-columns me-1"></i>
                                Bagian Pengembangan SDM &bull; Setjen DPD RI
                            </span>
                            <h5 className="kirkpatrick-title mb-0">
                                <i className="fas fa-clipboard-check text-warning me-2"></i>
                                Evaluasi Reaksi Pelatihan (Kirkpatrick Level 1)
                            </h5>
                            <p className="kirkpatrick-subtitle mb-0 text-truncate" title={courseTitle || "Pelatihan Kompetensi"}>
                                Kursus: <strong>{courseTitle || "Pelatihan Kompetensi"}</strong>
                            </p>
                        </div>
                        <button
                            type="button"
                            className="kirkpatrick-close-btn"
                            onClick={onClose}
                            disabled={submitting}
                            aria-label="Tutup formulir evaluasi"
                        >
                            <i className="fas fa-times" aria-hidden="true"></i>
                        </button>
                    </div>

                    {/* Scale Legend Bar - Keterangan Makna Singkatan Skala Likert */}
                    <div className="kirkpatrick-scale-legend-bar">
                        <div className="legend-bar-title">
                            <i className="fas fa-sliders text-teal me-1"></i>
                            <span>Panduan Skala Penilaian:</span>
                        </div>
                        <div className="legend-chips-container">
                            <div className="legend-chip chip-sts" title="Nilai 1: Sangat Tidak Setuju">
                                <span className="chip-score">1</span>
                                <span className="chip-code">STS</span>
                                <span className="chip-desc">Sangat Tidak Setuju</span>
                            </div>
                            <div className="legend-chip chip-ts" title="Nilai 2: Tidak Setuju">
                                <span className="chip-score">2</span>
                                <span className="chip-code">TS</span>
                                <span className="chip-desc">Tidak Setuju</span>
                            </div>
                            <div className="legend-chip chip-n" title="Nilai 3: Netral / Ragu-ragu / Cukup">
                                <span className="chip-score">3</span>
                                <span className="chip-code">N</span>
                                <span className="chip-desc">Netral / Cukup</span>
                            </div>
                            <div className="legend-chip chip-s" title="Nilai 4: Setuju">
                                <span className="chip-score">4</span>
                                <span className="chip-code">S</span>
                                <span className="chip-desc">Setuju</span>
                            </div>
                            <div className="legend-chip chip-st" title="Nilai 5: Sangat Tepat / Sangat Setuju">
                                <span className="chip-score">5</span>
                                <span className="chip-code">ST</span>
                                <span className="chip-desc">Sangat Tepat / Sangat Setuju (SS)</span>
                            </div>
                        </div>
                    </div>

                    {/* Body */}
                    <div className="kirkpatrick-modal-body">
                        {loading ? (
                            <div className="text-center py-5">
                                <div className="spinner-border text-teal mb-3" role="status"></div>
                                <p className="text-muted small">Memuat instrumen evaluasi pelatihan...</p>
                            </div>
                        ) : hasSubmitted ? (
                            /* Already Submitted View */
                            <div className="kirkpatrick-completed-view">
                                <div className="kirkpatrick-success-card">
                                    <div className="success-icon-wrapper">
                                        <i className="fas fa-certificate text-success"></i>
                                    </div>
                                    <h5 className="fw-bold text-success mb-1">Evaluasi Telah Diisi & Terverifikasi</h5>
                                    <p className="text-muted small mb-3">
                                        Terima kasih atas partisipasi aktif Anda dalam memberikan umpan balik evaluasi reaksi pelatihan aparatur Setjen DPD RI.
                                    </p>

                                    <div className="kirkpatrick-score-summary-grid">
                                        <div className="score-box-primary">
                                            <span className="score-box-label">Indeks Kepuasan (IKP)</span>
                                            <div className="score-box-value">
                                                {evaluationData?.average_score || liveAverage}
                                                <small>/ 5.00</small>
                                            </div>
                                            <span className="score-box-status badge bg-success-subtle text-success border border-success-subtle">
                                                {parseFloat(evaluationData?.average_score || liveAverage) >= 4 ? 'Sangat Memuaskan' :
                                                    parseFloat(evaluationData?.average_score || liveAverage) >= 3 ? 'Memuaskan' : 'Cukup'}
                                            </span>
                                        </div>

                                        <div className="score-breakdown-card">
                                            <h6 className="breakdown-title mb-2">Nilai Rata-rata per Dimensi:</h6>
                                            <div className="dimension-row">
                                                <span>1. Materi & Relevansi</span>
                                                <strong>{evaluationData?.material_score || '5.00'} / 5.00</strong>
                                            </div>
                                            <div className="dimension-row">
                                                <span>2. Kualitas Pengajar</span>
                                                <strong>{evaluationData?.instructor_score || '5.00'} / 5.00</strong>
                                            </div>
                                            <div className="dimension-row">
                                                <span>3. Sarana & LMS DPD RI</span>
                                                <strong>{evaluationData?.platform_score || '5.00'} / 5.00</strong>
                                            </div>
                                            <div className="dimension-row">
                                                <span>4. Dampak & Manfaat</span>
                                                <strong>{evaluationData?.impact_score || '5.00'} / 5.00</strong>
                                            </div>
                                        </div>
                                    </div>

                                    {(evaluationData?.positive_feedback || evaluationData?.improvement_feedback) && (
                                        <div className="kirkpatrick-feedback-review mt-3 text-start">
                                            {evaluationData?.positive_feedback && (
                                                <div className="mb-2">
                                                    <span className="fw-semibold text-dark small d-block">
                                                        <i className="fas fa-thumbs-up text-primary me-1"></i> Aspek Paling Bermanfaat:
                                                    </span>
                                                    <p className="small text-muted mb-0 fst-italic ps-3 border-start border-2 border-primary">
                                                        "{evaluationData.positive_feedback}"
                                                    </p>
                                                </div>
                                            )}
                                            {evaluationData?.improvement_feedback && (
                                                <div>
                                                    <span className="fw-semibold text-dark small d-block">
                                                        <i className="fas fa-lightbulb text-warning me-1"></i> Saran Perbaikan:
                                                    </span>
                                                    <p className="small text-muted mb-0 fst-italic ps-3 border-start border-2 border-warning">
                                                        "{evaluationData.improvement_feedback}"
                                                    </p>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        ) : !canSubmit ? (
                            /* Locked view */
                            <div className="text-center py-5">
                                <div className="p-3 mb-3 d-inline-block rounded-circle bg-warning-subtle text-warning">
                                    <i className="fas fa-lock fa-3x"></i>
                                </div>
                                <h5 className="fw-bold text-dark mb-2">Formulir Evaluasi Masih Terkunci</h5>
                                <p className="text-muted small px-4 mb-4" style={{ maxWidth: '480px', margin: '0 auto' }}>
                                    {lockReason || "Untuk dapat memberikan evaluasi pelatihan yang komprehensif, silakan selesaikan seluruh materi pelajaran dan seluruh evaluasi kuis / post-test terlebih dahulu."}
                                </p>
                                <button type="button" className="btn btn-secondary btn-sm" onClick={onClose}>
                                    Tutup & Lanjutkan Pembelajaran
                                </button>
                            </div>
                        ) : (
                            /* Active Compact Questionnaire Form */
                            <form onSubmit={handleSubmit} id="kirkpatrick-eval-form">
                                <div className="kirkpatrick-dimensions-container">
                                    {DEFAULT_QUESTIONS.map((dim, dimIdx) => (
                                        <div key={dim.id} className="kirkpatrick-dimension-card">
                                            <div className="dimension-header-compact">
                                                <div className="d-flex align-items-center gap-2">
                                                    <div className="dimension-icon-badge">
                                                        <i className={dim.icon}></i>
                                                    </div>
                                                    <div>
                                                        <h6 className="dimension-heading-text mb-0">{dimIdx + 1}. {dim.dimension}</h6>
                                                        <small className="dimension-subtext text-muted">{dim.description}</small>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="dimension-questions-list">
                                                {dim.questions.map((q, qIdx) => {
                                                    const curVal = ratings[q.key];
                                                    const curOpt = LIKERT_OPTIONS.find(o => o.value === curVal);
                                                    return (
                                                        <div key={q.key} className="kirkpatrick-question-row">
                                                            <div className="question-content-left">
                                                                <span className="question-number-pill">{dimIdx + 1}.{qIdx + 1}</span>
                                                                <div className="question-text-wrapper">
                                                                    <span className="question-text-title">{q.label}</span>
                                                                    {curOpt && (
                                                                        <span className={`question-selected-badge rating-badge-${curVal}`}>
                                                                            {curVal} - {curOpt.label}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                            </div>

                                                            <div className="question-likert-control">
                                                                <div className="likert-segmented-group" role="group" aria-label={`Pilihan nilai untuk ${dimIdx + 1}.${qIdx + 1}`}>
                                                                    {LIKERT_OPTIONS.map((opt) => {
                                                                        const isSelected = curVal === opt.value;
                                                                        return (
                                                                            <button
                                                                                key={opt.value}
                                                                                type="button"
                                                                                className={`likert-seg-btn seg-val-${opt.value} ${isSelected ? 'active' : ''}`}
                                                                                onClick={() => handleRatingChange(q.key, opt.value)}
                                                                                title={`${opt.value} - ${opt.label}`}
                                                                                aria-pressed={isSelected}
                                                                            >
                                                                                <span className="seg-val">{opt.value}</span>
                                                                                <span className="seg-code">{opt.short}</span>
                                                                            </button>
                                                                        );
                                                                    })}
                                                                </div>
                                                            </div>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                        </div>
                                    ))}

                                    {/* Qualitative Feedback Section in Compact 2-Column Grid */}
                                    <div className="kirkpatrick-dimension-card kirkpatrick-qualitative-card">
                                        <div className="dimension-header-compact">
                                            <div className="d-flex align-items-center gap-2">
                                                <div className="dimension-icon-badge text-primary">
                                                    <i className="fas fa-comment-dots"></i>
                                                </div>
                                                <div>
                                                    <h6 className="dimension-heading-text mb-0">5. Umpan Balik Kualitatif (Saran & Masukan Konstruktif)</h6>
                                                    <small className="dimension-subtext text-muted">Apresiasi dan saran peningkatan mutu diklat bagi aparatur Setjen DPD RI</small>
                                                </div>
                                            </div>
                                        </div>

                                        <div className="qualitative-grid-container p-2">
                                            <div className="qualitative-input-col">
                                                <label className="form-label small fw-semibold text-dark mb-1">
                                                    <i className="fas fa-thumbs-up text-primary me-1"></i>
                                                    Aspek Paling Bermanfaat:
                                                </label>
                                                <textarea
                                                    className="form-control form-control-sm kirkpatrick-textarea"
                                                    rows="2"
                                                    placeholder="Tuliskan materi/aspek pembelajaran yang paling aplikatif bagi tupoksi Anda..."
                                                    value={positiveFeedback}
                                                    onChange={(e) => setPositiveFeedback(e.target.value)}
                                                ></textarea>
                                            </div>

                                            <div className="qualitative-input-col">
                                                <label className="form-label small fw-semibold text-dark mb-1">
                                                    <i className="fas fa-lightbulb text-warning me-1"></i>
                                                    Saran & Rekomendasi Perbaikan:
                                                </label>
                                                <textarea
                                                    className="form-control form-control-sm kirkpatrick-textarea"
                                                    rows="2"
                                                    placeholder="Tuliskan saran untuk penyempurnaan penyelenggaraan pelatihan berikutnya..."
                                                    value={improvementFeedback}
                                                    onChange={(e) => setImprovementFeedback(e.target.value)}
                                                ></textarea>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </form>
                        )}
                    </div>

                    {/* Footer */}
                    <div className="kirkpatrick-modal-footer">
                        {hasSubmitted ? (
                            <button type="button" className="btn btn-secondary btn-sm px-4" onClick={onClose}>
                                <i className="fas fa-times me-1"></i> Tutup
                            </button>
                        ) : canSubmit ? (
                            <div className="d-flex justify-content-between align-items-center w-100 flex-wrap gap-2">
                                <div className="d-flex align-items-center gap-2">
                                    <span className="small text-muted fw-semibold">Rata-rata Skor:</span>
                                    <span className="badge bg-teal-subtle text-teal border border-teal-subtle px-2 py-1 fs-6 fw-bold shadow-xs">
                                        <i className="fas fa-star text-warning me-1"></i>
                                        {liveAverage} / 5.00
                                    </span>
                                    <span className="badge bg-light text-muted border small d-none d-sm-inline">
                                        {parseFloat(liveAverage) >= 4 ? 'Sangat Memuaskan' :
                                            parseFloat(liveAverage) >= 3 ? 'Memuaskan' : 'Cukup'}
                                    </span>
                                </div>
                                <div className="d-flex gap-2">
                                    <button
                                        type="button"
                                        className="btn btn-light border btn-sm px-3"
                                        onClick={onClose}
                                        disabled={submitting}
                                    >
                                        Batal
                                    </button>
                                    <button
                                        type="submit"
                                        form="kirkpatrick-eval-form"
                                        className="btn btn-teal btn-sm px-3 fw-bold text-white shadow-sm"
                                        disabled={submitting}
                                    >
                                        {submitting ? (
                                            <>
                                                <span className="spinner-border spinner-border-sm me-1" role="status"></span>
                                                Menyimpan...
                                            </>
                                        ) : (
                                            <>
                                                <i className="fas fa-paper-plane me-1"></i>
                                                Kirim Evaluasi & Buka Sertifikat
                                            </>
                                        )}
                                    </button>
                                </div>
                            </div>
                        ) : (
                            <button type="button" className="btn btn-secondary btn-sm px-4" onClick={onClose}>
                                Tutup
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );

    return createPortal(modalContent, document.body);
}

export default KirkpatrickEvaluationModal;
