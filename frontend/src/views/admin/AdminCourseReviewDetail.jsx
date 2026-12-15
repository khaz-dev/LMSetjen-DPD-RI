import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { createPortal } from "react-dom";
import { useParams, useNavigate, useLocation, Link } from "react-router-dom";
import apiInstance from "../../utils/axios";
import Toast from "../plugin/Toast";
import Swal from "sweetalert2";
import Footer from "../partials/Footer";
import AdminHeader from "../partials/AdminHeader";
import { getImageUrl, getLevelText, calculateCourseJP } from "../../utils/courseUtils";
import { DEFAULT_IMAGE_URL, DEFAULT_AVATAR_URL, getMediaUrl, getApiUrl } from "../../utils/constants";
import PptxRenderer from "../../components/Common/PptxRenderer";
import PdfRenderer from "../../components/Common/PdfRenderer";
import ModernCertificateDocument from "../../components/CourseDetail/ModernCertificateDocument";
import { useAvatarPreview } from "../../components/Common/AvatarPreviewContext";
import UserAvatar from "../../components/Common/UserAvatar";
import "./AdminCourseReviewDetail.css";

/**
 * Admin Course Review Detail Page
 * High-Density, Modern & Compact Design for LMSetjen DPD RI
 * 
 * Features:
 * - 2-Column Responsive Layout (Main Content 8-col + Sticky Review Sidebar 4-col)
 * - Drastically minimized whitespace with compact card paddings & high information density
 * - Live/Real values dynamically calculated (curriculum, videos, SCORM, duration, quizzes, XP, ratings, etc.)
 * - Quick Audit Tabs: "Kurikulum & Materi", "Kuis & Evaluasi", "Gamifikasi", "Deskripsi & Silabus", "Semua Konten"
 * - Instant "Buka Semua" / "Tutup Semua" for curriculum sections & quizzes
 * - Interactive Inline & Modal Video Players for intro video and lesson videos (supports MP4, YouTube, Google Drive)
 * - Sticky Decision Bar with Approve / Reject workflows and previous rejection notice
 */

// Helper: detect video source and styling
const detectVideoSource = (url) => {
    if (!url) return { type: 'none', label: 'Tidak Ada Video', icon: 'fas fa-video-slash', color: '#64748b' };
    const clean = String(url).toLowerCase();
    if (clean.includes('youtube.com') || clean.includes('youtu.be')) {
        return { type: 'youtube', label: 'YouTube Video', icon: 'fab fa-youtube', color: '#ef4444', badgeClass: 'acrd-badge-yt' };
    }
    if (clean.includes('drive.google.com')) {
        return { type: 'google_drive', label: 'Google Drive', icon: 'fab fa-google-drive', color: '#2563eb', badgeClass: 'acrd-badge-gdrive' };
    }
    return { type: 'upload', label: 'Video Terunggah (MP4)', icon: 'fas fa-file-video', color: '#0d9488', badgeClass: 'acrd-badge-upload' };
};

// Helper: convert embed URL to a direct viewable URL for opening in a new tab
const convertEmbedUrlToViewable = (fileUrl, videoType) => {
    if (!fileUrl) return null;
    if (videoType === "youtube" || fileUrl.includes("youtube") || fileUrl.includes("youtu.be")) {
        const youtubeMatch = fileUrl.match(/(?:embed\/|v=|\/v\/|youtu\.be\/|\/embed\/)([a-zA-Z0-9_-]{11})/);
        if (youtubeMatch?.[1]) {
            return `https://www.youtube.com/watch?v=${youtubeMatch[1]}`;
        }
    } else if (videoType === "google_drive" || fileUrl.includes("drive.google.com")) {
        const driveMatch = fileUrl.match(/\/d\/([a-zA-Z0-9-_]+)/);
        if (driveMatch?.[1]) {
            return `https://drive.google.com/file/d/${driveMatch[1]}/view`;
        }
    }
    return fileUrl;
};

// Helper: format numeric score/weight cleanly without trailing .00
const formatQuizNumber = (val, fallback = "0") => {
    if (val === undefined || val === null || val === "") return fallback;
    const num = Number(val);
    if (isNaN(num)) return String(val);
    return num.toFixed(2).replace(/\.00$/, "").replace(/(\.[0-9])0$/, "$1");
};

// Helper: compute maximum achievable points for weighted scoring quizzes
const getWeightedQuizMaxPoints = (quiz) => {
    if (!quiz || quiz.scoring_mode !== "weighted") return 100;
    if (quiz.max_possible_points !== undefined && quiz.max_possible_points !== null && Number(quiz.max_possible_points) > 0) {
        return Number(quiz.max_possible_points);
    }

    let displayCount = 0;
    if (quiz.display_question_count !== undefined && quiz.display_question_count !== null && Number(quiz.display_question_count) > 0) {
        displayCount = Number(quiz.display_question_count);
    } else if (quiz.question_display_count !== undefined && quiz.question_display_count !== null && Number(quiz.question_display_count) > 0) {
        displayCount = Number(quiz.question_display_count);
    } else if (Array.isArray(quiz.blueprint_rules) && quiz.blueprint_rules.length > 0) {
        displayCount = quiz.blueprint_rules.reduce((acc, r) => {
            if (!r || typeof r !== "object") return acc;
            const count = Number(r.question_count) || (Number(r.end_num) - Number(r.start_num) + 1) || 0;
            return acc + (count > 0 ? count : 0);
        }, 0);
    }

    const questions = quiz.questions || [];
    if (questions.length > 0) {
        const weights = questions.map((q) => {
            const choices = q.choices || [];
            if (choices.length === 0) return 0;
            return Math.max(0, ...choices.map((c) => Number(c.point_weight || 0)));
        });
        const totalMax = weights.reduce((a, b) => a + b, 0);
        if (displayCount > 0 && displayCount < questions.length) {
            return Math.round((totalMax / questions.length) * displayCount);
        }
        return totalMax;
    }

    return 0;
};

// Shared renderer for quiz question & choice cards (adapts to standard vs weighted scoring)
const renderQuizQuestions = (quiz, { cardBg = "bg-white", showHeader = false, hasRandomBank = false, questionDisplayCount = 0 } = {}) => {
    const isWeighted = quiz?.scoring_mode === "weighted";
    const questions = quiz?.questions || [];

    return (
        <div className="acrd-questions-list">
            {showHeader && (
                <div className="d-flex align-items-center justify-content-between mb-2">
                    <span className="small text-muted fw-semibold">
                        <i className="fas fa-list-ol me-1"></i> Daftar Pertanyaan ({questions.length} Butir Soal Tersimpan):
                    </span>
                    {hasRandomBank && (
                        <span className="badge bg-teal-subtle text-teal border border-teal-subtle small">
                            Diacak {questionDisplayCount} per Peserta
                        </span>
                    )}
                </div>
            )}
            {questions.map((question, quIdx) => {
                const choices = question.choices || [];
                const maxQuestionWeight = isWeighted && choices.length > 0
                    ? Math.max(0, ...choices.map((c) => Number(c.point_weight || 0)))
                    : 0;

                return (
                    <div key={question.question_id || quIdx} className={`acrd-question-card mb-2 p-2 rounded border ${cardBg}`}>
                        <div className="d-flex align-items-start gap-2 mb-2">
                            <span className="badge bg-dark text-white flex-shrink-0" style={{ fontSize: "0.7rem", marginTop: "2px" }}>
                                Soal {quIdx + 1}
                            </span>
                            <div className="fw-semibold small text-dark flex-grow-1">
                                {question.question_text}
                            </div>
                            {isWeighted && (
                                <span
                                    className="badge flex-shrink-0"
                                    style={{ backgroundColor: "#fef3c7", color: "#92400e", border: "1px solid #fde68a", fontSize: "0.68rem" }}
                                    title="Bobot poin tertinggi pada soal ini"
                                >
                                    <i className="fas fa-coins me-1"></i>Maks {formatQuizNumber(maxQuestionWeight)} Poin
                                </span>
                            )}
                        </div>

                        {choices.length > 0 ? (
                            <div className="acrd-choices-grid">
                                {choices.map((choice, cIdx) => {
                                    const weight = Number(choice.point_weight || 0);
                                    const isTopWeight = isWeighted && maxQuestionWeight > 0 && weight === maxQuestionWeight;
                                    const hasPositiveWeight = isWeighted && weight > 0 && !isTopWeight;
                                    const pillClass = isWeighted
                                        ? (isTopWeight ? "weighted-top" : hasPositiveWeight ? "weighted-mid" : "")
                                        : (choice.is_correct ? "correct" : "");

                                    return (
                                        <div
                                            key={choice.choice_id || cIdx}
                                            className={`acrd-choice-pill ${pillClass}`}
                                        >
                                            <span className="acrd-choice-letter">
                                                {String.fromCharCode(65 + cIdx)}.
                                            </span>
                                            <span className="acrd-choice-text flex-grow-1">
                                                {choice.choice_text}
                                            </span>
                                            {isWeighted ? (
                                                <span
                                                    className={`badge py-0 px-1 ms-1 ${isTopWeight ? "text-white" : hasPositiveWeight ? "" : "bg-light text-muted border"}`}
                                                    style={{
                                                        fontSize: "0.65rem",
                                                        ...(isTopWeight
                                                            ? { backgroundColor: "#d97706" }
                                                            : hasPositiveWeight
                                                                ? { backgroundColor: "#fef3c7", border: "1px solid #fde68a", color: "#92400e" }
                                                                : {})
                                                    }}
                                                    title={isTopWeight ? "Pilihan dengan bobot poin tertinggi" : `Bobot ${formatQuizNumber(weight)} poin`}
                                                >
                                                    {isTopWeight && <i className="fas fa-star me-1"></i>}
                                                    {formatQuizNumber(weight)} Poin
                                                </span>
                                            ) : (
                                                choice.is_correct && (
                                                    <span className="badge bg-success text-white py-0 px-1 ms-1" style={{ fontSize: "0.65rem" }}>
                                                        <i className="fas fa-check me-0"></i> Kunci
                                                    </span>
                                                )
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        ) : (
                            <div className="text-muted small fst-italic ps-4">
                                Belum ada pilihan jawaban untuk pertanyaan ini.
                            </div>
                        )}
                    </div>
                );
            })}
        </div>
    );
};

// Helper: get standard embed URL for iframe players
const getEmbedUrl = (url) => {
    if (!url) return "";
    const clean = String(url);
    if (clean.includes("youtube.com/embed/")) return clean;
    const ytMatch = clean.match(/(?:youtu\.be\/|v\/|u\/\w\/|embed\/|watch\?v=|\&v=)([^#\&\?]{11})/);
    if (ytMatch && ytMatch[1]) {
        return `https://www.youtube.com/embed/${ytMatch[1]}`;
    }
    if (clean.includes("drive.google.com")) {
        const driveMatch = clean.match(/\/d\/([a-zA-Z0-9-_]+)/);
        if (driveMatch && driveMatch[1]) {
            return `https://drive.google.com/file/d/${driveMatch[1]}/preview`;
        }
    }
    return clean;
};

// Gamification metadata mapping
const GAME_TYPE_META = {
    crossword: {
        label: "Teka-Teki Silang (TTS)",
        shortLabel: "TTS",
        icon: "fas fa-border-all",
        color: "#0284c7",
        bgColor: "#e0f2fe",
        borderColor: "#bae6fd"
    },
    word_search: {
        label: "Cari Kata (Word Search)",
        shortLabel: "Cari Kata",
        icon: "fas fa-search",
        color: "#0d9488",
        bgColor: "#ccfbf1",
        borderColor: "#99f6e4"
    },
    anagram: {
        label: "Susun Kata (Anagram)",
        shortLabel: "Anagram",
        icon: "fas fa-random",
        color: "#d97706",
        bgColor: "#fef3c7",
        borderColor: "#fde68a"
    },
    memory_match: {
        label: "Pencocokan Memori (Memory Match)",
        shortLabel: "Memory Match",
        icon: "fas fa-th-large",
        color: "#7c3aed",
        bgColor: "#ede9fe",
        borderColor: "#ddd6fe"
    }
};

// Format seconds into readable Indonesian duration string
const formatDuration = (totalSeconds) => {
    if (!totalSeconds || isNaN(totalSeconds) || totalSeconds <= 0) return "0 Menit";
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = Math.floor(totalSeconds % 60);

    if (hours > 0) {
        return `${hours} Jam ${minutes > 0 ? `${minutes} Mnt` : ""}`.trim();
    }
    if (minutes > 0) {
        return `${minutes} Menit ${seconds > 0 ? `${seconds} dtk` : ""}`.trim();
    }
    return `${seconds} Detik`;
};

// Format individual lecture duration
const formatLectureDuration = (lecture) => {
    if (lecture.duration_seconds && lecture.duration_seconds > 0) {
        const mins = Math.floor(lecture.duration_seconds / 60);
        const secs = String(Math.floor(lecture.duration_seconds % 60)).padStart(2, "0");
        return `${mins}:${secs}`;
    }
    if (lecture.content_duration && lecture.content_duration !== "0m 0s") {
        return lecture.content_duration;
    }
    return null;
};

// Target audience text formatter
const getTargetAudienceText = (audience) => {
    const map = {
        internal: "Khusus Internal Setjen DPD RI",
        asn: "Khusus ASN",
        umum: "Terbuka untuk Umum",
        pegawai: "Khusus Pegawai Setjen DPD RI"
    };
    return map[audience] || audience || "Khusus Pegawai Setjen DPD RI";
};

// Course type text formatter
const getCourseTypeText = (type) => {
    const map = {
        standard: "Standar (Video/Materi)",
        scorm_12: "E-Learning SCORM 1.2",
        h5p: "H5P Interaktif"
    };
    return map[type] || type || "Standar (Video/Materi)";
};

// Platform status badge info
const getPlatformStatusInfo = (status, rejectionReason = null) => {
    switch (status) {
        case "Published":
            return {
                label: "Dipublikasikan",
                icon: "fas fa-check-circle",
                className: "acrd-status-published",
                description: "Kursus ini aktif dan dapat diakses peserta didik Setjen DPD RI."
            };
        case "Review": {
            const isResubmission = Boolean(rejectionReason);
            return {
                label: isResubmission ? "Revisi Diajukan Ulang" : "Menunggu Review Baru",
                icon: isResubmission ? "fas fa-history" : "fas fa-clock",
                className: isResubmission ? "acrd-status-resubmission" : "acrd-status-review",
                description: isResubmission
                    ? "Kursus telah diperbaiki oleh instruktur berdasarkan catatan sebelumnya dan diajukan ulang."
                    : "Kursus baru pertama kali diajukan instruktur dan menunggu keputusan Admin."
            };
        }
        case "Draft":
            return {
                label: "Draf Instruktur",
                icon: "fas fa-pencil-alt",
                className: "acrd-status-draft",
                description: "Kursus masih dalam tahap penyusunan oleh instruktur."
            };
        case "Rejected":
            return {
                label: "Ditolak / Perlu Revisi",
                icon: "fas fa-times-circle",
                className: "acrd-status-rejected",
                description: "Kursus ditolak dan instruktur diminta melakukan perbaikan."
            };
        case "Disabled":
            return {
                label: "Dinonaktifkan",
                icon: "fas fa-ban",
                className: "acrd-status-disabled",
                description: "Kursus dinonaktifkan dari peredaran publik."
            };
        default:
            return {
                label: status || "Belum Ditentukan",
                icon: "fas fa-info-circle",
                className: "acrd-status-default",
                description: "Status kursus saat ini."
            };
    }
};

function AdminCourseReviewDetail() {
    const { getAvatarPreviewProps } = useAvatarPreview();
    const { course_id } = useParams();
    const navigate = useNavigate();
    const location = useLocation();

    // Smart return navigation (defaults to Content Management if not from Reports/Evaluation)
    const returnUrl = location.state?.from || "/admin/content-management/?tab=courses";
    const returnLabel = location.state?.fromLabel || "Manajemen Konten";

    const [loading, setLoading] = useState(true);
    const [course, setCourse] = useState(null);
    const [activeTab, setActiveTab] = useState("curriculum"); // 'curriculum' | 'quizzes' | 'games' | 'certificate' | 'overview' | 'all'
    const [expandedSections, setExpandedSections] = useState({});
    const [expandedQuizzes, setExpandedQuizzes] = useState({});
    const [expandedGames, setExpandedGames] = useState({});
    const [approving, setApproving] = useState(false);
    const [showIntroVideoInline, setShowIntroVideoInline] = useState(false);
    const [expandedLecturePreview, setExpandedLecturePreview] = useState({});
    const [fullscreenWebUrl, setFullscreenWebUrl] = useState(null);

    // Certificate Review States
    const [certTemplateData, setCertTemplateData] = useState(null);
    const [certLoading, setCertLoading] = useState(false);
    const [certActivePage, setCertActivePage] = useState(1);
    const [certPreviewScale, setCertPreviewScale] = useState(0.48);
    const [downloadingCertPptx, setDownloadingCertPptx] = useState(false);
    const [certFullscreen, setCertFullscreen] = useState(false);
    const certStageRef = useRef(null);
    const certCardRef = useRef(null);

    // Close inline video / lecture preview / web fullscreen on Escape key
    useEffect(() => {
        const handleKeyDown = (e) => {
            if (e.key === "Escape") {
                setShowIntroVideoInline(false);
                setExpandedLecturePreview({});
                setFullscreenWebUrl(null);
            }
        };
        window.addEventListener("keydown", handleKeyDown);
        return () => window.removeEventListener("keydown", handleKeyDown);
    }, []);

    useEffect(() => {
        fetchCourseDetail();
        fetchCertificateTemplate();
    }, [course_id]);

    const fetchCourseDetail = async () => {
        try {
            setLoading(true);
            const response = await apiInstance.get(`teacher/course-detail/${course_id}/`);
            console.log("[AdminCourseReviewDetail] Live Course Data:", response.data);
            const data = response.data;
            setCourse(data);

            // Auto-expand first section, first quiz, and first game for immediate visibility
            if (data?.curriculum?.length > 0) {
                const firstSecId = data.curriculum[0].variant_id || data.curriculum[0].id;
                if (firstSecId) setExpandedSections({ [firstSecId]: true });
            }
            if (data?.quizzes?.length > 0) {
                const firstQuizId = data.quizzes[0].quiz_id || data.quizzes[0].id;
                if (firstQuizId) setExpandedQuizzes({ [firstQuizId]: true });
            }
            if (data?.games?.length > 0) {
                const firstGameId = data.games[0].id || data.games[0].game_id;
                if (firstGameId) setExpandedGames({ [firstGameId]: true });
            }
        } catch (error) {
            console.error("Error fetching course detail:", error);
            Toast().fire({
                icon: "error",
                title: "Gagal memuat detail kursus",
                text: error.response?.data?.detail || "Terjadi kesalahan saat memuat data"
            });
            setTimeout(() => navigate(returnUrl), 2000);
        } finally {
            setLoading(false);
        }
    };

    const fetchCertificateTemplate = async () => {
        try {
            setCertLoading(true);
            const response = await apiInstance.get(`teacher/course/${course_id}/certificate-template/`);
            console.log("[AdminCourseReviewDetail] Certificate Template Data:", response.data);
            setCertTemplateData(response.data);
        } catch (error) {
            console.error("Error fetching certificate template:", error);
        } finally {
            setCertLoading(false);
        }
    };

    const handleDownloadCertPptx = async () => {
        try {
            setDownloadingCertPptx(true);
            const response = await apiInstance.get(`teacher/course/${course_id}/certificate-template/download-pptx/`, {
                responseType: 'blob'
            });
            const blob = new Blob([response.data], {
                type: 'application/vnd.openxmlformats-officedocument.presentationml.presentation'
            });
            const url = window.URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            const safeTitle = course?.title ? course.title.replace(/[^a-zA-Z0-9_-]/g, '_') : course_id;
            a.download = `Master_Sertifikat_${safeTitle}.pptx`;
            document.body.appendChild(a);
            a.click();
            window.URL.revokeObjectURL(url);
            document.body.removeChild(a);
            Toast().fire({
                icon: "success",
                title: "Unduh Berhasil",
                text: "Master template PPTX sertifikat kursus berhasil diunduh."
            });
        } catch (err) {
            console.error("Download PPTX error:", err);
            Toast().fire({
                icon: "error",
                title: "Gagal Mengunduh PPTX",
                text: "Master PPTX belum tersedia atau terjadi kesalahan saat generate berkas."
            });
        } finally {
            setDownloadingCertPptx(false);
        }
    };

    const handleFitCertScale = useCallback(() => {
        if (certStageRef.current) {
            const availableWidth = certStageRef.current.clientWidth - 40;
            const availableHeight = certStageRef.current.clientHeight - 40;
            const scaleX = availableWidth / 1414;
            const scaleY = availableHeight / 1000;
            let bestScale = Math.min(scaleX, scaleY > 0 ? scaleY : scaleX);
            bestScale = Math.max(0.22, Math.min(1.0, +bestScale.toFixed(2)));
            setCertPreviewScale(bestScale);
        } else {
            setCertPreviewScale(0.48);
        }
    }, []);

    const toggleCertFullscreen = () => {
        if (!certCardRef.current) return;
        if (!document.fullscreenElement) {
            certCardRef.current.requestFullscreen().then(() => {
                setCertFullscreen(true);
                setTimeout(() => handleFitCertScale(), 150);
            }).catch(err => {
                console.error("Fullscreen error:", err);
            });
        } else {
            document.exitFullscreen().then(() => {
                setCertFullscreen(false);
                setTimeout(() => handleFitCertScale(), 150);
            }).catch(err => {
                console.error("Exit fullscreen error:", err);
            });
        }
    };

    // Fullscreen change listener
    useEffect(() => {
        const handleFullscreenChange = () => {
            const active = !!document.fullscreenElement;
            setCertFullscreen(active);
            setTimeout(() => handleFitCertScale(), 150);
        };
        document.addEventListener("fullscreenchange", handleFullscreenChange);
        return () => document.removeEventListener("fullscreenchange", handleFullscreenChange);
    }, [handleFitCertScale]);

    const effectiveTemplateConfig = useMemo(() => {
        if (!certTemplateData) return null;
        return certTemplateData.effective_template || (certTemplateData.use_system_default ? certTemplateData.system_default : certTemplateData.template) || null;
    }, [certTemplateData]);

    const dummyCertificate = useMemo(() => {
        if (!course) return null;
        const computedJP = calculateCourseJP(course?.curriculum) || course?.total_jam_pelatihan || 4;
        return {
            id: 999,
            certificate_id: "202736",
            formatted_certificate_id: "KP.04/LMS/202736/DPDRI/XI/2026",
            validation_token: "dpdri2026demo",
            student_name: "Khairil Azmi Ashari, S.Kom",
            student_nip: "199701182025061001",
            student_position: "Penata Kelola Sistem dan Teknologi Informasi",
            student_organization_unit: "Sekretariat Jenderal DPD RI",
            course_title: course?.title || "Program Pelatihan Kompetensi Aparatur",
            course_category: typeof course?.category === 'object' ? course.category?.title : (course?.category || "Teknis & Fungsional"),
            instructor_name: course?.teacher?.full_name || "Instruktur Pengampu Kursus",
            total_jp: computedJP,
            date: "29 November 2026"
        };
    }, [course]);

    // Calculate real live metrics dynamically from raw data
    const liveStats = useMemo(() => {
        if (!course) {
            return {
                sectionsCount: 0,
                lessonsCount: 0,
                curriculumQuizzesCount: 0,
                videoCount: 0,
                scormCount: 0,
                presentationCount: 0,
                pdfCount: 0,
                audioCount: 0,
                docCount: 0,
                totalDurationSeconds: 0,
                totalDurationFormatted: "0 Menit",
                quizzesCount: 0,
                totalQuestions: 0,
                gamesCount: 0,
                totalGameXP: 0,
                featuresCount: 0,
                requirementsCount: 0,
                outcomesCount: 0
            };
        }

        const sections = Array.isArray(course.curriculum) ? course.curriculum : [];
        const sectionsCount = sections.length;
        let lessonsCount = 0;
        let curriculumQuizzesCount = 0;
        let videoCount = 0;
        let scormCount = 0;
        let presentationCount = 0;
        let pdfCount = 0;
        let audioCount = 0;
        let docCount = 0;
        let totalDurationSeconds = 0;

        sections.forEach((sec) => {
            const items = sec.variant_items || sec.items || [];
            items.forEach((item) => {
                const isItemQuiz = item.item_type === "quiz" || item.item_type === "pre_test" || item.item_type === "post_test" || Boolean(item.quiz_id) || Boolean(item.quiz) || Boolean(item.quiz_detail);
                if (isItemQuiz) {
                    curriculumQuizzesCount++;
                    return;
                }
                lessonsCount++;
                const type = (item.file_type || "").toLowerCase();
                const rawF = item.file || item.youtubeLink || item.gdriveLink || "";
                const fileLower = (rawF || "").toLowerCase();
                const ext = fileLower.split('?')[0].split('.').pop();
                const isItemScorm = type === "scorm" || Boolean(item.learning_module_info) || Boolean(item.learning_module_id);
                const isItemVideo = !isItemScorm && (type === "video" || ['mp4', 'avi', 'mov', 'mkv', 'webm', 'ogv'].includes(ext) || fileLower.includes("youtube") || fileLower.includes("youtu.be") || (fileLower.includes("drive.google.com") && !fileLower.includes("presentation")));
                const isItemPpt = !isItemScorm && !isItemVideo && (type === "presentation" || ['ppt', 'pptx', 'odp'].includes(ext) || fileLower.includes("docs.google.com/presentation"));
                const isItemPdf = !isItemScorm && !isItemVideo && !isItemPpt && (type === "pdf" || ext === "pdf");
                const isItemAud = !isItemScorm && !isItemVideo && !isItemPpt && !isItemPdf && (type === "audio" || ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext));
                const isItemDoc = !isItemScorm && !isItemVideo && !isItemPpt && !isItemPdf && !isItemAud && (type === "document" || ['doc', 'docx', 'odt', 'rtf', 'txt'].includes(ext));
                const isItemWeb = !isItemScorm && !isItemVideo && !isItemPpt && !isItemPdf && !isItemAud && !isItemDoc && (type === "website" || type === "url" || type === "link" || Boolean(rawF && rawF.startsWith("http")));

                if (isItemScorm) {
                    scormCount++;
                } else if (isItemVideo) {
                    videoCount++;
                } else if (isItemPpt) {
                    presentationCount++;
                } else if (isItemPdf) {
                    pdfCount++;
                } else if (isItemAud) {
                    audioCount++;
                } else {
                    docCount++;
                }

                if (item.duration_seconds && item.duration_seconds > 0) {
                    totalDurationSeconds += Number(item.duration_seconds);
                }
            });
        });

        const quizzes = Array.isArray(course.quizzes) ? course.quizzes : [];
        const quizzesCount = Math.max(quizzes.length, curriculumQuizzesCount);
        let totalQuestions = 0;
        let prePostCount = 0;
        let randomBankCount = 0;
        quizzes.forEach((q) => {
            if (Array.isArray(q.questions)) {
                totalQuestions += q.questions.length;
            } else if (q.total_questions) {
                totalQuestions += Number(q.total_questions);
            }
            if (q.quiz_type === 'pre_post_test' || (Array.isArray(q.blueprint_rules) && q.blueprint_rules.length > 0)) {
                prePostCount++;
            }
            if (q.quiz_type === 'quiz' && parseInt(q.question_display_count || 0) > 0) {
                randomBankCount++;
            }
        });

        const games = Array.isArray(course.games) ? course.games : [];
        const gamesCount = games.length;
        let totalGameXP = 0;
        games.forEach((g) => {
            if (g.points_reward) {
                totalGameXP += Number(g.points_reward);
            }
        });

        // Standardized Jam Pelatihan (JP) based on UU ASN No. 20/2023 (1 JP = 45 menit / 2700 detik)
        const calculatedJp = calculateCourseJP(course);

        // Quality & Compliance Checklist
        const compliance = {
            hasCurriculum: sectionsCount > 0 && lessonsCount > 0,
            hasQuizzes: quizzesCount > 0,
            hasDuration: Boolean(calculatedJp > 0 || totalDurationSeconds > 0),
            hasTargetAudience: Boolean(course.target_audience),
            hasInstructor: Boolean(course.teacher?.full_name),
            hasLearningOutcomes: (course.learning_outcomes?.length || 0) > 0,
        };
        const complianceScore = Object.values(compliance).filter(Boolean).length;
        const complianceTotal = Object.keys(compliance).length;
        const compliancePercent = Math.round((complianceScore / complianceTotal) * 100);

        return {
            sectionsCount,
            lessonsCount,
            curriculumQuizzesCount,
            videoCount,
            scormCount,
            presentationCount,
            pdfCount,
            audioCount,
            docCount,
            totalDurationSeconds,
            totalDurationFormatted: formatDuration(totalDurationSeconds),
            calculatedJp,
            compliance,
            complianceScore,
            complianceTotal,
            compliancePercent,
            quizzesCount,
            totalQuestions,
            prePostCount,
            randomBankCount,
            gamesCount,
            totalGameXP,
            featuresCount: course.features?.length || 0,
            requirementsCount: course.requirements?.length || 0,
            outcomesCount: course.learning_outcomes?.length || 0
        };
    }, [course]);

    // Section collapse toggles
    const toggleSection = (sectionId) => {
        setExpandedSections((prev) => ({
            ...prev,
            [sectionId]: !prev[sectionId]
        }));
    };

    const toggleAllSections = () => {
        if (!course?.curriculum) return;
        const allExpanded = course.curriculum.every((s) => expandedSections[s.variant_id || s.id]);
        const newState = {};
        course.curriculum.forEach((s) => {
            newState[s.variant_id || s.id] = !allExpanded;
        });
        setExpandedSections(newState);
    };

    // Quiz collapse toggles
    const toggleQuiz = (quizId) => {
        setExpandedQuizzes((prev) => ({
            ...prev,
            [quizId]: !prev[quizId]
        }));
    };

    const toggleAllQuizzes = () => {
        if (!course?.quizzes) return;
        const allExpanded = course.quizzes.every((q) => expandedQuizzes[q.quiz_id || q.id]);
        const newState = {};
        course.quizzes.forEach((q) => {
            newState[q.quiz_id || q.id] = !allExpanded;
        });
        setExpandedQuizzes(newState);
    };

    // Game collapse toggle
    const toggleGame = (gameId) => {
        setExpandedGames((prev) => ({
            ...prev,
            [gameId]: !prev[gameId]
        }));
    };

    // Lecture preview toggle
    const toggleLecturePreview = (lectureId) => {
        setExpandedLecturePreview((prev) => ({
            ...prev,
            [lectureId]: !prev[lectureId]
        }));
    };

    // Approve Course Action
    const handleApproveCourse = async () => {
        const result = await Swal.fire({
            title: `Setujui Kursus Ini?`,
            html: `
                <div class="text-start">
                    <p class="mb-2"><strong>Judul:</strong> ${course.title}</p>
                    <p class="mb-2"><strong>Instruktur:</strong> ${course.teacher?.full_name || "Unknown"}</p>
                    <p class="mb-2"><strong>Kategori:</strong> ${course.category?.title || "N/A"}</p>
                    <div class="alert alert-success py-2 px-3 small mt-3 mb-0">
                        <i class="fas fa-check-circle me-1"></i> Kursus ini akan dipublikasikan dan langsung dapat diakses oleh peserta di platform.
                    </div>
                </div>
            `,
            icon: "question",
            showCancelButton: true,
            confirmButtonColor: "#0d9488",
            cancelButtonColor: "#64748b",
            confirmButtonText: '<i class="fas fa-check me-1"></i> Ya, Setujui Kursus',
            cancelButtonText: "Batal",
            reverseButtons: true
        });

        if (result.isConfirmed) {
            try {
                setApproving(true);
                await apiInstance.post(`/admin/course-approval/${course.course_id}/`, {
                    action: "approve"
                });

                Toast().fire({
                    icon: "success",
                    title: "Kursus Berhasil Disetujui",
                    text: `"${course.title}" telah dipublikasikan`
                });

                // Refresh state so admin can see immediate live status
                fetchCourseDetail();
            } catch (error) {
                console.error("Approve error:", error);
                Toast().fire({
                    icon: "error",
                    title: "Gagal menyetujui kursus",
                    text: error.response?.data?.detail || "Terjadi kesalahan sistem saat menyetujui kursus"
                });
            } finally {
                setApproving(false);
            }
        }
    };

    // Reject Course Action
    const handleRejectCourse = async () => {
        const { value: reason } = await Swal.fire({
            title: `Tolak Pengajuan Kursus`,
            html: `<p class="text-muted small">Berikan catatan revisi atau alasan penolakan agar instruktur dapat memperbaiki konten kursus.</p>`,
            input: "textarea",
            inputLabel: "Catatan / Alasan Penolakan",
            inputPlaceholder: "Jelaskan hal-hal yang perlu diperbaiki (misal: materi video bagian 2 belum lengkap, kuis belum memiliki kunci jawaban, dll)...",
            inputAttributes: {
                "aria-label": "Alasan penolakan",
                rows: 4
            },
            showCancelButton: true,
            confirmButtonColor: "#e11d48",
            cancelButtonColor: "#64748b",
            confirmButtonText: '<i class="fas fa-times me-1"></i> Tolak Kursus',
            cancelButtonText: "Batal",
            reverseButtons: true,
            inputValidator: (value) => {
                if (!value || value.trim().length < 8) {
                    return "Mohon tuliskan alasan penolakan minimal 8 karakter!";
                }
            }
        });

        if (reason) {
            try {
                setApproving(true);
                await apiInstance.post(`/admin/course-approval/${course.course_id}/`, {
                    action: "reject",
                    rejection_reason: reason
                });

                Toast().fire({
                    icon: "info",
                    title: "Kursus Telah Ditolak",
                    text: `Catatan revisi telah disimpan untuk instruktur`
                });

                // Refresh state to show rejected status
                fetchCourseDetail();
            } catch (error) {
                console.error("Reject error:", error);
                Toast().fire({
                    icon: "error",
                    title: "Gagal menolak kursus",
                    text: error.response?.data?.detail || "Terjadi kesalahan sistem saat memproses penolakan"
                });
            } finally {
                setApproving(false);
            }
        }
    };

    if (loading) {
        return (
            <div className="admin-page-wrapper">
                <AdminHeader />
                <main className="admin-dashboard-container d-flex align-items-center justify-content-center" style={{ minHeight: "65vh" }}>
                    <div className="text-center py-5">
                        <div className="spinner-border text-teal" style={{ color: "#0d9488", width: "3rem", height: "3rem" }} role="status">
                            <span className="visually-hidden">Memuat...</span>
                        </div>
                        <h5 className="mt-3 text-secondary fw-semibold">Memuat Data Review Kursus...</h5>
                        <p className="text-muted small">Sinkronisasi kurikulum, kuis, gamifikasi, dan status kursus saat ini.</p>
                    </div>
                </main>
                <Footer />
            </div>
        );
    }

    if (!course) {
        return (
            <div className="admin-page-wrapper">
                <AdminHeader />
                <main className="admin-dashboard-container">
                    <div className="container-fluid px-3 px-xl-4 py-5">
                        <div className="acrd-card text-center py-5">
                            <div className="mb-3">
                                <i className="fas fa-exclamation-circle text-danger" style={{ fontSize: "3rem" }}></i>
                            </div>
                            <h4 className="fw-bold text-dark">Kursus Tidak Ditemukan</h4>
                            <p className="text-muted mb-4">Kursus dengan ID <strong>{course_id}</strong> tidak ditemukan atau Anda tidak memiliki hak akses.</p>
                            <button
                                className="btn btn-teal px-4"
                                onClick={() => navigate(returnUrl)}
                            >
                                <i className="fas fa-arrow-left me-2"></i>
                                Kembali ke {returnLabel}
                            </button>
                        </div>
                    </div>
                </main>
                <Footer />
            </div>
        );
    }

    const introVideoInfo = detectVideoSource(course.file);
    const statusInfo = getPlatformStatusInfo(course.platform_status, course.rejection_reason);
    const teacherName = course.teacher?.full_name || "Instruktur Tanpa Nama";
    const teacherImage = course.teacher?.image ? getImageUrl(course.teacher.image) : DEFAULT_AVATAR_URL;

    return (
        <div className="admin-page-wrapper">
            <AdminHeader />

            <main className="admin-dashboard-container acrd-page-bg">
                <div className="container-fluid px-3 px-xl-4 footer-container pb-3">
                    {/* Top Navigation & Breadcrumb Bar */}
                    <div className="acrd-topbar mb-3">
                        <div className="d-flex align-items-center justify-content-between flex-wrap gap-2">
                            <div className="d-flex align-items-center gap-2">
                                <button
                                    className="btn btn-sm btn-outline-secondary acrd-back-btn"
                                    onClick={() => navigate(returnUrl)}
                                    title={`Kembali ke ${returnLabel}`}
                                >
                                    <i className="fas fa-arrow-left me-1"></i>
                                    Kembali
                                </button>
                                <nav aria-label="breadcrumb" className="d-none d-md-flex align-items-center">
                                    <ol className="breadcrumb mb-0 acrd-breadcrumb align-items-center">
                                        <li className="breadcrumb-item d-inline-flex align-items-center">
                                            <Link to={returnUrl}>{returnLabel}</Link>
                                        </li>
                                        <li className="breadcrumb-item d-inline-flex align-items-center">
                                            <span>Review Kursus</span>
                                        </li>
                                        <li className="breadcrumb-item active d-inline-flex align-items-center" aria-current="page">
                                            <span className="acrd-breadcrumb-title" title={course.title}>
                                                {course.title || course.course_id}
                                            </span>
                                        </li>
                                    </ol>
                                </nav>
                            </div>

                            <div className="d-flex align-items-center gap-2 flex-wrap">
                                {course.platform_status === "Published" && course.slug && (
                                    <a
                                        href={`/course-detail/${course.slug}/`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="btn btn-sm btn-outline-teal d-inline-flex align-items-center gap-1"
                                        style={{ fontSize: "0.8rem", padding: "0.3rem 0.65rem" }}
                                        title="Buka halaman publik kursus di tab baru"
                                    >
                                        <i className="fas fa-globe"></i>
                                        <span>Halaman Publik</span>
                                    </a>
                                )}
                                <span className={`acrd-status-pill ${statusInfo.className}`}>
                                    <i className={`${statusInfo.icon} me-1`}></i>
                                    {statusInfo.label}
                                </span>
                                {course.course_type && (
                                    <span className="badge bg-light text-dark border">
                                        <i className="fas fa-cube text-teal me-1"></i>
                                        {getCourseTypeText(course.course_type)}
                                    </span>
                                )}
                                <span className="badge bg-light text-secondary border font-monospace">
                                    ID: {course.course_id}
                                </span>
                            </div>
                        </div>
                    </div>

                    {/* Compact Hero Banner Card */}
                    <div className="acrd-hero-card mb-3">
                        <div className="row g-3 align-items-center">
                            <div className="col-md-auto text-center">
                                <div className="acrd-thumb-wrapper">
                                    <img
                                        src={getImageUrl(course.image)}
                                        alt={course.title}
                                        className="acrd-thumb-img"
                                        onError={(e) => {
                                            e.target.src = DEFAULT_IMAGE_URL;
                                        }}
                                    />
                                    {course.file && (
                                        <button
                                            type="button"
                                            className="acrd-thumb-play-btn"
                                            onClick={() => setShowIntroVideoInline(!showIntroVideoInline)}
                                            title="Tonton Video Pengantar"
                                        >
                                            <i className="fas fa-play"></i>
                                        </button>
                                    )}
                                </div>
                            </div>
                            <div className="col">
                                <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
                                    <span className="badge bg-teal-subtle text-teal fw-semibold">
                                        <i className="fas fa-folder me-1"></i>
                                        {course.category?.title || "Kategori Umum"}
                                    </span>
                                    <span className="badge bg-light text-dark border">
                                        {getLevelText(course.level)}
                                    </span>
                                    <span
                                        className="badge acrd-badge-jp border"
                                        title="Bobot: Sesuai Standar UU ASN No. 20/2023 Pasal 49 (1 JP = 45 menit / Target min. 20 JP/tahun)"
                                    >
                                        <i className="fas fa-award me-1" style={{ color: "#d97706" }}></i>
                                        {liveStats.calculatedJp} JP (Standar UU ASN)
                                    </span>
                                    <span className="badge bg-light text-muted border">
                                        <i className="fas fa-users text-primary me-1"></i>
                                        {getTargetAudienceText(course.target_audience)}
                                    </span>
                                    {course.review_submitted_date && (
                                        <span className="badge bg-light text-secondary border">
                                            <i className="fas fa-calendar-check text-success me-1"></i>
                                            Diajukan: {new Date(course.review_submitted_date).toLocaleDateString("id-ID", {
                                                day: "numeric",
                                                month: "short",
                                                year: "numeric"
                                            })}
                                        </span>
                                    )}
                                </div>

                                <h1 className="acrd-hero-title mb-2">{course.title}</h1>

                                <div className="d-flex flex-wrap align-items-center gap-3 acrd-instructor-line">
                                    <div className="d-flex align-items-center gap-2">
                                        <UserAvatar
                                            src={teacherImage}
                                            name={teacherName}
                                            userId={course?.teacher?.user_id || course?.teacher?.id}
                                            role="Instruktur"
                                            userType={course?.teacher?.user_type}
                                            organization={course?.teacher?.unor_nama || course?.teacher?.organization_unit_name}
                                            position={course?.teacher?.jabatan_name || course?.teacher?.position_name || course?.teacher?.jenis_jabatan}
                                            instansi={course?.teacher?.instansi_asal}
                                            pekerjaan={course?.teacher?.pekerjaan}
                                            profileUrl={course?.teacher?.id ? `/instructor-profile/${course.teacher.id}/` : null}
                                            size={36}
                                        />
                                        <div>
                                            <span className="text-muted small d-block" style={{ fontSize: "0.75rem", lineHeight: 1 }}>Instruktur</span>
                                            <strong className="text-dark small">{teacherName}</strong>
                                        </div>
                                    </div>

                                    {course.teacher?.email && (
                                        <div className="text-muted small border-start ps-3 d-none d-sm-block">
                                            <i className="fas fa-envelope text-secondary me-1"></i>
                                            {course.teacher.email}
                                        </div>
                                    )}

                                    {course.average_rating > 0 && (
                                        <div className="d-flex align-items-center gap-1 border-start ps-3">
                                            <i className="fas fa-star text-warning"></i>
                                            <strong className="text-dark small">{Number(course.average_rating).toFixed(1)}</strong>
                                            <span className="text-muted small">({course.rating_count || 0} ulasan)</span>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Inline Intro Video Player (Collapsible) */}
                        {showIntroVideoInline && course.file && (
                            <div className="acrd-intro-player-box mt-3 pt-3 border-top">
                                <div className="d-flex align-items-center justify-content-between mb-2">
                                    <div className="d-flex align-items-center gap-2">
                                        <i className={`${introVideoInfo.icon} me-1`} style={{ color: introVideoInfo.color }}></i>
                                        <strong className="small">Video Pengantar Kursus ({introVideoInfo.label})</strong>
                                    </div>
                                    <div className="d-flex gap-2">
                                        <a
                                            href={convertEmbedUrlToViewable(course.file, introVideoInfo.type)}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="btn btn-xs btn-outline-secondary"
                                            style={{ fontSize: "0.75rem", padding: "2px 8px" }}
                                        >
                                            <i className="fas fa-external-link-alt me-1"></i> Tab Baru
                                        </a>
                                        <button
                                            type="button"
                                            className="btn btn-xs btn-secondary"
                                            style={{ fontSize: "0.75rem", padding: "2px 8px" }}
                                            onClick={() => setShowIntroVideoInline(false)}
                                        >
                                            <i className="fas fa-times me-1"></i> Tutup
                                        </button>
                                    </div>
                                </div>
                                <div className="acrd-video-container-responsive">
                                    {introVideoInfo.type === "youtube" ? (
                                        <iframe
                                            src={getEmbedUrl(course.file)}
                                            title="Video Pengantar Kursus"
                                            frameBorder="0"
                                            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                                            allowFullScreen
                                        ></iframe>
                                    ) : introVideoInfo.type === "google_drive" ? (
                                        <iframe
                                            src={getEmbedUrl(course.file)}
                                            title="Video Pengantar Google Drive"
                                            frameBorder="0"
                                            allow="autoplay"
                                            allowFullScreen
                                        ></iframe>
                                    ) : (
                                        <video controls width="100%" preload="metadata" style={{ borderRadius: "8px", maxHeight: "360px" }}>
                                            <source src={course.file} type="video/mp4" />
                                            Browser Anda tidak mendukung pemutar video HTML5.
                                        </video>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Rejection Alert if previously rejected */}
                    {course.rejection_reason && (
                        <div className="alert alert-danger acrd-alert-compact mb-3 d-flex align-items-start justify-content-between gap-2 shadow-sm">
                            <div className="d-flex align-items-start gap-2">
                                <i className="fas fa-exclamation-triangle text-danger mt-1 flex-shrink-0"></i>
                                <div>
                                    <strong className="d-block small">Catatan Penolakan / Revisi Sebelumnya:</strong>
                                    <span className="small text-dark" style={{ whiteSpace: "pre-line" }}>{course.rejection_reason}</span>
                                </div>
                            </div>
                            <button
                                type="button"
                                className="btn btn-xs btn-outline-danger flex-shrink-0"
                                style={{ fontSize: "0.72rem", padding: "2px 8px", borderRadius: "4px" }}
                                onClick={() => {
                                    navigator.clipboard.writeText(course.rejection_reason);
                                    Toast().fire({ icon: "success", title: "Catatan revisi disalin ke clipboard" });
                                }}
                                title="Salin catatan revisi ke clipboard"
                            >
                                <i className="fas fa-copy me-1"></i> Salin
                            </button>
                        </div>
                    )}

                    {/* Main 2-Column High-Density Layout */}
                    <div className="row g-3">
                        {/* LEFT COLUMN: Main Content Explorer (Tabs, Curriculum, Quizzes, Gamification, Description) */}
                        <div className="col-lg-8">
                            {/* Navigation Tabs Bar */}
                            <div className="acrd-card acrd-tabs-card mb-3 p-2">
                                <div className="nav nav-pills acrd-pills gap-1" role="tablist">
                                    <button
                                        type="button"
                                        className={`nav-link ${activeTab === "curriculum" ? "active" : ""}`}
                                        onClick={() => setActiveTab("curriculum")}
                                    >
                                        <i className="fas fa-book-open me-1"></i>
                                        Kurikulum
                                        <span className="badge ms-1">{liveStats.lessonsCount + liveStats.curriculumQuizzesCount}</span>
                                    </button>
                                    <button
                                        type="button"
                                        className={`nav-link ${activeTab === "quizzes" ? "active" : ""}`}
                                        onClick={() => setActiveTab("quizzes")}
                                    >
                                        <i className="fas fa-list-check me-1"></i>
                                        Kuis
                                        <span className="badge ms-1">{liveStats.quizzesCount}</span>
                                    </button>
                                    <button
                                        type="button"
                                        className={`nav-link ${activeTab === "games" ? "active" : ""}`}
                                        onClick={() => setActiveTab("games")}
                                    >
                                        <i className="fas fa-gamepad me-1"></i>
                                        Gamifikasi
                                        <span className="badge ms-1">{liveStats.gamesCount}</span>
                                    </button>
                                    <button
                                        type="button"
                                        className={`nav-link ${activeTab === "certificate" ? "active" : ""}`}
                                        onClick={() => {
                                            setActiveTab("certificate");
                                            setTimeout(() => handleFitCertScale(), 100);
                                        }}
                                    >
                                        <i className="fas fa-certificate me-1"></i>
                                        Sertifikat
                                        <span className="badge ms-1" style={{ backgroundColor: "#fef3c7", color: "#b45309" }}>
                                            {effectiveTemplateConfig?.page_count === 2 ? "2 Hal" : "1 Hal"}
                                        </span>
                                    </button>
                                    <button
                                        type="button"
                                        className={`nav-link ${activeTab === "overview" ? "active" : ""}`}
                                        onClick={() => setActiveTab("overview")}
                                    >
                                        <i className="fas fa-info-circle me-1"></i>
                                        Deskripsi & Silabus
                                    </button>
                                    <button
                                        type="button"
                                        className={`nav-link ms-auto text-secondary ${activeTab === "all" ? "active" : ""}`}
                                        onClick={() => setActiveTab("all")}
                                        title="Tampilkan seluruh konten sekaligus"
                                    >
                                        <i className="fas fa-layer-group me-1"></i>
                                        Semua
                                    </button>
                                </div>
                            </div>

                            {/* TAB 1: CURRICULUM & LECTURES */}
                            {(activeTab === "curriculum" || activeTab === "all") && (
                                <div className="acrd-card mb-3">
                                    <div className="d-flex align-items-center justify-content-between mb-2 pb-2 border-bottom">
                                        <div className="d-flex align-items-center gap-2">
                                            <i className="fas fa-graduation-cap text-teal"></i>
                                            <h3 className="acrd-card-title mb-0">Kurikulum & Materi Pembelajaran</h3>
                                            <span className="badge bg-teal-subtle text-teal">
                                                {liveStats.sectionsCount} Bagian • {liveStats.lessonsCount} Pelajaran{liveStats.curriculumQuizzesCount > 0 ? ` • ${liveStats.curriculumQuizzesCount} Kuis` : ""}
                                            </span>
                                        </div>
                                        <button
                                            type="button"
                                            className="btn btn-xs btn-outline-teal"
                                            onClick={toggleAllSections}
                                            style={{ fontSize: "0.75rem", padding: "3px 8px" }}
                                        >
                                            <i className="fas fa-expand-alt me-1"></i> Buka/Tutup Semua
                                        </button>
                                    </div>

                                    {course.curriculum && course.curriculum.length > 0 ? (
                                        <div className="acrd-curriculum-list">
                                            {course.curriculum.map((section, sIdx) => {
                                                const sectionId = section.variant_id || section.id || `sec-${sIdx}`;
                                                const isExpanded = !!expandedSections[sectionId];
                                                const items = section.variant_items || section.items || [];
                                                let secDuration = 0;
                                                let secLessons = 0;
                                                let secQuizzes = 0;

                                                items.forEach((it) => {
                                                    const isItQuiz = it.item_type === "quiz" || it.item_type === "pre_test" || it.item_type === "post_test" || Boolean(it.quiz_id) || Boolean(it.quiz) || Boolean(it.quiz_detail);
                                                    if (isItQuiz) {
                                                        secQuizzes++;
                                                    } else {
                                                        secLessons++;
                                                        if (it.duration_seconds) secDuration += Number(it.duration_seconds);
                                                    }
                                                });

                                                const summaryParts = [];
                                                if (secLessons > 0) summaryParts.push(`${secLessons} Pelajaran`);
                                                if (secQuizzes > 0) summaryParts.push(`${secQuizzes} Kuis`);
                                                const countText = summaryParts.join(" • ") || "0 Materi";

                                                return (
                                                    <div key={sectionId} className="acrd-section-block mb-2">
                                                        <div
                                                            className={`acrd-section-header ${isExpanded ? "expanded" : ""}`}
                                                            onClick={() => toggleSection(sectionId)}
                                                            role="button"
                                                            tabIndex={0}
                                                        >
                                                            <div className="d-flex align-items-center gap-2 flex-grow-1 overflow-hidden">
                                                                <span className="acrd-sec-badge">
                                                                    Bagian {sIdx + 1}
                                                                </span>
                                                                <strong className="acrd-sec-title text-truncate">
                                                                    {section.title}
                                                                </strong>
                                                            </div>
                                                            <div className="d-flex align-items-center gap-2 flex-shrink-0">
                                                                <span className="text-muted small" style={{ fontSize: "0.75rem" }}>
                                                                    {countText} {secDuration > 0 && `• ${formatDuration(secDuration)}`}
                                                                </span>
                                                                <i className={`fas fa-chevron-down acrd-chevron ${isExpanded ? "rotated" : ""}`}></i>
                                                            </div>
                                                        </div>

                                                        {isExpanded && (
                                                            <div className="acrd-section-body">
                                                                {items.length === 0 ? (
                                                                    <div className="text-center py-3 text-muted small fst-italic">
                                                                        <i className="fas fa-inbox me-1"></i> Belum ada materi di bagian ini.
                                                                    </div>
                                                                ) : (
                                                                    <div className="acrd-lectures-stack">
                                                                        {items.map((lecture, lIdx) => {
                                                                            const lectureId = lecture.variant_item_id || lecture.id || `lec-${lIdx}`;
                                                                            const isPreviewOpen = !!expandedLecturePreview[lectureId];
                                                                            const isOpenAssignment = lecture.item_type === "open_assignment" || lecture.file_type === "open_assignment";
                                                                            const openQuestions = Array.isArray(lecture.open_assignment_questions) ? lecture.open_assignment_questions : [];
                                                                            const isQuiz = !isOpenAssignment && (lecture.item_type === "quiz" || lecture.item_type === "pre_test" || lecture.item_type === "post_test" || Boolean(lecture.quiz_id) || Boolean(lecture.quiz) || Boolean(lecture.quiz_detail));

                                                                            const quizTargetId = lecture.quiz_id ||
                                                                                (lecture.quiz && typeof lecture.quiz === 'object' ? (lecture.quiz.quiz_id || lecture.quiz.id) : lecture.quiz) ||
                                                                                lecture.quiz_detail?.quiz_id ||
                                                                                lecture.quiz_detail?.id;

                                                                            const targetQuiz = isQuiz
                                                                                ? ((course.quizzes || []).find(q =>
                                                                                    quizTargetId && (String(q.quiz_id) === String(quizTargetId) || String(q.id) === String(quizTargetId))
                                                                                ) || (lecture.quiz && typeof lecture.quiz === 'object' ? lecture.quiz : null) || lecture.quiz_detail)
                                                                                : null;

                                                                            const itemTitle = lecture.title || targetQuiz?.title || (isQuiz ? "Kuis" : "Materi");
                                                                            const itemDescription = lecture.description || targetQuiz?.description || "";
                                                                            const questionCount = targetQuiz?.questions?.length || targetQuiz?.total_questions || targetQuiz?.question_count || 0;
                                                                            const isPrePost = lecture.item_type === "pre_test" || lecture.item_type === "post_test" || targetQuiz?.quiz_type === "pre_post_test" || (itemTitle && (itemTitle.toLowerCase().includes("pre-test") || itemTitle.toLowerCase().includes("post-test") || itemTitle.toLowerCase().includes("pre test") || itemTitle.toLowerCase().includes("post test")));
                                                                            const isPreTest = lecture.item_type === "pre_test" || (isPrePost && itemTitle?.toLowerCase().includes("pre"));
                                                                            const isPostTest = lecture.item_type === "post_test" || (isPrePost && itemTitle?.toLowerCase().includes("post"));
                                                                            const blueprintRules = Array.isArray(targetQuiz?.blueprint_rules) ? targetQuiz.blueprint_rules : [];
                                                                            const questionDisplayCount = parseInt(targetQuiz?.question_display_count || 0);
                                                                            const hasRandomBank = !isPrePost && questionDisplayCount > 0 && questionCount > 0;
                                                                            const isQuizWeighted = targetQuiz?.scoring_mode === "weighted";
                                                                            const targetQuizMaxPoints = isQuizWeighted ? getWeightedQuizMaxPoints(targetQuiz) : 100;

                                                                            const rawFile = lecture.file || lecture.youtubeLink || lecture.gdriveLink || lecture.uploadedFile || "";
                                                                            const fileUrl = rawFile.startsWith("http") || rawFile.startsWith("blob:") || rawFile.startsWith("data:")
                                                                                ? rawFile
                                                                                : getMediaUrl(rawFile);
                                                                            const fileLower = (rawFile || "").toLowerCase();
                                                                            const ext = fileLower.split("?")[0].split(".").pop();
                                                                            const fileType = (lecture.file_type || "").toLowerCase();

                                                                            const scormModuleId = lecture.learning_module_info?.id ||
                                                                                lecture.learning_module?.id ||
                                                                                (typeof lecture.learning_module === "number" ? lecture.learning_module : null) ||
                                                                                lecture.learning_module_id;
                                                                            const isScorm = !isQuiz && !isOpenAssignment && (fileType === "scorm" || Boolean(scormModuleId) || Boolean(lecture.learning_module_info));
                                                                            const scormTitle = lecture.learning_module_info?.judul || lecture.title;
                                                                            const scormPlayerUrl = scormModuleId
                                                                                ? `/modules/${scormModuleId}/player/`
                                                                                : (lecture.learning_module_info?.player_url ? getImageUrl(lecture.learning_module_info.player_url) : null);

                                                                            const isVideo = !isQuiz && !isScorm && !isOpenAssignment && (
                                                                                fileType === "video" ||
                                                                                ['mp4', 'avi', 'mov', 'mkv', 'webm', 'ogv'].includes(ext) ||
                                                                                fileLower.includes("youtube") ||
                                                                                fileLower.includes("youtu.be") ||
                                                                                (fileLower.includes("drive.google.com") && !fileLower.includes("presentation"))
                                                                            );

                                                                            const isPresentation = !isQuiz && !isScorm && !isVideo && (
                                                                                fileType === "presentation" ||
                                                                                ['ppt', 'pptx', 'odp'].includes(ext) ||
                                                                                fileLower.includes("docs.google.com/presentation")
                                                                            );

                                                                            const isPdf = !isQuiz && !isScorm && !isVideo && !isPresentation && (
                                                                                fileType === "pdf" ||
                                                                                ext === "pdf"
                                                                            );

                                                                            const isAudio = !isQuiz && !isScorm && !isVideo && !isPresentation && !isPdf && (
                                                                                fileType === "audio" ||
                                                                                ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac'].includes(ext)
                                                                            );

                                                                            const isWordDoc = !isQuiz && !isScorm && !isVideo && !isPresentation && !isPdf && !isAudio && (
                                                                                fileType === "document" ||
                                                                                ['doc', 'docx', 'odt', 'rtf', 'txt'].includes(ext)
                                                                            );

                                                                            const isWebLink = !isQuiz && !isScorm && !isVideo && !isPresentation && !isPdf && !isAudio && !isWordDoc && (
                                                                                fileType === "website" ||
                                                                                fileType === "url" ||
                                                                                fileType === "link" ||
                                                                                Boolean(rawFile && rawFile.startsWith("http"))
                                                                            );

                                                                            const durText = formatLectureDuration(lecture);

                                                                            return (
                                                                                <div key={lectureId} className={`acrd-lecture-row ${isQuiz ? "acrd-quiz-item-row" : ""}`}>
                                                                                    <div className="d-flex align-items-center justify-content-between flex-wrap gap-2">
                                                                                        <div className="d-flex align-items-center gap-2 flex-grow-1 overflow-hidden">
                                                                                            <span
                                                                                                className={`acrd-lec-num ${isQuiz ? "acrd-quiz-num" : ""}`}
                                                                                                title={isQuiz ? "Kuis Kurikulum" : `Pelajaran ke-${lIdx + 1}`}
                                                                                            >
                                                                                                {isQuiz ? <i className="fas fa-tasks" style={{ fontSize: "0.65rem" }}></i> : lIdx + 1}
                                                                                            </span>
                                                                                            <div className="text-truncate">
                                                                                                <div className="fw-semibold small text-dark text-truncate">
                                                                                                    {itemTitle}
                                                                                                </div>
                                                                                                {itemDescription && (
                                                                                                    <div className="text-muted text-truncate" style={{ fontSize: "0.75rem" }}>
                                                                                                        {itemDescription}
                                                                                                    </div>
                                                                                                )}
                                                                                            </div>
                                                                                        </div>

                                                                                        <div className="d-flex align-items-center gap-2 flex-shrink-0">
                                                                                            {/* Media Type Badge */}
                                                                                            {isOpenAssignment ? (
                                                                                                <>
                                                                                                    <span className="badge small py-1" style={{ backgroundColor: "#eff6ff", color: "#1d4ed8", border: "1px solid #bfdbfe" }}>
                                                                                                        <i className="fas fa-file-signature me-1"></i> Tugas Isian
                                                                                                    </span>
                                                                                                    <span className="badge bg-light text-dark border small py-1">
                                                                                                        <i className="fas fa-list-ol text-primary me-1"></i> {openQuestions.length} Pertanyaan
                                                                                                    </span>
                                                                                                </>
                                                                                            ) : isQuiz ? (
                                                                                                <>
                                                                                                    {isPreTest ? (
                                                                                                        <span className="badge small py-1" style={{ backgroundColor: "#ede9fe", color: "#6d28d9", border: "1px solid #ddd6fe" }}>
                                                                                                            <i className="fas fa-graduation-cap me-1"></i> Pre-Test
                                                                                                        </span>
                                                                                                    ) : isPostTest ? (
                                                                                                        <span className="badge small py-1" style={{ backgroundColor: "#e0f2fe", color: "#0369a1", border: "1px solid #bae6fd" }}>
                                                                                                            <i className="fas fa-user-graduate me-1"></i> Post-Test
                                                                                                        </span>
                                                                                                    ) : isPrePost ? (
                                                                                                        <span className="badge small py-1" style={{ backgroundColor: "#ede9fe", color: "#6d28d9", border: "1px solid #ddd6fe" }}>
                                                                                                            <i className="fas fa-graduation-cap me-1"></i> Pre/Post-Test
                                                                                                        </span>
                                                                                                    ) : (
                                                                                                        <span className="badge small py-1" style={{ backgroundColor: "#fffbeb", color: "#b45309", border: "1px solid #fde68a" }}>
                                                                                                            <i className="fas fa-clipboard-check me-1"></i> Kuis Modul
                                                                                                        </span>
                                                                                                    )}

                                                                                                    {isPrePost ? (
                                                                                                        blueprintRules.length > 0 ? (
                                                                                                            <span className="badge small py-1" style={{ backgroundColor: "#fdf4ff", color: "#a21caf", border: "1px solid #f5d0fe" }} title={`Soal diundi acak dari ${blueprintRules.length} modul kuis sumber`}>
                                                                                                                <i className="fas fa-random me-1"></i> Blueprint ({blueprintRules.length} Modul)
                                                                                                            </span>
                                                                                                        ) : (
                                                                                                            <span className="badge bg-warning-subtle text-warning border small py-1" title="Pre/Post-Test ini belum memiliki konfigurasi blueprint bank modul">
                                                                                                                <i className="fas fa-exclamation-triangle me-1"></i> Tanpa Blueprint
                                                                                                            </span>
                                                                                                        )
                                                                                                    ) : hasRandomBank ? (
                                                                                                        <span className="badge small py-1" style={{ backgroundColor: "#ccfbf1", color: "#0f766e", border: "1px solid #99f6e4" }} title={`Sistem Bank Soal Acak: menyajikan ${questionDisplayCount} butir acak dari total ${questionCount} soal di bank`}>
                                                                                                            <i className="fas fa-dice me-1"></i> Acak: {questionDisplayCount} / {questionCount} Soal
                                                                                                        </span>
                                                                                                    ) : (
                                                                                                        <span className="badge bg-light text-dark border small py-1">
                                                                                                            <i className="fas fa-question-circle text-warning me-1"></i> {questionCount} Soal
                                                                                                        </span>
                                                                                                    )}

                                                                                                    {isQuizWeighted && (
                                                                                                        <span
                                                                                                            className="badge small py-1"
                                                                                                            style={{ backgroundColor: "#fef3c7", color: "#92400e", border: "1px solid #fde68a" }}
                                                                                                            title="Mode Penilaian Bobot Poin: tiap pilihan memiliki bobot poin tersendiri"
                                                                                                        >
                                                                                                            <i className="fas fa-balance-scale me-1"></i> Bobot Poin
                                                                                                        </span>
                                                                                                    )}

                                                                                                    {targetQuiz?.passing_score !== undefined && (
                                                                                                        <span className="badge bg-light text-secondary border small py-1" title="Nilai Kelulusan Minimum">
                                                                                                            <i className="fas fa-award text-success me-1"></i> Min Skor: {formatQuizNumber(targetQuiz.passing_score, "70")}
                                                                                                            {isQuizWeighted && targetQuizMaxPoints > 0 ? ` / ${formatQuizNumber(targetQuizMaxPoints)} Poin` : ""}
                                                                                                        </span>
                                                                                                    )}
                                                                                                    {targetQuiz?.duration_minutes ? (
                                                                                                        <span className="badge bg-light text-dark border small py-1 font-monospace" title="Batas Waktu Pengerjaan">
                                                                                                            <i className="fas fa-clock text-muted me-1"></i> {targetQuiz.duration_minutes}m
                                                                                                        </span>
                                                                                                    ) : null}
                                                                                                </>
                                                                                            ) : isVideo ? (
                                                                                                <span className="badge bg-teal-subtle text-teal border border-teal-subtle small py-1">
                                                                                                    <i className="fas fa-play-circle me-1"></i> Video
                                                                                                </span>
                                                                                            ) : isScorm ? (
                                                                                                <span className="badge bg-purple-subtle text-purple border border-purple-subtle small py-1" style={{ backgroundColor: "#f3e8ff", color: "#7e22ce" }}>
                                                                                                    <i className="fas fa-cube me-1"></i> SCORM 1.2
                                                                                                </span>
                                                                                            ) : isPresentation ? (
                                                                                                <span className="badge small py-1" style={{ backgroundColor: "#fff7ed", color: "#c2410c", border: "1px solid #fed7aa" }}>
                                                                                                    <i className="fas fa-file-powerpoint me-1" style={{ color: "#ea580c" }}></i> Presentasi (PPT)
                                                                                                </span>
                                                                                            ) : isPdf ? (
                                                                                                <span className="badge small py-1" style={{ backgroundColor: "#fef2f2", color: "#dc2626", border: "1px solid #fecaca" }}>
                                                                                                    <i className="fas fa-file-pdf me-1"></i> Dokumen PDF
                                                                                                </span>
                                                                                            ) : isAudio ? (
                                                                                                <span className="badge small py-1" style={{ backgroundColor: "#f0f9ff", color: "#0284c7", border: "1px solid #bae6fd" }}>
                                                                                                    <i className="fas fa-headphones me-1"></i> Audio
                                                                                                </span>
                                                                                            ) : isWordDoc ? (
                                                                                                <span className="badge small py-1" style={{ backgroundColor: "#eff6ff", color: "#2563eb", border: "1px solid #bfdbfe" }}>
                                                                                                    <i className="fas fa-file-word me-1"></i> Naskah / Dokumen
                                                                                                </span>
                                                                                            ) : isWebLink ? (
                                                                                                <span className="badge small py-1" style={{ backgroundColor: "#f8fafc", color: "#334155", border: "1px solid #cbd5e1" }}>
                                                                                                    <i className="fas fa-globe me-1 text-primary"></i> Halaman Web
                                                                                                </span>
                                                                                            ) : (
                                                                                                <span className="badge bg-light text-secondary border small py-1">
                                                                                                    <i className="fas fa-file-alt me-1"></i> {lecture.file_type ? lecture.file_type.toUpperCase() : "Dokumen"}
                                                                                                </span>
                                                                                            )}

                                                                                            {!isQuiz && durText && (
                                                                                                <span className="badge bg-light text-dark border small py-1 font-monospace">
                                                                                                    <i className="fas fa-clock text-muted me-1"></i> {durText}
                                                                                                </span>
                                                                                            )}

                                                                                            {!isQuiz && lecture.completion_question && (
                                                                                                <span className="badge bg-success-subtle text-success border border-success-subtle small py-1" title="Terdapat Pertanyaan Penyelesaian">
                                                                                                    <i className="fas fa-question-circle me-1"></i> Checkpoint
                                                                                                </span>
                                                                                            )}

                                                                                            {/* Action buttons */}
                                                                                            {isOpenAssignment ? (
                                                                                                <button
                                                                                                    type="button"
                                                                                                    className={`btn btn-xs ${isPreviewOpen ? "btn-primary" : "btn-outline-primary"}`}
                                                                                                    onClick={() => toggleLecturePreview(lectureId)}
                                                                                                    style={{ fontSize: "0.75rem", padding: "2px 8px" }}
                                                                                                    title={isPreviewOpen ? "Tutup Pratinjau Tugas Isian" : "Lihat Pertanyaan Tugas Isian"}
                                                                                                >
                                                                                                    <i className={`fas ${isPreviewOpen ? "fa-eye-slash" : "fa-eye"} me-1`}></i>
                                                                                                    {isPreviewOpen ? "Tutup" : "Lihat Pertanyaan"}
                                                                                                </button>
                                                                                            ) : isQuiz ? (
                                                                                                <div className="d-flex align-items-center gap-1">
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        className={`btn btn-xs ${isPreviewOpen ? "btn-warning text-dark" : "btn-outline-warning text-dark"}`}
                                                                                                        onClick={() => toggleLecturePreview(lectureId)}
                                                                                                        style={{ fontSize: "0.75rem", padding: "2px 8px" }}
                                                                                                        title={isPreviewOpen ? "Tutup Pratinjau Kuis" : "Lihat Pratinjau Soal Kuis"}
                                                                                                    >
                                                                                                        <i className={`fas ${isPreviewOpen ? "fa-eye-slash" : "fa-eye"} me-1`}></i>
                                                                                                        {isPreviewOpen ? "Tutup" : "Pratinjau Kuis"}
                                                                                                    </button>
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        className="btn btn-xs btn-outline-secondary"
                                                                                                        onClick={() => {
                                                                                                            setActiveTab("quizzes");
                                                                                                            const qId = targetQuiz?.quiz_id || targetQuiz?.id;
                                                                                                            if (qId) {
                                                                                                                setExpandedQuizzes(prev => ({ ...prev, [qId]: true }));
                                                                                                            }
                                                                                                        }}
                                                                                                        style={{ fontSize: "0.75rem", padding: "2px 8px" }}
                                                                                                        title="Buka tab Kuis untuk rincian lengkap"
                                                                                                    >
                                                                                                        <i className="fas fa-external-link-alt me-1"></i> Tab Kuis
                                                                                                    </button>
                                                                                                </div>
                                                                                            ) : (
                                                                                                <>
                                                                                                    {isVideo && rawFile && (
                                                                                                        <button
                                                                                                            type="button"
                                                                                                            className={`btn btn-xs ${isPreviewOpen ? "btn-teal" : "btn-outline-teal"}`}
                                                                                                            onClick={() => toggleLecturePreview(lectureId)}
                                                                                                            style={{ fontSize: "0.75rem", padding: "2px 8px" }}
                                                                                                            title={isPreviewOpen ? "Tutup Pratinjau Video" : "Lihat Pratinjau Video"}
                                                                                                        >
                                                                                                            <i className={`fas ${isPreviewOpen ? "fa-eye-slash" : "fa-play-circle"} me-1`}></i>
                                                                                                            {isPreviewOpen ? "Tutup" : "Pratinjau"}
                                                                                                        </button>
                                                                                                    )}

                                                                                                    {isScorm && (
                                                                                                        <button
                                                                                                            type="button"
                                                                                                            className={`btn btn-xs ${isPreviewOpen ? "btn-purple" : "btn-outline-purple"}`}
                                                                                                            onClick={() => toggleLecturePreview(lectureId)}
                                                                                                            style={{ fontSize: "0.75rem", padding: "2px 8px" }}
                                                                                                            title="Lihat Pratinjau Modul SCORM"
                                                                                                        >
                                                                                                            <i className={`fas ${isPreviewOpen ? "fa-eye-slash" : "fa-play-circle"} me-1`}></i>
                                                                                                            {isPreviewOpen ? "Tutup" : "Pratinjau SCORM"}
                                                                                                        </button>
                                                                                                    )}

                                                                                                    {isPresentation && rawFile && (
                                                                                                        <button
                                                                                                            type="button"
                                                                                                            className={`btn btn-xs ${isPreviewOpen ? "btn-warning text-dark" : "btn-outline-warning text-warning-emphasis"}`}
                                                                                                            onClick={() => toggleLecturePreview(lectureId)}
                                                                                                            style={{ fontSize: "0.75rem", padding: "2px 8px", borderColor: "#f59e0b" }}
                                                                                                            title={isPreviewOpen ? "Tutup Pratinjau Slide" : "Lihat Pratinjau Paparan Presentasi"}
                                                                                                        >
                                                                                                            <i className={`fas ${isPreviewOpen ? "fa-eye-slash" : "fa-file-powerpoint"} me-1`}></i>
                                                                                                            {isPreviewOpen ? "Tutup" : "Pratinjau Slide"}
                                                                                                        </button>
                                                                                                    )}

                                                                                                    {isPdf && rawFile && (
                                                                                                        <button
                                                                                                            type="button"
                                                                                                            className={`btn btn-xs ${isPreviewOpen ? "btn-danger" : "btn-outline-danger"}`}
                                                                                                            onClick={() => toggleLecturePreview(lectureId)}
                                                                                                            style={{ fontSize: "0.75rem", padding: "2px 8px" }}
                                                                                                            title={isPreviewOpen ? "Tutup Pratinjau PDF" : "Lihat Pratinjau Dokumen PDF"}
                                                                                                        >
                                                                                                            <i className={`fas ${isPreviewOpen ? "fa-eye-slash" : "fa-file-pdf"} me-1`}></i>
                                                                                                            {isPreviewOpen ? "Tutup" : "Pratinjau PDF"}
                                                                                                        </button>
                                                                                                    )}

                                                                                                    {isAudio && rawFile && (
                                                                                                        <button
                                                                                                            type="button"
                                                                                                            className={`btn btn-xs ${isPreviewOpen ? "btn-primary" : "btn-outline-primary"}`}
                                                                                                            onClick={() => toggleLecturePreview(lectureId)}
                                                                                                            style={{ fontSize: "0.75rem", padding: "2px 8px" }}
                                                                                                            title={isPreviewOpen ? "Tutup Pratinjau Audio" : "Dengarkan Pratinjau Audio"}
                                                                                                        >
                                                                                                            <i className={`fas ${isPreviewOpen ? "fa-eye-slash" : "fa-headphones"} me-1`}></i>
                                                                                                            {isPreviewOpen ? "Tutup" : "Pratinjau Audio"}
                                                                                                        </button>
                                                                                                    )}

                                                                                                    {isWordDoc && rawFile && (
                                                                                                        <button
                                                                                                            type="button"
                                                                                                            className={`btn btn-xs ${isPreviewOpen ? "btn-primary" : "btn-outline-primary"}`}
                                                                                                            onClick={() => toggleLecturePreview(lectureId)}
                                                                                                            style={{ fontSize: "0.75rem", padding: "2px 8px" }}
                                                                                                            title={isPreviewOpen ? "Tutup Info Dokumen" : "Lihat Info Dokumen"}
                                                                                                        >
                                                                                                            <i className={`fas ${isPreviewOpen ? "fa-eye-slash" : "fa-file-word"} me-1`}></i>
                                                                                                            {isPreviewOpen ? "Tutup" : "Pratinjau"}
                                                                                                        </button>
                                                                                                    )}

                                                                                                    {isWebLink && rawFile && (
                                                                                                        <button
                                                                                                            type="button"
                                                                                                            className={`btn btn-xs ${isPreviewOpen ? "btn-secondary text-white" : "btn-outline-secondary"}`}
                                                                                                            onClick={() => toggleLecturePreview(lectureId)}
                                                                                                            style={{ fontSize: "0.75rem", padding: "2px 8px" }}
                                                                                                            title={isPreviewOpen ? "Tutup Pratinjau Halaman Web" : "Buka Pratinjau Halaman Web"}
                                                                                                        >
                                                                                                            <i className={`fas ${isPreviewOpen ? "fa-eye-slash" : "fa-globe"} me-1 text-primary`}></i>
                                                                                                            {isPreviewOpen ? "Tutup" : "Pratinjau"}
                                                                                                        </button>
                                                                                                    )}

                                                                                                    {isWebLink ? (
                                                                                                        <a
                                                                                                            href={fileUrl}
                                                                                                            target="_blank"
                                                                                                            rel="noopener noreferrer"
                                                                                                            className="btn btn-xs btn-outline-primary"
                                                                                                            style={{ fontSize: "0.75rem", padding: "2px 8px" }}
                                                                                                            title="Buka tautan website langsung di tab baru"
                                                                                                        >
                                                                                                            <i className="fas fa-external-link-alt me-1"></i> Tab Baru
                                                                                                        </a>
                                                                                                    ) : rawFile ? (
                                                                                                        <a
                                                                                                            href={fileUrl}
                                                                                                            target="_blank"
                                                                                                            rel="noopener noreferrer"
                                                                                                            download
                                                                                                            className="btn btn-xs btn-outline-secondary"
                                                                                                            style={{ fontSize: "0.75rem", padding: "2px 8px" }}
                                                                                                            title="Unduh / Buka berkas materi asli"
                                                                                                        >
                                                                                                            <i className="fas fa-download me-1"></i> Unduh
                                                                                                        </a>
                                                                                                    ) : null}
                                                                                                </>
                                                                                            )}
                                                                                        </div>
                                                                                    </div>

                                                                                    {/* Inline Open Assignment (Tugas Isian) Preview */}
                                                                                    {isPreviewOpen && isOpenAssignment && (
                                                                                        <div className="mt-2 p-3 rounded bg-light border" style={{ borderLeft: "4px solid #2563eb" }}>
                                                                                            {openQuestions.length === 0 ? (
                                                                                                <div className="text-muted small">
                                                                                                    <i className="fas fa-info-circle me-1"></i>
                                                                                                    Belum ada pertanyaan yang ditambahkan pada Tugas Isian ini.
                                                                                                </div>
                                                                                            ) : (
                                                                                                <div className="d-flex flex-column gap-2">
                                                                                                    {openQuestions.map((oq, oqIdx) => (
                                                                                                        <div key={oq.question_id || `oq-${oqIdx}`} className="p-3 bg-white rounded border shadow-xs">
                                                                                                            <div className="d-flex flex-wrap align-items-start justify-content-between gap-2 mb-2">
                                                                                                                <div className="fw-semibold text-dark small">
                                                                                                                    <span className="badge bg-primary text-white me-2">{oqIdx + 1}</span>
                                                                                                                    {oq.question_text}
                                                                                                                    {oq.is_required !== false && (
                                                                                                                        <span className="text-danger ms-1">*</span>
                                                                                                                    )}
                                                                                                                </div>
                                                                                                                <div className="d-flex flex-wrap gap-1">
                                                                                                                    <span className="badge bg-secondary-subtle text-dark" style={{ fontSize: "0.7rem" }}>
                                                                                                                        Min. {oq.min_words ?? 5} kata / {oq.min_chars ?? 20} kar
                                                                                                                    </span>
                                                                                                                    {oq.enable_ai_check !== false && (
                                                                                                                        <span className="badge bg-info-subtle text-info-emphasis" style={{ fontSize: "0.7rem" }}>
                                                                                                                            <i className="fas fa-robot me-1"></i>Cek AI
                                                                                                                        </span>
                                                                                                                    )}
                                                                                                                </div>
                                                                                                            </div>
                                                                                                            {oq.helper_text && (
                                                                                                                <div className="text-muted fst-italic small mb-2">
                                                                                                                    {oq.helper_text}
                                                                                                                </div>
                                                                                                            )}
                                                                                                            <textarea
                                                                                                                className="form-control form-control-sm bg-light"
                                                                                                                rows={2}
                                                                                                                disabled
                                                                                                                placeholder="Area jawaban teks peserta (kalimat / paragraf)..."
                                                                                                            />
                                                                                                        </div>
                                                                                                    ))}
                                                                                                </div>
                                                                                            )}
                                                                                        </div>
                                                                                    )}

                                                                                    {/* Inline Video Player Preview */}
                                                                                    {isPreviewOpen && isVideo && rawFile && (
                                                                                        <div className="acrd-lecture-preview-box acrd-video-preview-box mt-2 p-2 rounded bg-light border">
                                                                                            <div className="d-flex justify-content-between align-items-center mb-1">
                                                                                                <span className="small text-muted fw-semibold">
                                                                                                    <i className="fas fa-video me-1 text-teal"></i> Pratinjau Video Materi
                                                                                                </span>
                                                                                                <a
                                                                                                    href={convertEmbedUrlToViewable(fileUrl)}
                                                                                                    target="_blank"
                                                                                                    rel="noopener noreferrer"
                                                                                                    className="small text-teal text-decoration-none"
                                                                                                >
                                                                                                    <i className="fas fa-external-link-alt me-1"></i> Buka di Tab Baru
                                                                                                </a>
                                                                                            </div>
                                                                                            {fileLower.includes("youtube") || fileLower.includes("youtu.be") ? (
                                                                                                <iframe
                                                                                                    width="100%"
                                                                                                    height="260"
                                                                                                    src={getEmbedUrl(fileUrl)}
                                                                                                    title={lecture.title}
                                                                                                    frameBorder="0"
                                                                                                    allowFullScreen
                                                                                                    style={{ borderRadius: "6px" }}
                                                                                                ></iframe>
                                                                                            ) : fileLower.includes("drive.google") ? (
                                                                                                <iframe
                                                                                                    width="100%"
                                                                                                    height="260"
                                                                                                    src={getEmbedUrl(fileUrl)}
                                                                                                    title={lecture.title}
                                                                                                    frameBorder="0"
                                                                                                    allowFullScreen
                                                                                                    style={{ borderRadius: "6px" }}
                                                                                                ></iframe>
                                                                                            ) : (
                                                                                                <video controls width="100%" preload="metadata" style={{ borderRadius: "6px", maxHeight: "300px" }}>
                                                                                                    <source src={fileUrl} type="video/mp4" />
                                                                                                    Browser tidak mendukung pemutar video.
                                                                                                </video>
                                                                                            )}
                                                                                        </div>
                                                                                    )}

                                                                                    {/* Inline SCORM Player Preview */}
                                                                                    {isPreviewOpen && isScorm && (
                                                                                        <div className="acrd-lecture-preview-box acrd-scorm-preview-box mt-2 p-2 rounded bg-white border border-purple-subtle shadow-sm">
                                                                                            <div className="d-flex justify-content-between align-items-center mb-2 pb-1 border-bottom">
                                                                                                <div className="d-flex align-items-center gap-2">
                                                                                                    <span className="badge" style={{ backgroundColor: "#f3e8ff", color: "#7e22ce", fontSize: "0.725rem" }}>
                                                                                                        <i className="fas fa-cube me-1"></i> SCORM 1.2
                                                                                                    </span>
                                                                                                    <strong className="small text-dark text-truncate" style={{ maxWidth: "320px" }}>
                                                                                                        {scormTitle}
                                                                                                    </strong>
                                                                                                </div>
                                                                                                <div className="d-flex align-items-center gap-1">
                                                                                                    {scormPlayerUrl && (
                                                                                                        <a
                                                                                                            href={scormPlayerUrl}
                                                                                                            target="_blank"
                                                                                                            rel="noopener noreferrer"
                                                                                                            className="btn btn-xs btn-outline-purple d-inline-flex align-items-center"
                                                                                                            style={{ fontSize: "0.725rem", padding: "3px 8px", lineHeight: 1 }}
                                                                                                            title="Buka player SCORM di tab baru"
                                                                                                        >
                                                                                                            <i className="fas fa-external-link-alt me-1"></i>
                                                                                                            <span>Tab Baru</span>
                                                                                                        </a>
                                                                                                    )}
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        className="btn btn-xs btn-secondary d-inline-flex align-items-center"
                                                                                                        style={{ fontSize: "0.725rem", padding: "3px 8px", lineHeight: 1 }}
                                                                                                        onClick={() => toggleLecturePreview(lectureId)}
                                                                                                    >
                                                                                                        <i className="fas fa-times me-1"></i>
                                                                                                        <span>Tutup</span>
                                                                                                    </button>
                                                                                                </div>
                                                                                            </div>

                                                                                            <div className="acrd-scorm-frame-wrapper position-relative rounded overflow-hidden" style={{ minHeight: "480px", background: "#f8fafc" }}>
                                                                                                {scormPlayerUrl ? (
                                                                                                    <iframe
                                                                                                        src={scormPlayerUrl}
                                                                                                        title={lecture.title || "SCORM Preview"}
                                                                                                        className="w-100 border-0"
                                                                                                        style={{ width: "100%", height: "500px", display: "block" }}
                                                                                                        allow="fullscreen; autoplay"
                                                                                                        allowFullScreen
                                                                                                    />
                                                                                                ) : (
                                                                                                    <div className="text-center py-5 text-muted">
                                                                                                        <i className="fas fa-exclamation-triangle text-warning fa-2x mb-2"></i>
                                                                                                        <p className="small mb-0">Paket modul SCORM tidak ditemukan atau belum diekstrak.</p>
                                                                                                    </div>
                                                                                                )}
                                                                                            </div>
                                                                                        </div>
                                                                                    )}

                                                                                    {/* Inline Presentation (PPT/PPTX & Google Slides) Player Preview */}
                                                                                    {isPreviewOpen && isPresentation && rawFile && (
                                                                                        <div className="acrd-lecture-preview-box acrd-presentation-preview-box mt-2 p-2 rounded bg-white border border-warning-subtle shadow-sm">
                                                                                            <div className="d-flex justify-content-between align-items-center mb-2 pb-1 border-bottom">
                                                                                                <div className="d-flex align-items-center gap-2">
                                                                                                    <span className="badge" style={{ backgroundColor: "#fff7ed", color: "#c2410c", border: "1px solid #fed7aa", fontSize: "0.725rem" }}>
                                                                                                        <i className="fas fa-file-powerpoint me-1" style={{ color: "#ea580c" }}></i> {rawFile.includes('docs.google.com') ? 'Google Slides' : 'Paparan Presentasi (PPTX)'}
                                                                                                    </span>
                                                                                                    <strong className="small text-dark text-truncate" style={{ maxWidth: "340px" }}>
                                                                                                        {lecture.title}
                                                                                                    </strong>
                                                                                                </div>
                                                                                                <div className="d-flex align-items-center gap-1">
                                                                                                    <a
                                                                                                        href={fileUrl}
                                                                                                        target="_blank"
                                                                                                        rel="noopener noreferrer"
                                                                                                        className="btn btn-xs btn-outline-warning d-inline-flex align-items-center text-warning-emphasis"
                                                                                                        style={{ fontSize: "0.725rem", padding: "3px 8px", lineHeight: 1 }}
                                                                                                        title="Buka paparan di tab baru"
                                                                                                    >
                                                                                                        <i className="fas fa-external-link-alt me-1"></i>
                                                                                                        <span>Tab Baru</span>
                                                                                                    </a>
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        className="btn btn-xs btn-secondary d-inline-flex align-items-center"
                                                                                                        style={{ fontSize: "0.725rem", padding: "3px 8px", lineHeight: 1 }}
                                                                                                        onClick={() => toggleLecturePreview(lectureId)}
                                                                                                    >
                                                                                                        <i className="fas fa-times me-1"></i>
                                                                                                        <span>Tutup</span>
                                                                                                    </button>
                                                                                                </div>
                                                                                            </div>
                                                                                            <div className="rounded overflow-hidden border bg-light" style={{ minHeight: "440px" }}>
                                                                                                {rawFile.includes('docs.google.com/presentation') ? (
                                                                                                    <div className="ratio ratio-16x9" style={{ minHeight: "440px" }}>
                                                                                                        <iframe
                                                                                                            src={rawFile.replace('/edit', '/embed').replace('/view', '/embed')}
                                                                                                            title={lecture.title || "Google Slides"}
                                                                                                            style={{ border: 0, width: "100%", height: "100%" }}
                                                                                                            allowFullScreen
                                                                                                        />
                                                                                                    </div>
                                                                                                ) : (
                                                                                                    <PptxRenderer
                                                                                                        fileUrl={fileUrl}
                                                                                                        height="480px"
                                                                                                        showThumbnails={true}
                                                                                                        showToolbar={true}
                                                                                                    />
                                                                                                )}
                                                                                            </div>
                                                                                        </div>
                                                                                    )}

                                                                                    {/* Inline PDF Document Preview */}
                                                                                    {isPreviewOpen && isPdf && rawFile && (
                                                                                        <div className="acrd-lecture-preview-box acrd-pdf-preview-box mt-2 p-2 rounded bg-white border border-danger-subtle shadow-sm">
                                                                                            <div className="d-flex justify-content-between align-items-center mb-2 pb-1 border-bottom">
                                                                                                <div className="d-flex align-items-center gap-2">
                                                                                                    <span className="badge" style={{ backgroundColor: "#fef2f2", color: "#dc2626", border: "1px solid #fecaca", fontSize: "0.725rem" }}>
                                                                                                        <i className="fas fa-file-pdf me-1"></i> Dokumen PDF Materi
                                                                                                    </span>
                                                                                                    <strong className="small text-dark text-truncate" style={{ maxWidth: "340px" }}>
                                                                                                        {lecture.title}
                                                                                                    </strong>
                                                                                                </div>
                                                                                                <div className="d-flex align-items-center gap-1">
                                                                                                    <a
                                                                                                        href={fileUrl}
                                                                                                        target="_blank"
                                                                                                        rel="noopener noreferrer"
                                                                                                        className="btn btn-xs btn-outline-danger d-inline-flex align-items-center"
                                                                                                        style={{ fontSize: "0.725rem", padding: "3px 8px", lineHeight: 1 }}
                                                                                                        title="Buka dokumen PDF di tab baru"
                                                                                                    >
                                                                                                        <i className="fas fa-external-link-alt me-1"></i>
                                                                                                        <span>Tab Baru</span>
                                                                                                    </a>
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        className="btn btn-xs btn-secondary d-inline-flex align-items-center"
                                                                                                        style={{ fontSize: "0.725rem", padding: "3px 8px", lineHeight: 1 }}
                                                                                                        onClick={() => toggleLecturePreview(lectureId)}
                                                                                                    >
                                                                                                        <i className="fas fa-times me-1"></i>
                                                                                                        <span>Tutup</span>
                                                                                                    </button>
                                                                                                </div>
                                                                                            </div>
                                                                                            <div className="rounded overflow-hidden border" style={{ minHeight: "520px", background: "#f8fafc" }}>
                                                                                                <PdfRenderer
                                                                                                    fileUrl={fileUrl}
                                                                                                    height="520px"
                                                                                                    title={lecture.title || "Dokumen PDF"}
                                                                                                    showThumbnails={true}
                                                                                                />
                                                                                            </div>
                                                                                        </div>
                                                                                    )}

                                                                                    {/* Inline Audio Player Preview */}
                                                                                    {isPreviewOpen && isAudio && rawFile && (
                                                                                        <div className="acrd-lecture-preview-box acrd-audio-preview-box mt-2 p-3 rounded bg-white border border-info-subtle shadow-sm">
                                                                                            <div className="d-flex justify-content-between align-items-center mb-3 pb-2 border-bottom">
                                                                                                <div className="d-flex align-items-center gap-2">
                                                                                                    <span className="badge" style={{ backgroundColor: "#f0f9ff", color: "#0284c7", border: "1px solid #bae6fd", fontSize: "0.725rem" }}>
                                                                                                        <i className="fas fa-headphones me-1"></i> Audio Pembelajaran / Podcast
                                                                                                    </span>
                                                                                                    <strong className="small text-dark text-truncate" style={{ maxWidth: "340px" }}>
                                                                                                        {lecture.title}
                                                                                                    </strong>
                                                                                                </div>
                                                                                                <div className="d-flex align-items-center gap-1">
                                                                                                    <a
                                                                                                        href={fileUrl}
                                                                                                        target="_blank"
                                                                                                        rel="noopener noreferrer"
                                                                                                        className="btn btn-xs btn-outline-primary d-inline-flex align-items-center"
                                                                                                        style={{ fontSize: "0.725rem", padding: "3px 8px", lineHeight: 1 }}
                                                                                                        title="Buka audio di tab baru"
                                                                                                    >
                                                                                                        <i className="fas fa-external-link-alt me-1"></i>
                                                                                                        <span>Tab Baru</span>
                                                                                                    </a>
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        className="btn btn-xs btn-secondary d-inline-flex align-items-center"
                                                                                                        style={{ fontSize: "0.725rem", padding: "3px 8px", lineHeight: 1 }}
                                                                                                        onClick={() => toggleLecturePreview(lectureId)}
                                                                                                    >
                                                                                                        <i className="fas fa-times me-1"></i>
                                                                                                        <span>Tutup</span>
                                                                                                    </button>
                                                                                                </div>
                                                                                            </div>

                                                                                            <div className="p-3 rounded-3 bg-light border d-flex flex-column flex-sm-row align-items-center gap-3">
                                                                                                <div
                                                                                                    className="rounded-circle d-flex align-items-center justify-content-center shadow-xs flex-shrink-0"
                                                                                                    style={{
                                                                                                        width: "54px",
                                                                                                        height: "54px",
                                                                                                        background: "linear-gradient(135deg, #0284c7 0%, #0d9488 100%)",
                                                                                                        color: "#fff",
                                                                                                        fontSize: "1.4rem"
                                                                                                    }}
                                                                                                >
                                                                                                    <i className="fas fa-headphones"></i>
                                                                                                </div>
                                                                                                <div className="w-100 flex-grow-1">
                                                                                                    <div className="d-flex align-items-center justify-content-between mb-1">
                                                                                                        <span className="fw-semibold text-dark small">{lecture.title}</span>
                                                                                                        {durText && <span className="badge bg-white text-muted border small">{durText}</span>}
                                                                                                    </div>
                                                                                                    <audio
                                                                                                        controls
                                                                                                        preload="metadata"
                                                                                                        className="w-100"
                                                                                                        style={{ height: "40px", borderRadius: "8px" }}
                                                                                                    >
                                                                                                        <source src={fileUrl} />
                                                                                                        Browser Anda tidak mendukung pemutar audio.
                                                                                                    </audio>
                                                                                                </div>
                                                                                            </div>
                                                                                        </div>
                                                                                    )}

                                                                                    {/* Inline Word Document Preview / Info */}
                                                                                    {isPreviewOpen && isWordDoc && rawFile && (
                                                                                        <div className="acrd-lecture-preview-box acrd-word-preview-box mt-2 p-3 rounded bg-white border border-primary-subtle shadow-sm">
                                                                                            <div className="d-flex justify-content-between align-items-center mb-2 pb-2 border-bottom">
                                                                                                <div className="d-flex align-items-center gap-2">
                                                                                                    <span className="badge" style={{ backgroundColor: "#eff6ff", color: "#2563eb", border: "1px solid #bfdbfe", fontSize: "0.725rem" }}>
                                                                                                        <i className="fas fa-file-word me-1"></i> Dokumen Naskah / Modul ({ext.toUpperCase()})
                                                                                                    </span>
                                                                                                    <strong className="small text-dark text-truncate" style={{ maxWidth: "340px" }}>
                                                                                                        {lecture.title}
                                                                                                    </strong>
                                                                                                </div>
                                                                                                <button
                                                                                                    type="button"
                                                                                                    className="btn btn-xs btn-secondary d-inline-flex align-items-center"
                                                                                                    style={{ fontSize: "0.725rem", padding: "3px 8px", lineHeight: 1 }}
                                                                                                    onClick={() => toggleLecturePreview(lectureId)}
                                                                                                >
                                                                                                    <i className="fas fa-times me-1"></i>
                                                                                                    <span>Tutup</span>
                                                                                                </button>
                                                                                            </div>
                                                                                            <div className="p-3 text-center rounded bg-light border">
                                                                                                <div
                                                                                                    className="rounded-circle d-inline-flex align-items-center justify-content-center mb-2"
                                                                                                    style={{ width: "50px", height: "50px", backgroundColor: "#dbeafe", color: "#2563eb", fontSize: "1.4rem" }}
                                                                                                >
                                                                                                    <i className="fas fa-file-word"></i>
                                                                                                </div>
                                                                                                <h6 className="fw-bold text-dark mb-1">{lecture.title}</h6>
                                                                                                <p className="text-muted small mb-3">Format berkas: .{ext.toUpperCase()} &bull; Kurasi isi dokumen materi pembelajaran</p>
                                                                                                <div className="d-flex gap-2 justify-content-center flex-wrap">
                                                                                                    <a
                                                                                                        href={`https://docs.google.com/viewer?url=${encodeURIComponent(fileUrl)}&embedded=true`}
                                                                                                        target="_blank"
                                                                                                        rel="noopener noreferrer"
                                                                                                        className="btn btn-sm btn-primary px-3"
                                                                                                    >
                                                                                                        <i className="fas fa-eye me-1"></i> Buka dengan Google Docs Viewer
                                                                                                    </a>
                                                                                                    <a
                                                                                                        href={fileUrl}
                                                                                                        target="_blank"
                                                                                                        rel="noopener noreferrer"
                                                                                                        download
                                                                                                        className="btn btn-sm btn-outline-secondary px-3"
                                                                                                    >
                                                                                                        <i className="fas fa-download me-1"></i> Unduh Berkas Asli
                                                                                                    </a>
                                                                                                </div>
                                                                                            </div>
                                                                                        </div>
                                                                                    )}

                                                                                    {/* Inline Website / Web Link Preview Box */}
                                                                                    {isPreviewOpen && isWebLink && rawFile && (
                                                                                        <div className="acrd-lecture-preview-box acrd-web-preview-box mt-2 p-2 rounded bg-white border border-secondary-subtle shadow-sm">
                                                                                            <div className="bg-light px-2.5 py-1.5 border-bottom d-flex align-items-center justify-content-between flex-wrap gap-2 rounded-top">
                                                                                                <div className="d-flex align-items-center gap-1.5 overflow-hidden me-2">
                                                                                                    <span className="badge bg-secondary-subtle text-dark border py-1 px-1.5" style={{ fontSize: "10px" }}>
                                                                                                        <i className="fas fa-globe me-1 text-primary"></i>Halaman Web
                                                                                                    </span>
                                                                                                    <strong className="small text-dark text-truncate" style={{ maxWidth: "340px", fontSize: "0.8rem" }}>
                                                                                                        {lecture.title || "Materi Halaman Web"}
                                                                                                    </strong>
                                                                                                    <span className="small text-muted font-monospace text-truncate d-none d-md-inline" style={{ maxWidth: "300px", fontSize: "0.75rem" }} title={fileUrl}>
                                                                                                        ({fileUrl})
                                                                                                    </span>
                                                                                                </div>
                                                                                                <div className="d-flex align-items-center gap-1">
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        className="btn btn-xs btn-outline-secondary py-0.5 px-2 d-inline-flex align-items-center gap-1"
                                                                                                        style={{ fontSize: "0.725rem" }}
                                                                                                        onClick={() => setFullscreenWebUrl({ url: fileUrl, title: lecture.title })}
                                                                                                        title="Tampilkan Pratinjau Layar Penuh"
                                                                                                    >
                                                                                                        <i className="fas fa-expand"></i>
                                                                                                        <span>Layar Penuh</span>
                                                                                                    </button>
                                                                                                    <a
                                                                                                        href={fileUrl}
                                                                                                        target="_blank"
                                                                                                        rel="noopener noreferrer"
                                                                                                        className="btn btn-xs btn-outline-primary py-0.5 px-2 d-inline-flex align-items-center gap-1"
                                                                                                        style={{ fontSize: "0.725rem" }}
                                                                                                        title="Buka tautan web di tab baru"
                                                                                                    >
                                                                                                        <i className="fas fa-external-link-alt"></i>
                                                                                                        <span>Tab Baru</span>
                                                                                                    </a>
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        className="btn btn-xs btn-secondary py-0.5 px-2 d-inline-flex align-items-center gap-1"
                                                                                                        style={{ fontSize: "0.725rem" }}
                                                                                                        onClick={() => toggleLecturePreview(lectureId)}
                                                                                                        title="Tutup Pratinjau"
                                                                                                    >
                                                                                                        <i className="fas fa-times"></i>
                                                                                                        <span>Tutup</span>
                                                                                                    </button>
                                                                                                </div>
                                                                                            </div>
                                                                                            <div className="position-relative rounded-bottom overflow-hidden border" style={{ height: "480px", backgroundColor: "#f8fafc" }}>
                                                                                                <iframe
                                                                                                    src={getApiUrl(`course/web-preview/?url=${encodeURIComponent(fileUrl)}`)}
                                                                                                    title={lecture.title || "Pratinjau Halaman Web"}
                                                                                                    className="w-100 h-100 border-0"
                                                                                                    sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-downloads"
                                                                                                    allow="fullscreen"
                                                                                                    loading="lazy"
                                                                                                />
                                                                                            </div>
                                                                                        </div>
                                                                                    )}

                                                                                    {/* Inline Quiz Question List Preview */}
                                                                                    {isPreviewOpen && isQuiz && (
                                                                                        <div className="acrd-lecture-preview-box acrd-quiz-preview-box mt-2 p-3 rounded bg-white border border-warning-subtle shadow-sm">
                                                                                            <div className="d-flex justify-content-between align-items-center mb-2 pb-2 border-bottom">
                                                                                                <div className="d-flex align-items-center gap-2">
                                                                                                    {isPreTest ? (
                                                                                                        <span className="badge" style={{ backgroundColor: "#ede9fe", color: "#6d28d9", border: "1px solid #ddd6fe", fontSize: "0.75rem" }}>
                                                                                                            <i className="fas fa-graduation-cap me-1"></i> Pratinjau Pre-Test
                                                                                                        </span>
                                                                                                    ) : isPostTest ? (
                                                                                                        <span className="badge" style={{ backgroundColor: "#e0f2fe", color: "#0369a1", border: "1px solid #bae6fd", fontSize: "0.75rem" }}>
                                                                                                            <i className="fas fa-user-graduate me-1"></i> Pratinjau Post-Test
                                                                                                        </span>
                                                                                                    ) : isPrePost ? (
                                                                                                        <span className="badge" style={{ backgroundColor: "#ede9fe", color: "#6d28d9", border: "1px solid #ddd6fe", fontSize: "0.75rem" }}>
                                                                                                            <i className="fas fa-graduation-cap me-1"></i> Pratinjau Pre/Post-Test
                                                                                                        </span>
                                                                                                    ) : (
                                                                                                        <span className="badge" style={{ backgroundColor: "#fffbeb", color: "#b45309", border: "1px solid #fde68a", fontSize: "0.75rem" }}>
                                                                                                            <i className="fas fa-clipboard-check me-1"></i> Pratinjau Kuis Modul
                                                                                                        </span>
                                                                                                    )}
                                                                                                    <strong className="small text-dark text-truncate" style={{ maxWidth: "340px" }}>
                                                                                                        {itemTitle}
                                                                                                    </strong>
                                                                                                </div>
                                                                                                <div className="d-flex align-items-center gap-2">
                                                                                                    <span className="badge bg-light text-muted border small">
                                                                                                        {questionCount} Pertanyaan
                                                                                                    </span>
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        className="btn btn-xs btn-secondary d-inline-flex align-items-center"
                                                                                                        style={{ fontSize: "0.725rem", padding: "3px 8px", lineHeight: 1 }}
                                                                                                        onClick={() => toggleLecturePreview(lectureId)}
                                                                                                    >
                                                                                                        <i className="fas fa-times me-1"></i>
                                                                                                        <span>Tutup</span>
                                                                                                    </button>
                                                                                                </div>
                                                                                            </div>

                                                                                            {itemDescription && (
                                                                                                <div className="alert alert-light border small py-2 px-3 mb-2 text-muted">
                                                                                                    <i className="fas fa-info-circle text-warning me-1"></i>
                                                                                                    <strong>Petunjuk:</strong> {itemDescription}
                                                                                                </div>
                                                                                            )}

                                                                                            {/* Informative Alert for Pre/Post-Test with Blueprint Rules */}
                                                                                            {isPrePost && (
                                                                                                <div className="alert border small py-2 px-3 mb-2" style={{ backgroundColor: "#fdf4ff", borderColor: "#f5d0fe", color: "#7e22ce" }}>
                                                                                                    <div className="d-flex align-items-center gap-1 mb-1 fw-bold">
                                                                                                        <i className="fas fa-random text-purple"></i>
                                                                                                        <span>Sistem Blueprint: Soal Acak Diambil Dari Bank Kuis Modul Lain</span>
                                                                                                    </div>
                                                                                                    <p className="mb-1 text-muted" style={{ fontSize: "0.8rem" }}>
                                                                                                        Peserta yang mengerjakan ujian ini akan menerima kombinasi butir soal yang diundi otomatis dari bank kuis modul materi berdasarkan aturan <em>blueprint</em>:
                                                                                                    </p>
                                                                                                    {blueprintRules.length > 0 ? (
                                                                                                        <div className="table-responsive mt-1">
                                                                                                            <table className="table table-sm table-bordered mb-0 bg-white" style={{ fontSize: "0.75rem" }}>
                                                                                                                <thead className="table-light">
                                                                                                                    <tr>
                                                                                                                        <th style={{ width: "35px" }} className="text-center">No</th>
                                                                                                                        <th>Sumber Modul Kuis</th>
                                                                                                                        <th className="text-center" style={{ width: "120px" }}>Nomor Soal Ujian</th>
                                                                                                                        <th className="text-center" style={{ width: "110px" }}>Jumlah Diambil</th>
                                                                                                                    </tr>
                                                                                                                </thead>
                                                                                                                <tbody>
                                                                                                                    {blueprintRules.map((rule, rIdx) => (
                                                                                                                        <tr key={rule.rule_id || rIdx}>
                                                                                                                            <td className="text-center">{rIdx + 1}</td>
                                                                                                                            <td className="fw-medium text-dark">{rule.source_quiz_title || `Kuis ID: ${rule.source_quiz_id}`}</td>
                                                                                                                            <td className="text-center font-monospace">Soal {rule.start_num} - {rule.end_num}</td>
                                                                                                                            <td className="text-center fw-bold text-teal">{rule.question_count || (parseInt(rule.end_num) - parseInt(rule.start_num) + 1)} Soal</td>
                                                                                                                        </tr>
                                                                                                                    ))}
                                                                                                                </tbody>
                                                                                                            </table>
                                                                                                        </div>
                                                                                                    ) : (
                                                                                                        <div className="alert alert-warning py-1 px-2 mb-0 mt-1 small">
                                                                                                            <i className="fas fa-exclamation-triangle me-1"></i> Perhatian: Belum ada aturan blueprint yang ditautkan ke bank kuis modul untuk ujian ini.
                                                                                                        </div>
                                                                                                    )}
                                                                                                </div>
                                                                                            )}

                                                                                            {/* Informative Alert for Quiz with Random Question Bank */}
                                                                                            {!isPrePost && hasRandomBank && (
                                                                                                <div className="alert border small py-2 px-3 mb-2" style={{ backgroundColor: "#f0fdfa", borderColor: "#ccfbf1", color: "#0f766e" }}>
                                                                                                    <div className="d-flex align-items-center gap-1 mb-1 fw-bold">
                                                                                                        <i className="fas fa-dice text-teal"></i>
                                                                                                        <span>Sistem Bank Soal Acak ({questionDisplayCount} Tampil dari {questionCount} Total Bank)</span>
                                                                                                    </div>
                                                                                                    <p className="mb-0 text-muted" style={{ fontSize: "0.8rem" }}>
                                                                                                        Daftar di bawah ini merupakan <strong>seluruh bank soal ({questionCount} butir)</strong> yang disiapkan instruktur. Ketika peserta memulai kuis, sistem LMS akan mengundi dan menyajikan <strong>{questionDisplayCount} butir soal secara acak</strong> kepada masing-masing peserta.
                                                                                                    </p>
                                                                                                </div>
                                                                                            )}

                                                                                            {targetQuiz?.questions && targetQuiz.questions.length > 0 ? (
                                                                                                renderQuizQuestions(targetQuiz, { cardBg: "bg-light" })
                                                                                            ) : isPrePost ? (
                                                                                                <div className="text-center py-3 text-muted small fst-italic bg-light rounded border">
                                                                                                    <i className="fas fa-info-circle me-1 text-primary"></i> Butir soal ujian ini ditarik dinamis dari modul kuis sumber berdasarkan aturan blueprint saat peserta memulai ujian.
                                                                                                </div>
                                                                                            ) : (
                                                                                                <div className="text-center py-3 text-muted small fst-italic">
                                                                                                    <i className="fas fa-exclamation-triangle me-1 text-warning"></i>
                                                                                                    {targetQuiz ? "Belum ada detail soal dalam kuis ini." : "Data kuis tidak ditemukan atau belum dimuat."}
                                                                                                </div>
                                                                                            )}
                                                                                        </div>
                                                                                    )}

                                                                                    {/* Lesson Completion Question */}
                                                                                    {!isQuiz && lecture.completion_question && (
                                                                                        <div className="acrd-checkpoint-box mt-2 p-2 rounded">
                                                                                            <div className="d-flex align-items-center justify-content-between mb-1">
                                                                                                <span className="small fw-bold text-success d-flex align-items-center gap-1">
                                                                                                    <i className="fas fa-check-circle"></i> Pertanyaan Penyelesaian Pelajaran
                                                                                                </span>
                                                                                                <span className="badge bg-success-subtle text-success border border-success" style={{ fontSize: "0.7rem" }}>
                                                                                                    {lecture.completion_question.question_type_display || "Pilihan Ganda"}
                                                                                                </span>
                                                                                            </div>
                                                                                            <p className="mb-1 text-dark small">
                                                                                                <strong>Soal:</strong> {lecture.completion_question.question_text}
                                                                                            </p>
                                                                                            {lecture.completion_question.choices && lecture.completion_question.choices.length > 0 && (
                                                                                                <div className="acrd-checkpoint-choices ps-2">
                                                                                                    {lecture.completion_question.choices.map((ch, chIdx) => (
                                                                                                        <div key={chIdx} className={`small py-0 d-flex align-items-center gap-1 ${ch.is_correct ? "text-success fw-bold" : "text-muted"}`}>
                                                                                                            <i className={`fas ${ch.is_correct ? "fa-check-circle text-success" : "fa-circle text-black-50"}`} style={{ fontSize: "0.65rem" }}></i>
                                                                                                            <span>{ch.choice_text}</span>
                                                                                                            {ch.is_correct && <span className="badge bg-success text-white py-0 px-1 ms-1" style={{ fontSize: "0.65rem" }}>Jawaban Benar</span>}
                                                                                                        </div>
                                                                                                    ))}
                                                                                                </div>
                                                                                            )}
                                                                                            {lecture.completion_question.correct_answer_text && (
                                                                                                <div className="small text-success mt-1 pt-1 border-top">
                                                                                                    <strong>Jawaban:</strong> {lecture.completion_question.correct_answer_text}
                                                                                                </div>
                                                                                            )}
                                                                                        </div>
                                                                                    )}
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        <div className="text-center py-4 text-muted">
                                            <i className="fas fa-folder-open mb-2" style={{ fontSize: "2rem" }}></i>
                                            <p className="small mb-0">Belum ada kurikulum yang ditambahkan pada kursus ini.</p>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* TAB 2: QUIZZES */}
                            {(activeTab === "quizzes" || activeTab === "all") && (
                                <div className="acrd-card mb-3">
                                    <div className="d-flex align-items-center justify-content-between mb-2 pb-2 border-bottom">
                                        <div className="d-flex align-items-center gap-2">
                                            <i className="fas fa-list-check text-teal"></i>
                                            <h3 className="acrd-card-title mb-0">Daftar Kuis & Evaluasi</h3>
                                            <span className="badge bg-teal-subtle text-teal">
                                                {liveStats.quizzesCount} Kuis • {liveStats.totalQuestions} Total Soal
                                            </span>
                                        </div>
                                        <button
                                            type="button"
                                            className="btn btn-xs btn-outline-teal"
                                            onClick={toggleAllQuizzes}
                                            style={{ fontSize: "0.75rem", padding: "3px 8px" }}
                                        >
                                            <i className="fas fa-expand-alt me-1"></i> Buka/Tutup Semua
                                        </button>
                                    </div>

                                    {course.quizzes && course.quizzes.length > 0 ? (
                                        <div className="acrd-quiz-stack">
                                            {course.quizzes.map((quiz, qIdx) => {
                                                const quizId = quiz.quiz_id || quiz.id || `quiz-${qIdx}`;
                                                const isExpanded = !!expandedQuizzes[quizId];
                                                const qCount = quiz.questions?.length || quiz.total_questions || 0;
                                                const isPrePost = quiz.quiz_type === "pre_post_test" || quiz.title?.toLowerCase().includes("pre-test") || quiz.title?.toLowerCase().includes("post-test") || quiz.title?.toLowerCase().includes("pre test") || quiz.title?.toLowerCase().includes("post test");
                                                const isPreTest = isPrePost && quiz.title?.toLowerCase().includes("pre");
                                                const isPostTest = isPrePost && quiz.title?.toLowerCase().includes("post");
                                                const blueprintRules = Array.isArray(quiz.blueprint_rules) ? quiz.blueprint_rules : [];
                                                const questionDisplayCount = parseInt(quiz.question_display_count || 0);
                                                const hasRandomBank = quiz.quiz_type === "quiz" && questionDisplayCount > 0 && qCount > 0;
                                                const totalBlueprintQuestions = blueprintRules.reduce((sum, r) => sum + (parseInt(r.question_count) || (parseInt(r.end_num) - parseInt(r.start_num) + 1) || 0), 0);
                                                const isWeighted = quiz.scoring_mode === "weighted";
                                                const weightedMaxPoints = isWeighted ? getWeightedQuizMaxPoints(quiz) : 100;

                                                return (
                                                    <div key={quizId} className={`acrd-quiz-block ${isWeighted ? "acrd-quiz-block--weighted" : ""} mb-2`}>
                                                        <div
                                                            className={`acrd-quiz-header ${isExpanded ? "expanded" : ""}`}
                                                            onClick={() => toggleQuiz(quizId)}
                                                            role="button"
                                                            tabIndex={0}
                                                        >
                                                            <div className="d-flex align-items-center gap-2 flex-grow-1 overflow-hidden">
                                                                {isPreTest ? (
                                                                    <span className="badge" style={{ backgroundColor: "#ede9fe", color: "#6d28d9", border: "1px solid #ddd6fe", fontSize: "0.7rem" }}>
                                                                        <i className="fas fa-graduation-cap me-1"></i> Pre-Test
                                                                    </span>
                                                                ) : isPostTest ? (
                                                                    <span className="badge" style={{ backgroundColor: "#e0f2fe", color: "#0369a1", border: "1px solid #bae6fd", fontSize: "0.7rem" }}>
                                                                        <i className="fas fa-user-graduate me-1"></i> Post-Test
                                                                    </span>
                                                                ) : isPrePost ? (
                                                                    <span className="badge" style={{ backgroundColor: "#ede9fe", color: "#6d28d9", border: "1px solid #ddd6fe", fontSize: "0.7rem" }}>
                                                                        <i className="fas fa-graduation-cap me-1"></i> Pre/Post-Test
                                                                    </span>
                                                                ) : (
                                                                    <span className="badge bg-teal text-white fw-bold" style={{ fontSize: "0.7rem" }}>
                                                                        Kuis {qIdx + 1}
                                                                    </span>
                                                                )}
                                                                <strong className="acrd-quiz-title text-truncate">
                                                                    {quiz.title || "Kuis Tanpa Judul"}
                                                                </strong>
                                                            </div>
                                                            <div className="d-flex align-items-center gap-2 flex-shrink-0">
                                                                {isWeighted && (
                                                                    <span
                                                                        className="badge small py-1"
                                                                        style={{ backgroundColor: "#fef3c7", color: "#92400e", border: "1px solid #fde68a" }}
                                                                        title="Mode Penilaian Bobot Poin: tiap pilihan jawaban memiliki bobot poin tersendiri"
                                                                    >
                                                                        <i className="fas fa-balance-scale me-1"></i> Bobot Poin{weightedMaxPoints > 0 ? ` (Maks ${formatQuizNumber(weightedMaxPoints)})` : ""}
                                                                    </span>
                                                                )}
                                                                {isPrePost ? (
                                                                    blueprintRules.length > 0 ? (
                                                                        <span className="badge small py-1" style={{ backgroundColor: "#fdf4ff", color: "#a21caf", border: "1px solid #f5d0fe" }} title={`Soal diundi acak dari ${blueprintRules.length} modul kuis sumber`}>
                                                                            <i className="fas fa-random me-1"></i> Blueprint ({blueprintRules.length} Modul Sumber)
                                                                        </span>
                                                                    ) : (
                                                                        <span className="badge bg-warning-subtle text-warning border small py-1" title="Belum ada blueprint modul kuis sumber">
                                                                            <i className="fas fa-exclamation-triangle me-1"></i> Tanpa Blueprint
                                                                        </span>
                                                                    )
                                                                ) : hasRandomBank ? (
                                                                    <span className="badge small py-1" style={{ backgroundColor: "#ccfbf1", color: "#0f766e", border: "1px solid #99f6e4" }} title={`Sistem Bank Soal Acak: menyajikan ${questionDisplayCount} butir acak dari total ${qCount} bank soal`}>
                                                                        <i className="fas fa-dice me-1"></i> Bank Acak: {questionDisplayCount} / {qCount} Soal
                                                                    </span>
                                                                ) : (
                                                                    <span className="badge bg-light text-dark border small">
                                                                        <i className="fas fa-question-circle text-teal me-1"></i> {qCount} Soal
                                                                    </span>
                                                                )}

                                                                {quiz.is_active !== undefined && (
                                                                    <span className={`badge ${quiz.is_active ? "bg-success-subtle text-success border border-success-subtle" : "bg-light text-muted border"} small`}>
                                                                        {quiz.is_active ? "Aktif" : "Nonaktif"}
                                                                    </span>
                                                                )}
                                                                <i className={`fas fa-chevron-down acrd-chevron ${isExpanded ? "rotated" : ""}`}></i>
                                                            </div>
                                                        </div>

                                                        {isExpanded && (
                                                            <div className="acrd-quiz-body">
                                                                {/* Quiz Meta Badges Row */}
                                                                <div className="acrd-quiz-meta-row mb-2">
                                                                    <span className="acrd-quiz-meta-item">
                                                                        <i className={`fas ${isPrePost ? "fa-graduation-cap text-purple" : "fa-clipboard-check text-teal"}`}></i>
                                                                        <span><strong>Tipe:</strong> {isPreTest ? "Pre-Test" : isPostTest ? "Post-Test" : isPrePost ? "Pre/Post-Test" : "Kuis Modul"}</span>
                                                                    </span>
                                                                    <span className="acrd-quiz-meta-item">
                                                                        <i className={`fas ${quiz.presentation_mode === "random" ? "fa-random text-primary" : "fa-sort-numeric-down text-secondary"}`}></i>
                                                                        <span><strong>Penyajian:</strong> {quiz.presentation_mode === "random" ? "Soal Diacak" : "Sesuai Urutan"}</span>
                                                                    </span>
                                                                    <span className="acrd-quiz-meta-item">
                                                                        <i className={`fas ${quiz.scoring_mode === "weighted" ? "fa-balance-scale text-warning-emphasis" : "fa-check-double text-success"}`}></i>
                                                                        <span><strong>Penilaian:</strong> {quiz.scoring_mode === "weighted" ? "Bobot Poin" : "Standar (Jumlah Benar)"}</span>
                                                                    </span>
                                                                    <span className="acrd-quiz-meta-item">
                                                                        <i className="fas fa-award text-warning"></i>
                                                                        <span>
                                                                            <strong>Min Kelulusan:</strong> Skor {quiz.passing_score !== undefined ? formatQuizNumber(quiz.passing_score, "70") : 70}
                                                                            {isWeighted && weightedMaxPoints > 0 ? ` / ${formatQuizNumber(weightedMaxPoints)} Poin` : ""}
                                                                        </span>
                                                                    </span>
                                                                    <span className="acrd-quiz-meta-item">
                                                                        <i className="fas fa-clock text-info"></i>
                                                                        <span><strong>Durasi:</strong> {quiz.duration_minutes ? `${quiz.duration_minutes} Menit` : "Tanpa Batas Waktu"}</span>
                                                                    </span>
                                                                </div>

                                                                {/* Description / Instructions */}
                                                                {quiz.description && (
                                                                    <div className="small text-muted p-2 rounded bg-light mb-2 border">
                                                                        <i className="fas fa-info-circle text-teal me-1"></i>
                                                                        <strong>Petunjuk Kuis:</strong> {quiz.description}
                                                                    </div>
                                                                )}

                                                                {/* Blueprint Box for Pre/Post-Test */}
                                                                {isPrePost && (
                                                                    <div className="p-3 mb-3 rounded-2 border" style={{ backgroundColor: "#fdf4ff", borderColor: "#f5d0fe" }}>
                                                                        <div className="d-flex align-items-center justify-content-between mb-2">
                                                                            <div className="d-flex align-items-center gap-2">
                                                                                <span className="badge" style={{ backgroundColor: "#9333ea", color: "#ffffff" }}>
                                                                                    <i className="fas fa-random me-1"></i> Sistem Blueprint Soal Acak
                                                                                </span>
                                                                                <strong className="small" style={{ color: "#7e22ce" }}>
                                                                                    Distribusi Soal Acak Pre/Post-Test Lintas Modul
                                                                                </strong>
                                                                            </div>
                                                                            {blueprintRules.length > 0 && (
                                                                                <span className="badge bg-white text-dark border small fw-bold">
                                                                                    Total {totalBlueprintQuestions} Soal Diundi
                                                                                </span>
                                                                            )}
                                                                        </div>
                                                                        <p className="small text-muted mb-2">
                                                                            Ujian ini memperoleh pertanyaan secara acak dari bank soal kuis-kuis modul lain. Setiap kali peserta memulai ujian, sistem akan mengacak dan mengambil butir pertanyaan berdasarkan aturan distribusi di bawah:
                                                                        </p>
                                                                        {blueprintRules.length > 0 ? (
                                                                            <div className="table-responsive bg-white rounded border">
                                                                                <table className="table table-sm table-hover mb-0" style={{ fontSize: "0.8rem" }}>
                                                                                    <thead className="table-light">
                                                                                        <tr>
                                                                                            <th style={{ width: "40px" }} className="text-center">#</th>
                                                                                            <th>Sumber Modul Kuis</th>
                                                                                            <th className="text-center" style={{ width: "140px" }}>Nomor Soal Ujian</th>
                                                                                            <th className="text-center" style={{ width: "130px" }}>Jumlah Butir Acak</th>
                                                                                        </tr>
                                                                                    </thead>
                                                                                    <tbody>
                                                                                        {blueprintRules.map((rule, idx) => (
                                                                                            <tr key={rule.rule_id || idx}>
                                                                                                <td className="text-center text-muted">{idx + 1}</td>
                                                                                                <td>
                                                                                                    <div className="fw-semibold text-dark">{rule.source_quiz_title || `Kuis ID #${rule.source_quiz_id}`}</div>
                                                                                                    <span className="text-muted" style={{ fontSize: "0.7rem" }}>ID Kuis Sumber: {rule.source_quiz_id}</span>
                                                                                                </td>
                                                                                                <td className="text-center font-monospace">
                                                                                                    <span className="badge bg-light text-dark border">
                                                                                                        Soal {rule.start_num} - {rule.end_num}
                                                                                                    </span>
                                                                                                </td>
                                                                                                <td className="text-center">
                                                                                                    <span className="badge bg-teal-subtle text-teal border border-teal-subtle fw-bold">
                                                                                                        {rule.question_count || (parseInt(rule.end_num) - parseInt(rule.start_num) + 1)} Butir
                                                                                                    </span>
                                                                                                </td>
                                                                                            </tr>
                                                                                        ))}
                                                                                    </tbody>
                                                                                </table>
                                                                            </div>
                                                                        ) : (
                                                                            <div className="alert alert-warning py-2 px-3 mb-0 small">
                                                                                <i className="fas fa-exclamation-triangle me-1"></i>
                                                                                <strong>Perhatian Admin:</strong> Belum ada aturan blueprint bank modul yang dikonfigurasi pada ujian ini. Peserta tidak akan menerima butir soal saat ujian dimulai sebelum blueprint diatur.
                                                                            </div>
                                                                        )}
                                                                    </div>
                                                                )}

                                                                {/* Random Bank Box for Regular Modular Quiz */}
                                                                {!isPrePost && hasRandomBank && (
                                                                    <div className="p-3 mb-3 rounded-2 border" style={{ backgroundColor: "#f0fdfa", borderColor: "#ccfbf1" }}>
                                                                        <div className="d-flex align-items-center gap-2 mb-1">
                                                                            <i className="fas fa-dice text-teal fs-5"></i>
                                                                            <strong className="small" style={{ color: "#0f766e" }}>
                                                                                Sistem Bank Soal Acak: Menyajikan {questionDisplayCount} Soal Tampil dari {qCount} Total Bank
                                                                            </strong>
                                                                        </div>
                                                                        <p className="small text-muted mb-0">
                                                                            Kuis modul ini memiliki total <strong>{qCount} butir pertanyaan</strong> di bank soal. Saat peserta memulai kuis, sistem LMS akan mengundi <strong>{questionDisplayCount} butir pertanyaan secara acak</strong> untuk dikerjakan. Seluruh bank soal ({qCount} butir) dapat direview oleh Admin di bawah ini.
                                                                        </p>
                                                                    </div>
                                                                )}

                                                                {/* Questions List */}
                                                                {quiz.questions && quiz.questions.length > 0 ? (
                                                                    renderQuizQuestions(quiz, {
                                                                        cardBg: "bg-white",
                                                                        showHeader: true,
                                                                        hasRandomBank,
                                                                        questionDisplayCount
                                                                    })
                                                                ) : isPrePost ? (
                                                                    <div className="text-center py-3 text-muted small fst-italic bg-light rounded border">
                                                                        <i className="fas fa-info-circle me-1 text-primary"></i> Butir soal ujian ini ditarik dinamis dari modul kuis sumber berdasarkan aturan blueprint saat peserta memulai ujian.
                                                                    </div>
                                                                ) : (
                                                                    <div className="text-center py-3 text-muted small fst-italic">
                                                                        <i className="fas fa-exclamation-triangle me-1 text-warning"></i> Belum ada detail soal dalam kuis ini.
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        <div className="text-center py-4 text-muted">
                                            <i className="fas fa-clipboard-check mb-2" style={{ fontSize: "2rem" }}></i>
                                            <p className="small mb-0">Belum ada kuis yang dibuat untuk kursus ini.</p>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* TAB 3: GAMIFICATION */}
                            {(activeTab === "games" || activeTab === "all") && (
                                <div className="acrd-card mb-3">
                                    <div className="d-flex align-items-center justify-content-between mb-2 pb-2 border-bottom">
                                        <div className="d-flex align-items-center gap-2">
                                            <i className="fas fa-gamepad text-teal"></i>
                                            <h3 className="acrd-card-title mb-0">Gamifikasi Pembelajaran</h3>
                                            <span className="badge bg-teal-subtle text-teal">
                                                {liveStats.gamesCount} Game • +{liveStats.totalGameXP} Total XP
                                            </span>
                                        </div>
                                    </div>

                                    {course.games && course.games.length > 0 ? (
                                        <div className="acrd-games-stack">
                                            {course.games.map((game, gIdx) => {
                                                const gameId = game.id || game.game_id || `game-${gIdx}`;
                                                const isExpanded = !!expandedGames[gameId];
                                                const meta = GAME_TYPE_META[game.game_type] || {
                                                    label: game.game_type,
                                                    shortLabel: "Game",
                                                    icon: "fas fa-gamepad",
                                                    color: "#0d9488",
                                                    bgColor: "#ccfbf1",
                                                    borderColor: "#99f6e4"
                                                };
                                                const gameData = game.game_data || {};
                                                let itemCount = 0;
                                                if (game.game_type === "crossword") itemCount = gameData.items?.length || 0;
                                                else if (game.game_type === "word_search") itemCount = gameData.words?.length || 0;
                                                else if (game.game_type === "anagram") itemCount = gameData.items?.length || 0;
                                                else if (game.game_type === "memory_match") itemCount = gameData.pairs?.length || 0;

                                                return (
                                                    <div key={gameId} className="acrd-game-block mb-2">
                                                        <div
                                                            className={`acrd-game-header ${isExpanded ? "expanded" : ""}`}
                                                            onClick={() => toggleGame(gameId)}
                                                            role="button"
                                                            tabIndex={0}
                                                        >
                                                            <div className="d-flex align-items-center gap-2 flex-grow-1 overflow-hidden">
                                                                <span
                                                                    className="badge text-white px-2 py-1 flex-shrink-0"
                                                                    style={{ backgroundColor: meta.color, fontSize: "0.7rem", borderRadius: "4px" }}
                                                                >
                                                                    <i className={`${meta.icon} me-1`}></i>
                                                                    {meta.shortLabel}
                                                                </span>
                                                                <strong className="acrd-game-title text-truncate">
                                                                    {game.title || "Game Tanpa Judul"}
                                                                </strong>
                                                            </div>
                                                            <div className="d-flex align-items-center gap-2 flex-shrink-0">
                                                                <span className="badge bg-light text-dark border small">
                                                                    <i className="fas fa-trophy text-warning me-1"></i> +{game.points_reward || 0} XP
                                                                </span>
                                                                <span className="badge bg-light text-muted border small">
                                                                    {itemCount} {game.game_type === "memory_match" ? "Pasangan" : "Item"}
                                                                </span>
                                                                {game.is_active !== undefined && (
                                                                    <span className={`badge ${game.is_active ? "bg-success-subtle text-success border border-success-subtle" : "bg-light text-muted border"} small`}>
                                                                        {game.is_active ? "Aktif" : "Nonaktif"}
                                                                    </span>
                                                                )}
                                                                <i className={`fas fa-chevron-down acrd-chevron ${isExpanded ? "rotated" : ""}`}></i>
                                                            </div>
                                                        </div>

                                                        {isExpanded && (
                                                            <div className="acrd-game-body p-2 bg-light border-top">
                                                                {/* Game Parameters row */}
                                                                <div className="d-flex align-items-center gap-2 flex-wrap mb-2 p-2 bg-white rounded border">
                                                                    <span className="badge bg-light text-dark border small">
                                                                        <i className="fas fa-redo text-teal me-1"></i> Maks: <strong>{game.max_attempts}x Coba</strong>
                                                                    </span>
                                                                    <span className="badge bg-light text-dark border small">
                                                                        <i className="fas fa-clock text-info me-1"></i> Waktu: <strong>{game.time_limit_seconds > 0 ? `${game.time_limit_seconds} Detik` : "Tanpa Batas"}</strong>
                                                                    </span>
                                                                    <span className="badge bg-light text-dark border small">
                                                                        <i className="fas fa-layer-group text-primary me-1"></i> Jenis: <strong>{meta.label}</strong>
                                                                    </span>
                                                                </div>

                                                                {game.description && (
                                                                    <div className="small text-secondary mb-2 p-2 bg-white rounded border">
                                                                        <strong><i className="fas fa-info-circle text-teal me-1"></i>Petunjuk:</strong> {game.description}
                                                                    </div>
                                                                )}

                                                                {/* Crossword items */}
                                                                {game.game_type === "crossword" && (
                                                                    <div className="row g-2">
                                                                        {(gameData.items || []).map((item, qIdx) => (
                                                                            <div key={qIdx} className="col-md-6">
                                                                                <div className="p-2 bg-white border rounded h-100">
                                                                                    <div className="d-flex justify-content-between align-items-center mb-1">
                                                                                        <span className="badge bg-info-subtle text-info fw-bold" style={{ fontSize: "0.7rem" }}>
                                                                                            Petunjuk {qIdx + 1}
                                                                                        </span>
                                                                                        <span className="badge bg-dark font-monospace" style={{ fontSize: "0.75rem" }}>
                                                                                            {item.answer || "____"}
                                                                                        </span>
                                                                                    </div>
                                                                                    <div className="small text-secondary">{item.clue || "Petunjuk belum diisi"}</div>
                                                                                </div>
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                )}

                                                                {/* Word Search items */}
                                                                {game.game_type === "word_search" && (
                                                                    <div className="bg-white p-2 rounded border">
                                                                        <div className="small text-muted mb-1">
                                                                            Matriks Grid: <strong>{gameData.gridSize || 10}x{gameData.gridSize || 10}</strong> • Daftar Kata:
                                                                        </div>
                                                                        <div className="d-flex flex-wrap gap-1">
                                                                            {(gameData.words || []).map((w, wIdx) => {
                                                                                const wordText = typeof w === "object" ? w.word : w;
                                                                                const hintText = typeof w === "object" ? w.hint : "";
                                                                                return (
                                                                                    <div key={wIdx} className="badge bg-light text-dark border p-1 text-start">
                                                                                        <span className="font-monospace fw-bold text-teal">{wordText}</span>
                                                                                        {hintText && <div className="text-muted fw-normal" style={{ fontSize: "0.7rem" }}>{hintText}</div>}
                                                                                    </div>
                                                                                );
                                                                            })}
                                                                        </div>
                                                                    </div>
                                                                )}

                                                                {/* Anagram items */}
                                                                {game.game_type === "anagram" && (
                                                                    <div className="row g-2">
                                                                        {(gameData.items || []).map((item, aIdx) => (
                                                                            <div key={aIdx} className="col-md-6">
                                                                                <div className="p-2 bg-white border rounded h-100">
                                                                                    <div className="d-flex justify-content-between align-items-center mb-1">
                                                                                        <span className="badge bg-warning-subtle text-dark fw-bold" style={{ fontSize: "0.7rem" }}>
                                                                                            Kata {aIdx + 1}
                                                                                        </span>
                                                                                        <span className="font-monospace fw-bold text-teal" style={{ fontSize: "0.85rem" }}>
                                                                                            {item.word}
                                                                                        </span>
                                                                                    </div>
                                                                                    <div className="small text-secondary">{item.clue || "Petunjuk belum diatur"}</div>
                                                                                </div>
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                )}

                                                                {/* Memory Match pairs */}
                                                                {game.game_type === "memory_match" && (
                                                                    <div className="row g-2">
                                                                        {(gameData.pairs || []).map((pair, pIdx) => (
                                                                            <div key={pIdx} className="col-md-6">
                                                                                <div className="p-2 bg-white border rounded h-100">
                                                                                    <div className="d-flex align-items-center gap-1 mb-1">
                                                                                        <span className="badge" style={{ backgroundColor: "#f3e8ff", color: "#7e22ce", fontSize: "0.7rem" }}>
                                                                                            Pasangan {pIdx + 1}
                                                                                        </span>
                                                                                        <strong className="text-dark small font-monospace">{pair.term}</strong>
                                                                                    </div>
                                                                                    <div className="small text-secondary p-1 bg-light rounded border" style={{ fontSize: "0.8rem" }}>
                                                                                        {pair.definition}
                                                                                    </div>
                                                                                </div>
                                                                            </div>
                                                                        ))}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        )}
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    ) : (
                                        <div className="text-center py-4 text-muted">
                                            <i className="fas fa-dice mb-2" style={{ fontSize: "2rem" }}></i>
                                            <p className="small mb-0">Belum ada modul gamifikasi pada kursus ini.</p>
                                        </div>
                                    )}
                                </div>
                            )}

                            {/* TAB: CERTIFICATE TEMPLATE REVIEW */}
                            {(activeTab === "certificate" || activeTab === "all") && (
                                <div className="acrd-card mb-3" ref={certCardRef}>
                                    {/* Header */}
                                    <div className="d-flex align-items-center justify-content-between mb-3 pb-2 border-bottom flex-wrap gap-2">
                                        <div className="d-flex align-items-center gap-2">
                                            <i className="fas fa-certificate text-warning fs-5"></i>
                                            <div>
                                                <h3 className="acrd-card-title mb-0">Template Sertifikat Kursus</h3>
                                                <div className="d-flex align-items-center gap-2 mt-0.5 flex-wrap">
                                                    {certTemplateData?.use_system_default ? (
                                                        <span className="badge bg-primary-subtle text-primary border border-primary-subtle small">
                                                            <i className="fas fa-shield-alt me-1"></i> Master Default Sistem Setjen DPD RI
                                                        </span>
                                                    ) : (
                                                        <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle small">
                                                            <i className="fas fa-paint-brush me-1"></i> Template Khusus Kursus (Kustom Instruktur)
                                                        </span>
                                                    )}
                                                    <span className="badge bg-light text-dark border small">
                                                        <i className="fas fa-file-alt me-1"></i> {effectiveTemplateConfig?.page_count === 2 ? "Format 2 Halaman (Depan + Transkrip Materi)" : "Format 1 Halaman (Depan Saja)"}
                                                    </span>
                                                    {effectiveTemplateConfig?.show_instructor_signature ? (
                                                        <span className="badge bg-success-subtle text-success border border-success-subtle small">
                                                            <i className="fas fa-signature me-1"></i> TTD Instruktur: Aktif
                                                        </span>
                                                    ) : (
                                                        <span className="badge bg-light text-muted border small">
                                                            <i className="fas fa-user-tie me-1"></i> Pengesahan: Pejabat OKK
                                                        </span>
                                                    )}
                                                </div>
                                            </div>
                                        </div>

                                        <div className="d-flex align-items-center gap-1.5 flex-wrap">
                                            <button
                                                type="button"
                                                className="btn btn-xs btn-outline-danger d-inline-flex align-items-center"
                                                onClick={handleDownloadCertPptx}
                                                disabled={downloadingCertPptx}
                                                style={{ fontSize: "0.75rem", padding: "4px 10px" }}
                                                title="Unduh berkas PPTX master sertifikat untuk verifikasi dokumen asli"
                                            >
                                                <i className={`fas ${downloadingCertPptx ? "fa-spinner fa-spin" : "fa-file-powerpoint"} me-1`}></i>
                                                <span>{downloadingCertPptx ? "Mengunduh..." : "Unduh Master PPTX"}</span>
                                            </button>
                                            <button
                                                type="button"
                                                className="btn btn-xs btn-outline-secondary d-inline-flex align-items-center"
                                                onClick={toggleCertFullscreen}
                                                style={{ fontSize: "0.75rem", padding: "4px 10px" }}
                                                title={certFullscreen ? "Keluar dari Layar Penuh" : "Pratinjau Layar Penuh"}
                                            >
                                                <i className={`fas ${certFullscreen ? "fa-compress" : "fa-expand"} me-1`}></i>
                                                <span>{certFullscreen ? "Normal" : "Fullscreen"}</span>
                                            </button>
                                        </div>
                                    </div>

                                    {/* Preview Toolbar */}
                                    <div className="d-flex align-items-center justify-content-between p-2 mb-2 bg-light rounded border flex-wrap gap-2">
                                        <div className="d-flex align-items-center gap-1">
                                            <span className="small text-muted fw-semibold me-1">
                                                <i className="fas fa-eye me-1 text-teal"></i> Halaman:
                                            </span>
                                            <button
                                                type="button"
                                                className={`btn btn-xs ${certActivePage === 1 ? "btn-teal" : "btn-outline-secondary"}`}
                                                onClick={() => setCertActivePage(1)}
                                                style={{ fontSize: "0.725rem", padding: "2px 8px" }}
                                            >
                                                1. Depan (Sertifikat)
                                            </button>
                                            {effectiveTemplateConfig?.page_count === 2 && (
                                                <button
                                                    type="button"
                                                    className={`btn btn-xs ${certActivePage === 2 ? "btn-teal" : "btn-outline-secondary"}`}
                                                    onClick={() => setCertActivePage(2)}
                                                    style={{ fontSize: "0.725rem", padding: "2px 8px" }}
                                                >
                                                    2. Belakang (Transkrip Materi & JP)
                                                </button>
                                            )}
                                        </div>

                                        <div className="d-flex align-items-center gap-1">
                                            <span className="small text-muted fw-semibold me-1">
                                                <i className="fas fa-search-plus me-1"></i> Skala:
                                            </span>
                                            <button
                                                type="button"
                                                className="btn btn-xs btn-outline-secondary"
                                                onClick={() => setCertPreviewScale(prev => Math.max(0.2, +(prev - 0.05).toFixed(2)))}
                                                style={{ fontSize: "0.725rem", padding: "2px 7px" }}
                                                title="Perkecil"
                                            >
                                                <i className="fas fa-minus"></i>
                                            </button>
                                            <span className="badge bg-white text-dark border font-monospace small px-2">
                                                {Math.round(certPreviewScale * 100)}%
                                            </span>
                                            <button
                                                type="button"
                                                className="btn btn-xs btn-outline-secondary"
                                                onClick={() => setCertPreviewScale(prev => Math.min(1.2, +(prev + 0.05).toFixed(2)))}
                                                style={{ fontSize: "0.725rem", padding: "2px 7px" }}
                                                title="Perbesar"
                                            >
                                                <i className="fas fa-plus"></i>
                                            </button>
                                            <button
                                                type="button"
                                                className="btn btn-xs btn-outline-teal ms-1"
                                                onClick={handleFitCertScale}
                                                style={{ fontSize: "0.725rem", padding: "2px 8px" }}
                                                title="Sesuaikan otomatis dengan lebar layar"
                                            >
                                                <i className="fas fa-expand-arrows-alt me-1"></i> Fit
                                            </button>
                                        </div>
                                    </div>

                                    {/* Interactive Certificate Canvas Stage */}
                                    <div
                                        className="cert-preview-stage"
                                        ref={certStageRef}
                                    >
                                        <div
                                            className="cert-preview-viewport"
                                            style={{
                                                width: `${1414 * certPreviewScale}px`,
                                                height: `${1000 * certPreviewScale}px`,
                                                overflow: "hidden",
                                                position: "relative",
                                                borderRadius: "4px"
                                            }}
                                        >
                                            <div
                                                className="cert-preview-wrapper"
                                                style={{
                                                    transform: `scale(${certPreviewScale})`,
                                                    transformOrigin: "top left",
                                                    width: "1414px",
                                                    height: "1000px"
                                                }}
                                            >
                                                <ModernCertificateDocument
                                                    certificate={dummyCertificate}
                                                    course={course}
                                                    templateConfig={effectiveTemplateConfig}
                                                    activePage={certActivePage}
                                                />
                                            </div>
                                        </div>
                                    </div>

                                    {/* Certificate Audit Breakdown Details */}
                                    <div className="cert-audit-grid mt-3">
                                        {/* Card 1: Konfigurasi Sertifikat & Tipografi */}
                                        <div className="cert-audit-card">
                                            <div className="cert-audit-card-title">
                                                <i className="fas fa-sliders-h text-teal"></i>
                                                <span>Pengaturan Template & Desain</span>
                                            </div>
                                            <div className="small text-muted mb-2">
                                                <div><strong>Nama Template:</strong> {effectiveTemplateConfig?.template_name || "Template Resmi Setjen DPD RI"}</div>
                                                <div><strong>Judul:</strong> <span className="text-dark fw-semibold">{effectiveTemplateConfig?.certificate_title || "SERTIFIKAT KELULUSAN"}</span></div>
                                                <div><strong>Subjudul:</strong> {effectiveTemplateConfig?.certificate_subtitle || "Certificate of Completion"}</div>
                                                <div className="d-flex align-items-center gap-2 mt-1">
                                                    <span><strong>Warna:</strong></span>
                                                    <span className="badge border d-inline-flex align-items-center gap-1" style={{ backgroundColor: "#ffffff" }}>
                                                        <span style={{ width: "12px", height: "12px", borderRadius: "50%", backgroundColor: effectiveTemplateConfig?.primary_color || "#0d5c3a", display: "inline-block" }}></span>
                                                        <span className="font-monospace" style={{ fontSize: "0.65rem" }}>{effectiveTemplateConfig?.primary_color || "#0d5c3a"}</span>
                                                    </span>
                                                    <span className="badge border d-inline-flex align-items-center gap-1" style={{ backgroundColor: "#ffffff" }}>
                                                        <span style={{ width: "12px", height: "12px", borderRadius: "50%", backgroundColor: effectiveTemplateConfig?.accent_color || "#c59b27", display: "inline-block" }}></span>
                                                        <span className="font-monospace" style={{ fontSize: "0.65rem" }}>{effectiveTemplateConfig?.accent_color || "#c59b27"}</span>
                                                    </span>
                                                </div>
                                            </div>
                                            <div className="p-2 rounded bg-light border small text-muted">
                                                <strong>Pernyataan:</strong> <em>"{effectiveTemplateConfig?.statement_text || "Telah berhasil dan berintegritas menyelesaikan seluruh materi pembelajaran mandiri..."}"</em>
                                            </div>
                                        </div>

                                        {/* Card 2: Pengesahan & Pejabat Kedinasan */}
                                        <div className="cert-audit-card">
                                            <div className="cert-audit-card-title">
                                                <i className="fas fa-stamp text-danger"></i>
                                                <span>Pejabat Pengesah Kedinasan</span>
                                            </div>
                                            <div className="small text-muted mb-2">
                                                <div><strong>Instansi:</strong> {effectiveTemplateConfig?.agency_main || "DEWAN PERWAKILAN DAERAH RI"}</div>
                                                <div><strong>Biro:</strong> {effectiveTemplateConfig?.agency_sub || "BIRO ORGANISASI KEANGGOTAAN DAN KEPEGAWAIAN"}</div>
                                                <div><strong>Nama Pejabat:</strong> <span className="text-dark fw-bold">{effectiveTemplateConfig?.signatory_name || "Dr. Fitriani, A.P., M.Si."}</span></div>
                                                <div><strong>NIP:</strong> <span className="font-monospace">{effectiveTemplateConfig?.signatory_nip || "19741017 199311 2 001"}</span></div>
                                                <div><strong>Jabatan:</strong> {effectiveTemplateConfig?.signatory_title || "Kepala Biro OKK Setjen DPD RI"}</div>
                                            </div>
                                            <div className="d-flex align-items-center gap-1 flex-wrap">
                                                <span className="badge bg-success-subtle text-success border border-success-subtle small">
                                                    <i className="fas fa-check-circle me-1"></i> Tanda Tangan Digital Pejabat
                                                </span>
                                                <span className="badge bg-success-subtle text-success border border-success-subtle small">
                                                    <i className="fas fa-check-circle me-1"></i> Stempel Kedinasan Resmi
                                                </span>
                                            </div>
                                        </div>

                                        {/* Card 3: Instruktur & Keamanan */}
                                        <div className="cert-audit-card">
                                            <div className="cert-audit-card-title">
                                                <i className="fas fa-shield-alt text-primary"></i>
                                                <span>Instruktur & Elemen Keabsahan</span>
                                            </div>
                                            <div className="small text-muted mb-2">
                                                <div><strong>Instruktur Pengampu:</strong> <span className="text-dark fw-semibold">{course?.teacher?.full_name || "Instruktur Pengampu Kursus"}</span></div>
                                                <div><strong>TTD Instruktur di Sertifikat:</strong> {effectiveTemplateConfig?.show_instructor_signature ? <span className="badge bg-success text-white py-0 px-1">Aktif</span> : <span className="badge bg-light text-muted border py-0 px-1">Nonaktif</span>}</div>
                                                <div><strong>Total Jam Pelatihan (JP):</strong> <span className="text-teal fw-bold font-monospace">{dummyCertificate?.total_jp || 4} JP</span></div>
                                                <div><strong>Jumlah Halaman:</strong> {effectiveTemplateConfig?.page_count === 2 ? "2 Halaman (Sertifikat + Transkrip Materi)" : "1 Halaman (Depan Saja)"}</div>
                                            </div>
                                            <div className="d-flex align-items-center gap-1 flex-wrap mt-2">
                                                <span className="badge bg-light text-dark border small" title="Watermark Resmi Garuda & DPD RI"><i className="fas fa-check text-success me-1"></i> Watermark</span>
                                                <span className="badge bg-light text-dark border small" title="Segel Emas Kelulusan"><i className="fas fa-check text-success me-1"></i> Gold Seal</span>
                                                <span className="badge bg-light text-dark border small" title="Logo BPSDM Kementerian Hukum & HAM / LAN"><i className="fas fa-check text-success me-1"></i> Logo BPSDM</span>
                                                <span className="badge bg-light text-dark border small" title="QR Code Token Verifikasi Keabsahan"><i className="fas fa-check text-success me-1"></i> QR Verifikasi</span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* TAB 4: OVERVIEW, FEATURES, REQUIREMENTS, OUTCOMES */}
                            {(activeTab === "overview" || activeTab === "all") && (
                                <>
                                    {/* Description Card */}
                                    <div className="acrd-card mb-3">
                                        <div className="d-flex align-items-center gap-2 mb-2 pb-2 border-bottom">
                                            <i className="fas fa-file-alt text-teal"></i>
                                            <h3 className="acrd-card-title mb-0">Deskripsi Kursus</h3>
                                        </div>
                                        <div
                                            className="acrd-description-content"
                                            dangerouslySetInnerHTML={{
                                                __html: course.description || "<p class='text-muted fst-italic'>Tidak ada deskripsi kursus.</p>"
                                            }}
                                        />
                                    </div>

                                    {/* Features, Requirements & Learning Outcomes in a Compact 3-Column or Grid */}
                                    <div className="row g-3 mb-3">
                                        {/* What's Included */}
                                        <div className="col-md-4">
                                            <div className="acrd-card h-100">
                                                <div className="d-flex align-items-center gap-2 mb-2 pb-1 border-bottom">
                                                    <i className="fas fa-check-circle text-teal"></i>
                                                    <strong className="small text-dark">Kursus Ini Termasuk</strong>
                                                    <span className="badge bg-light text-muted ms-auto">{liveStats.featuresCount}</span>
                                                </div>
                                                {course.features && course.features.length > 0 ? (
                                                    <ul className="list-unstyled mb-0 small">
                                                        {course.features.map((f, idx) => (
                                                            <li key={f.id || idx} className="d-flex align-items-start gap-1 mb-1 text-secondary">
                                                                <i className={`${f.icon || "fas fa-check"} text-teal mt-1 flex-shrink-0`} style={{ fontSize: "0.75rem" }}></i>
                                                                <span>{f.text}</span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                ) : (
                                                    <span className="text-muted small fst-italic">Tidak ditentukan</span>
                                                )}
                                            </div>
                                        </div>

                                        {/* Requirements */}
                                        <div className="col-md-4">
                                            <div className="acrd-card h-100">
                                                <div className="d-flex align-items-center gap-2 mb-2 pb-1 border-bottom">
                                                    <i className="fas fa-tasks text-warning"></i>
                                                    <strong className="small text-dark">Persyaratan</strong>
                                                    <span className="badge bg-light text-muted ms-auto">{liveStats.requirementsCount}</span>
                                                </div>
                                                {course.requirements && course.requirements.length > 0 ? (
                                                    <ul className="list-unstyled mb-0 small">
                                                        {course.requirements.map((r, idx) => (
                                                            <li key={r.id || idx} className="d-flex align-items-start gap-1 mb-1 text-secondary">
                                                                <span className="badge bg-warning-subtle text-dark border border-warning-subtle mt-0 flex-shrink-0" style={{ fontSize: "0.65rem", padding: "1px 4px" }}>
                                                                    {idx + 1}
                                                                </span>
                                                                <span>{r.requirement}</span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                ) : (
                                                    <span className="text-muted small fst-italic">Tidak ada prasyarat khusus</span>
                                                )}
                                            </div>
                                        </div>

                                        {/* Learning Outcomes */}
                                        <div className="col-md-4">
                                            <div className="acrd-card h-100">
                                                <div className="d-flex align-items-center gap-2 mb-2 pb-1 border-bottom">
                                                    <i className="fas fa-bullseye text-info"></i>
                                                    <strong className="small text-dark">Hasil Pembelajaran</strong>
                                                    <span className="badge bg-light text-muted ms-auto">{liveStats.outcomesCount}</span>
                                                </div>
                                                {course.learning_outcomes && course.learning_outcomes.length > 0 ? (
                                                    <ul className="list-unstyled mb-0 small">
                                                        {course.learning_outcomes.map((o, idx) => (
                                                            <li key={o.id || idx} className="d-flex align-items-start gap-1 mb-1 text-secondary">
                                                                <i className="fas fa-caret-right text-info mt-1 flex-shrink-0"></i>
                                                                <span>{o.outcome}</span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                ) : (
                                                    <span className="text-muted small fst-italic">Tidak ditentukan</span>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </>
                            )}
                        </div>

                        {/* RIGHT COLUMN: Sticky Review Action Bar, Real Live Metrics, Instructor Info & Specs */}
                        <div className="col-lg-4">
                            <div className="acrd-sticky-sidebar">
                                {/* 1. Quick Decision / Action Card */}
                                <div className="acrd-card acrd-action-card mb-3 shadow-sm border-teal-subtle">
                                    <div className="d-flex align-items-center justify-content-between mb-2 pb-2 border-bottom">
                                        <strong className="small text-dark d-flex align-items-center gap-1">
                                            <i className="fas fa-stamp text-teal"></i>
                                            Tindakan Review Admin
                                        </strong>
                                        <span className={`acrd-status-dot ${statusInfo.className}`} title={statusInfo.description}></span>
                                    </div>

                                    <div className="acrd-status-callout mb-3 p-2 rounded">
                                        <div className="d-flex align-items-center gap-2">
                                            <i className={`${statusInfo.icon} fs-5`}></i>
                                            <div>
                                                <div className="fw-bold small">{statusInfo.label}</div>
                                                <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                                                    {statusInfo.description}
                                                </div>
                                            </div>
                                        </div>
                                    </div>

                                    <div className="d-grid gap-2">
                                        <button
                                            type="button"
                                            className="btn btn-teal-action"
                                            onClick={handleApproveCourse}
                                            disabled={approving || course.platform_status === "Published"}
                                        >
                                            {approving ? (
                                                <>
                                                    <span className="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                                                    Memproses...
                                                </>
                                            ) : (
                                                <>
                                                    <i className="fas fa-check-circle me-1"></i>
                                                    Setujui & Publikasikan Kursus
                                                </>
                                            )}
                                        </button>

                                        <button
                                            type="button"
                                            className="btn btn-outline-danger"
                                            onClick={handleRejectCourse}
                                            disabled={approving}
                                            style={{ fontSize: "0.85rem", padding: "8px 12px" }}
                                        >
                                            <i className="fas fa-times-circle me-1"></i>
                                            Tolak / Minta Revisi
                                        </button>

                                        <div className="d-flex gap-2 mt-1">
                                            <Link
                                                to={`/admin/courses/${course.course_id}/edit/`}
                                                className="btn btn-outline-teal w-50 d-inline-flex align-items-center justify-content-center gap-1 shadow-xs"
                                                style={{ fontSize: "0.78rem", padding: "6px 8px", borderColor: "#0d9488", color: "#0d9488", borderRadius: "6px" }}
                                                title="Edit materi, judul, atau kuis langsung ke basis data"
                                            >
                                                <i className="fas fa-edit"></i>
                                                <span>Edit Langsung</span>
                                            </Link>
                                            <button
                                                type="button"
                                                className="btn btn-light border w-50 d-inline-flex align-items-center justify-content-center gap-1 text-secondary shadow-xs"
                                                style={{ fontSize: "0.78rem", padding: "6px 8px", borderRadius: "6px" }}
                                                onClick={() => window.print()}
                                                title="Cetak lembar kurasi telaah kurikulum kursus"
                                            >
                                                <i className="fas fa-print"></i>
                                                <span>Cetak Telaah</span>
                                            </button>
                                        </div>
                                    </div>

                                    <div className="acrd-action-meta mt-3 pt-2 border-top text-muted small">
                                        <div className="d-flex justify-content-between py-0">
                                            <span>Status Platform:</span>
                                            <strong className="text-dark">{course.platform_status || "N/A"}</strong>
                                        </div>
                                        <div className="d-flex justify-content-between py-0">
                                            <span>Status Instruktur:</span>
                                            <strong className="text-dark">{course.teacher_course_status || "Draft"}</strong>
                                        </div>
                                        {course.approved_by_name && (
                                            <div className="d-flex justify-content-between py-0">
                                                <span>Disetujui Oleh:</span>
                                                <strong className="text-dark">{course.approved_by_name}</strong>
                                            </div>
                                        )}
                                        {course.approval_date && (
                                            <div className="d-flex justify-content-between py-0">
                                                <span>Tanggal Disetujui:</span>
                                                <span className="text-dark">
                                                    {new Date(course.approval_date).toLocaleDateString("id-ID")}
                                                </span>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* 2. Real Live Curriculum Metrics Grid */}
                                <div className="acrd-card mb-3">
                                    <div className="d-flex align-items-center gap-1 mb-2 pb-1 border-bottom">
                                        <i className="fas fa-chart-pie text-teal"></i>
                                        <strong className="small text-dark">Ringkasan Metrik Kursus (Live)</strong>
                                    </div>

                                    <div className="row g-2 acrd-mini-stats">
                                        <div className="col-6">
                                            <div
                                                className="acrd-stat-tile acrd-stat-tile-jp"
                                                title="Bobot Pembelajaran: Sesuai Standar UU ASN No. 20/2023 Pasal 49 (1 JP = 45 menit)"
                                            >
                                                <div className="acrd-stat-val text-amber-emphasis">
                                                    <i className="fas fa-award me-1" style={{ fontSize: "0.85em", color: "#d97706" }}></i>
                                                    {liveStats.calculatedJp} JP
                                                </div>
                                                <div className="acrd-stat-lbl">Bobot Pelatihan ASN</div>
                                            </div>
                                        </div>
                                        <div className="col-6">
                                            <div className="acrd-stat-tile">
                                                <div className="acrd-stat-val text-dark">{liveStats.totalDurationFormatted}</div>
                                                <div className="acrd-stat-lbl">Total Durasi</div>
                                            </div>
                                        </div>
                                        <div className="col-6">
                                            <div className="acrd-stat-tile">
                                                <div className="acrd-stat-val text-teal">{liveStats.sectionsCount}</div>
                                                <div className="acrd-stat-lbl">Total Bagian</div>
                                            </div>
                                        </div>
                                        <div className="col-6">
                                            <div className="acrd-stat-tile">
                                                <div className="acrd-stat-val text-teal">{liveStats.lessonsCount}</div>
                                                <div className="acrd-stat-lbl">Total Pelajaran</div>
                                            </div>
                                        </div>
                                        <div className="col-6">
                                            <div className="acrd-stat-tile">
                                                <div className="acrd-stat-val text-primary">{liveStats.quizzesCount}</div>
                                                <div className="acrd-stat-lbl">Kuis ({liveStats.totalQuestions} Soal)</div>
                                            </div>
                                        </div>
                                        <div className="col-6">
                                            <div className="acrd-stat-tile">
                                                <div className="acrd-stat-val text-warning">{liveStats.gamesCount}</div>
                                                <div className="acrd-stat-lbl">Gamifikasi (+{liveStats.totalGameXP} XP)</div>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* 3. Compliance & Quality Checklist Card */}
                                <div className="acrd-card mb-3">
                                    <div className="d-flex align-items-center justify-content-between mb-2 pb-1 border-bottom">
                                        <div className="d-flex align-items-center gap-1">
                                            <i className="fas fa-clipboard-check text-teal"></i>
                                            <strong className="small text-dark">Kepatuhan Standar Diklat ASN</strong>
                                        </div>
                                        <span className={`badge ${liveStats.compliancePercent === 100 ? "bg-success" : "bg-warning text-dark"}`} style={{ fontSize: "0.7rem" }}>
                                            {liveStats.compliancePercent}% Terpenuhi
                                        </span>
                                    </div>

                                    <div className="acrd-progress-bar-wrap">
                                        <div
                                            className="acrd-progress-bar-fill"
                                            style={{
                                                width: `${liveStats.compliancePercent}%`,
                                                backgroundColor: liveStats.compliancePercent === 100 ? "#0d9488" : "#f59e0b"
                                            }}
                                        ></div>
                                    </div>

                                    <div className="acrd-compliance-list">
                                        <div className={`acrd-compliance-item ${liveStats.compliance.hasCurriculum ? "is-valid" : "is-invalid"}`}>
                                            <span><i className={`fas ${liveStats.compliance.hasCurriculum ? "fa-check-circle text-teal" : "fa-times-circle text-danger"} me-1`}></i> Silabus & Bab Materi</span>
                                            <span className="fw-semibold">{liveStats.sectionsCount} Bab</span>
                                        </div>
                                        <div className={`acrd-compliance-item ${liveStats.compliance.hasQuizzes ? "is-valid" : "is-invalid"}`}>
                                            <span><i className={`fas ${liveStats.compliance.hasQuizzes ? "fa-check-circle text-teal" : "fa-times-circle text-danger"} me-1`}></i> Evaluasi Kelulusan / Kuis</span>
                                            <span className="fw-semibold">{liveStats.quizzesCount} Kuis</span>
                                        </div>
                                        <div className={`acrd-compliance-item ${liveStats.compliance.hasDuration ? "is-valid" : "is-invalid"}`}>
                                            <span><i className={`fas ${liveStats.compliance.hasDuration ? "fa-check-circle text-teal" : "fa-times-circle text-danger"} me-1`}></i> Bobot Jam Pelatihan (UU ASN)</span>
                                            <span className="fw-bold" style={{ color: "#b45309" }}>{liveStats.calculatedJp} JP</span>
                                        </div>
                                        <div className={`acrd-compliance-item ${liveStats.compliance.hasTargetAudience ? "is-valid" : "is-invalid"}`}>
                                            <span><i className={`fas ${liveStats.compliance.hasTargetAudience ? "fa-check-circle text-teal" : "fa-times-circle text-danger"} me-1`}></i> Target Sasaran ASN</span>
                                            <span className="fw-semibold text-truncate" style={{ maxWidth: "110px" }}>{course.target_audience || "Pegawai"}</span>
                                        </div>
                                        <div className={`acrd-compliance-item ${liveStats.compliance.hasInstructor ? "is-valid" : "is-invalid"}`}>
                                            <span><i className={`fas ${liveStats.compliance.hasInstructor ? "fa-check-circle text-teal" : "fa-times-circle text-danger"} me-1`}></i> Instruktur Pengampu</span>
                                            <span className="fw-semibold text-truncate" style={{ maxWidth: "110px" }}>{course.teacher?.full_name ? "Terdaftar" : "Belum"}</span>
                                        </div>
                                        <div className={`acrd-compliance-item ${liveStats.compliance.hasLearningOutcomes ? "is-valid" : "is-invalid"}`}>
                                            <span><i className={`fas ${liveStats.compliance.hasLearningOutcomes ? "fa-check-circle text-teal" : "fa-times-circle text-danger"} me-1`}></i> Capaian Pembelajaran</span>
                                            <span className="fw-semibold">{liveStats.outcomesCount} Poin</span>
                                        </div>
                                    </div>
                                    <div className="mt-2 pt-2 border-top text-muted" style={{ fontSize: "0.68rem" }}>
                                        <i className="fas fa-scale-balanced text-teal me-1"></i> Standar UU ASN No. 20/2023: 1 JP = 45 menit (target min. 20 JP/tahun).
                                    </div>
                                </div>

                                {/* 3. Instructor Profile Box */}
                                <div className="acrd-card mb-3">
                                    <div className="d-flex align-items-center gap-1 mb-2 pb-1 border-bottom">
                                        <i className="fas fa-id-badge text-teal"></i>
                                        <strong className="small text-dark">Profil Instruktur</strong>
                                    </div>

                                    <div className="d-flex align-items-center gap-2 mb-2">
                                        <UserAvatar
                                            src={teacherImage}
                                            name={teacherName}
                                            userId={course?.teacher?.user_id || course?.teacher?.id}
                                            role="Instruktur"
                                            userType={course?.teacher?.user_type}
                                            organization={course?.teacher?.unor_nama || course?.teacher?.organization_unit_name}
                                            position={course?.teacher?.jabatan_name || course?.teacher?.position_name || course?.teacher?.jenis_jabatan}
                                            instansi={course?.teacher?.instansi_asal}
                                            pekerjaan={course?.teacher?.pekerjaan}
                                            profileUrl={course?.teacher?.id ? `/instructor-profile/${course.teacher.id}/` : null}
                                            size={44}
                                        />
                                        <div className="overflow-hidden">
                                            <strong className="text-dark d-block text-truncate small">{teacherName}</strong>
                                            <span className="text-muted d-block" style={{ fontSize: "0.75rem" }}>
                                                {course.teacher?.user_type || "Instruktur LMS DPD RI"}
                                            </span>
                                            {course.teacher?.email && (
                                                <span className="text-secondary d-block text-truncate" style={{ fontSize: "0.75rem" }}>
                                                    {course.teacher.email}
                                                </span>
                                            )}
                                        </div>
                                    </div>

                                    {course.teacher?.bio && (
                                        <div className="small text-muted p-2 rounded bg-light border fst-italic" style={{ fontSize: "0.75rem" }}>
                                            "{course.teacher.bio}"
                                        </div>
                                    )}

                                    {course.teacher?.last_login && (
                                        <div className="text-muted small mt-2 pt-1 border-top" style={{ fontSize: "0.7rem" }}>
                                            <i className="fas fa-history me-1"></i>
                                            Login terakhir: {new Date(course.teacher.last_login).toLocaleDateString("id-ID", {
                                                day: "numeric",
                                                month: "short",
                                                year: "numeric",
                                                hour: "2-digit",
                                                minute: "2-digit"
                                            })}
                                        </div>
                                    )}
                                </div>

                                {/* 4. Course Metadata & Technical Specs */}
                                <div className="acrd-card mb-3">
                                    <div className="d-flex align-items-center gap-1 mb-2 pb-1 border-bottom">
                                        <i className="fas fa-cogs text-teal"></i>
                                        <strong className="small text-dark">Spesifikasi Kursus</strong>
                                    </div>

                                    <div className="acrd-specs-list small">
                                        <div className="d-flex justify-content-between py-1 border-bottom">
                                            <span className="text-muted">ID Kursus:</span>
                                            <span className="font-monospace fw-bold text-dark">{course.course_id}</span>
                                        </div>
                                        <div className="d-flex justify-content-between py-1 border-bottom">
                                            <span className="text-muted">Slug URL:</span>
                                            <span className="font-monospace text-truncate ms-2 text-dark" style={{ maxWidth: "160px" }}>
                                                {course.slug}
                                            </span>
                                        </div>
                                        <div className="d-flex justify-content-between py-1 border-bottom">
                                            <span className="text-muted">Kategori:</span>
                                            <span className="fw-semibold text-teal">{course.category?.title || "Umum"}</span>
                                        </div>
                                        <div className="d-flex justify-content-between py-1 border-bottom">
                                            <span className="text-muted">Tingkat Kesulitan:</span>
                                            <span>{getLevelText(course.level)}</span>
                                        </div>
                                        <div className="d-flex justify-content-between py-1 border-bottom">
                                            <span className="text-muted">Tipe Modul:</span>
                                            <span className="fw-semibold">{getCourseTypeText(course.course_type)}</span>
                                        </div>
                                        <div className="d-flex justify-content-between py-1 border-bottom">
                                            <span className="text-muted">Target Peserta:</span>
                                            <span className="fw-semibold">{getTargetAudienceText(course.target_audience)}</span>
                                        </div>
                                        <div className="d-flex justify-content-between py-1">
                                            <span className="text-muted">Tanggal Dibuat:</span>
                                            <span>{course.date ? new Date(course.date).toLocaleDateString("id-ID") : "-"}</span>
                                        </div>
                                    </div>

                                    {/* Tags */}
                                    {course.tags && Array.isArray(course.tags) && course.tags.length > 0 && (
                                        <div className="mt-2 pt-2 border-top">
                                            <span className="text-muted small d-block mb-1">Tagar Kursus:</span>
                                            <div className="d-flex flex-wrap gap-1">
                                                {course.tags.map((t) => (
                                                    <span key={t.id || t} className="badge bg-light text-secondary border" style={{ fontSize: "0.7rem" }}>
                                                        #{typeof t === "object" ? t.title : t}
                                                    </span>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>

                {/* Fullscreen Portal for Web Preview */}
                {fullscreenWebUrl && createPortal(
                    <div
                        className="modal fade show"
                        style={{
                            display: "block",
                            backgroundColor: "rgba(15, 23, 42, 0.8)",
                            backdropFilter: "blur(4px)",
                            zIndex: 99999,
                            position: "fixed",
                            top: 0,
                            left: 0,
                            width: "100vw",
                            height: "100vh",
                            overscrollBehavior: "contain",
                            overflow: "hidden"
                        }}
                        tabIndex="-1"
                        role="dialog"
                    >
                        <div className="d-flex flex-column w-100 h-100 bg-white">
                            <div className="bg-light px-3 py-2 border-bottom d-flex align-items-center justify-content-between flex-shrink-0">
                                <div className="d-flex align-items-center gap-2 overflow-hidden me-2">
                                    <span className="badge bg-primary text-white py-1 px-2" style={{ fontSize: "11px" }}>
                                        <i className="fas fa-globe me-1"></i>Halaman Web Pembelajaran
                                    </span>
                                    <span className="fw-semibold text-truncate text-dark" style={{ maxWidth: "450px", fontSize: "0.9rem" }}>
                                        {fullscreenWebUrl.title || "Pratinjau Halaman Web"}
                                    </span>
                                    <span className="small text-muted font-monospace text-truncate d-none d-md-inline" style={{ maxWidth: "350px", fontSize: "0.8rem" }}>
                                        ({fullscreenWebUrl.url})
                                    </span>
                                </div>
                                <div className="d-flex align-items-center gap-2">
                                    <a
                                        href={fullscreenWebUrl.url}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="btn btn-sm btn-outline-primary py-1 px-2 d-inline-flex align-items-center gap-1"
                                        style={{ fontSize: "0.8rem" }}
                                    >
                                        <i className="fas fa-external-link-alt"></i>
                                        <span>Buka di Tab Baru</span>
                                    </a>
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-danger py-1 px-2 d-inline-flex align-items-center gap-1"
                                        style={{ fontSize: "0.8rem" }}
                                        onClick={() => setFullscreenWebUrl(null)}
                                    >
                                        <i className="fas fa-compress"></i>
                                        <span>Tutup Layar Penuh</span>
                                    </button>
                                </div>
                            </div>
                            <div className="flex-grow-1 w-100 position-relative bg-light">
                                <iframe
                                    src={getApiUrl(`course/web-preview/?url=${encodeURIComponent(fullscreenWebUrl.url)}`)}
                                    title={fullscreenWebUrl.title || "Pratinjau Halaman Web"}
                                    className="w-100 h-100 border-0"
                                    sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-downloads"
                                    allow="fullscreen"
                                />
                            </div>
                        </div>
                    </div>,
                    document.body
                )}
            </main>
            <Footer />
        </div>
    );
}

export default React.memo(AdminCourseReviewDetail);
