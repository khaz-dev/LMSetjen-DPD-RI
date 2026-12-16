import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";

import { useParams, Link } from "react-router-dom";

import Modal from "react-bootstrap/Modal";

import dayjs, { moment } from "../../utils/dayjs";

import Swal from "sweetalert2";



import BaseHeader from "../partials/BaseHeader";

import Footer from "../partials/Footer";

import Sidebar from "./Partials/Sidebar";

import Header from "./Partials/Header";

import { useSidebarCollapse } from "./Partials/useSidebarCollapse";

import LecturesTab from "../../components/CourseDetail/LecturesTab";

import VideoPlayer from "../../components/CourseDetail/VideoPlayer"; // ✨ PHASE 4.86: Inline video player (not modal)

import ScormPlayer from "../../components/CourseDetail/ScormPlayer"; // E-Learning SCORM 1.2 & H5P Player
import OpenAssignmentPlayer from "./components/OpenAssignmentPlayer";
import LessonNavigationButtons from "../../components/CourseDetail/LessonNavigationButtons";
import { isVideoFile } from "../../utils/videoContentUtils";
import { exitAllFullscreen } from "../../utils/fullscreenUtils";
import CertificateTab from "../../components/CourseDetail/CertificateTab";
import ModernCertificateDocument from "../../components/CourseDetail/ModernCertificateDocument";
import html2canvas from "html2canvas";

import useAxios from "../../utils/useAxios";

import UserData from "../plugin/UserData";

import Toast from "../plugin/Toast";

import { getMediaUrl, DEFAULT_IMAGE_URL } from "../../utils/constants";

import { parseDurationToSeconds } from "../../utils/durationUtils"; // ✨ PHASE 4.9+: Add JP calculation for progress card
import { calculateCourseJP } from "../../utils/courseUtils";

import "./CourseDetail.css";

import apiInstance from "../../utils/axios";
import { promptCertificateDownload } from "../../utils/certificateDownloadHelper";

import {

    formatTimestamp,

    parseTimeToSeconds,

    QAFormattingToolbar,

    QAMarkdownRenderer,

    QAVideoTimestampBadge,

} from "../../components/CourseDetail/QAMarkdownTools";

import DiscussionTab from "../../components/CourseDetail/DiscussionTab";
import GamificationTab from "../../components/CourseDetail/GamificationTab";
import LeaderboardTab from "../../components/CourseDetail/LeaderboardTab";
import GamePlayer from "../../components/CourseDetail/GamePlayer";

import CreateQuestionModal from "../../components/CourseDetail/CreateQuestionModal";

import QAReportModal from "../../components/CourseDetail/QAReportModal";

import FloatingNoteCardsContainer from "../../components/CourseDetail/FloatingNoteCards";

import NotesTab from "../../components/CourseDetail/NotesTab";

import NoteModal from "../../components/CourseDetail/NoteModal";

/**
 * ✨ Helper to render formatted quiz description and instructions
 * Supports bullet lists, numbered lists, bold text, italics, and callout quotes.
 */
function renderFormattedQuizDescription(text) {
    if (!text || typeof text !== "string") return null;

    const lines = text.split("\n");
    const elements = [];
    let listBuffer = [];
    let listType = null;

    const flushList = () => {
        if (listBuffer.length === 0) return;
        if (listType === "number") {
            elements.push(
                <ol key={`ol-${elements.length}`} className="quiz-desc-list numbered-list ps-3 mb-2" style={{ fontSize: "0.88rem", lineHeight: "1.7" }}>
                    {listBuffer.map((item, idx) => (
                        <li key={idx} dangerouslySetInnerHTML={{ __html: item }} />
                    ))}
                </ol>
            );
        } else {
            elements.push(
                <ul key={`ul-${elements.length}`} className="quiz-desc-list bullet-list ps-3 mb-2" style={{ fontSize: "0.88rem", lineHeight: "1.7" }}>
                    {listBuffer.map((item, idx) => (
                        <li key={idx} dangerouslySetInnerHTML={{ __html: item }} />
                    ))}
                </ul>
            );
        }
        listBuffer = [];
        listType = null;
    };

    const formatInline = (str) => {
        let escaped = str
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
        escaped = escaped.replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>");
        escaped = escaped.replace(/\*(.*?)\*/g, "<em>$1</em>");
        escaped = escaped.replace(/`([^`]+)`/g, "<code class='quiz-desc-code'>$1</code>");
        return escaped;
    };

    lines.forEach((line, lineIdx) => {
        const trimmed = line.trim();

        if (!trimmed) {
            flushList();
            elements.push(<div key={`br-${lineIdx}`} className="quiz-desc-spacer" style={{ height: "0.45rem" }} />);
            return;
        }

        if (trimmed.startsWith(">")) {
            flushList();
            const quoteContent = formatInline(trimmed.replace(/^>\s*/, ""));
            elements.push(
                <div key={`quote-${lineIdx}`} className="quiz-desc-callout p-2 px-3 rounded mb-2 border-start border-3 border-teal bg-teal-subtle text-dark" style={{ fontSize: "0.85rem" }}>
                    <i className="fas fa-info-circle text-teal me-2"></i>
                    <span dangerouslySetInnerHTML={{ __html: quoteContent }} />
                </div>
            );
            return;
        }

        const numMatch = trimmed.match(/^(\d+)[\.\)]\s+(.*)/);
        if (numMatch) {
            if (listType && listType !== "number") flushList();
            listType = "number";
            listBuffer.push(formatInline(numMatch[2]));
            return;
        }

        const bulletMatch = trimmed.match(/^[•\-\*]\s+(.*)/);
        if (bulletMatch) {
            if (listType && listType !== "bullet") flushList();
            listType = "bullet";
            listBuffer.push(formatInline(bulletMatch[1]));
            return;
        }

        flushList();
        elements.push(
            <p key={`p-${lineIdx}`} className="mb-1" style={{ fontSize: "0.88rem", lineHeight: "1.65" }} dangerouslySetInnerHTML={{ __html: formatInline(trimmed) }} />
        );
    });

    flushList();
    return elements;
}

/**
 * Helper to format scores with up to 2 decimal places, removing unnecessary trailing zeroes
 * e.g. 70.00 -> "70", 70.10 -> "70.1", 70.01 -> "70.01"
 */
const formatScoreValue = (val) => {
    if (val === undefined || val === null || val === "") return "70";
    const num = Number(val);
    if (isNaN(num)) return String(val);
    return num.toFixed(2).replace(/\.00$/, '').replace(/(\.[0-9])0$/, '$1');
};

/**
 * Menghitung skor maksimal kuis:
 * - Jika weighted mode: total dari bobot pilihan jawaban tertinggi di setiap soal
 * - Jika ada max_possible_points dari backend: gunakan nilai tersebut
 * - Default: 100
 */
export const getQuizMaxScore = (quiz) => {
    if (!quiz) return 100;

    // ✨ Kuis standar (non-weighted) selalu memiliki nilai maksimal 100
    if (quiz.scoring_mode && quiz.scoring_mode !== 'weighted') {
        return 100;
    }

    // Hitung jumlah soal riil yang disajikan ke peserta (jika ada bank soal)
    let displayCount = 0;
    if (quiz.display_question_count !== undefined && quiz.display_question_count !== null && Number(quiz.display_question_count) > 0) {
        displayCount = Number(quiz.display_question_count);
    } else if (quiz.question_display_count !== undefined && quiz.question_display_count !== null && Number(quiz.question_display_count) > 0) {
        displayCount = Number(quiz.question_display_count);
    } else if (Array.isArray(quiz.blueprint_rules) && quiz.blueprint_rules.length > 0) {
        displayCount = quiz.blueprint_rules.reduce((acc, r) => {
            if (!r || typeof r !== 'object') return acc;
            const count = Number(r.question_count) || (Number(r.end_num) - Number(r.start_num) + 1) || 0;
            return acc + (count > 0 ? count : 0);
        }, 0);
    }

    // 1. Jika ada max_possible_points dari backend atau attempt, gunakan nilai tersebut secara langsung
    if (quiz.max_possible_points !== undefined && quiz.max_possible_points !== null && Number(quiz.max_possible_points) > 0) {
        return Number(quiz.max_possible_points);
    }

    // 2. Hitung dari array questions jika ada
    const questions = quiz.questions || [];
    if (questions.length > 0) {
        const weights = [];
        let hasCustomWeights = false;
        questions.forEach(q => {
            const choices = q.choices || [];
            if (choices.length > 0) {
                const cWeights = choices.map(c => Number(c.point_weight || 0));
                const maxWeight = Math.max(...cWeights);
                if (maxWeight > 0) hasCustomWeights = true;
                weights.push(maxWeight > 0 ? maxWeight : 1);
            } else {
                weights.push(1);
            }
        });
        if (quiz.scoring_mode === 'weighted' || hasCustomWeights) {
            const effectiveCount = (displayCount > 0 && displayCount < questions.length) ? displayCount : questions.length;
            const avgWeight = weights.reduce((a, b) => a + b, 0) / questions.length;
            return Math.round(avgWeight * effectiveCount);
        }
    }
    return 100;
};

/**
 * Format tampilan skor sebagai (skor)/(maksimal skor), misal "3/30", "27/30", atau "30/30"
 */
export const formatQuizScoreWithMax = (score, maxScore, pointsEarned = null, scoringMode = 'standard') => {
    if (scoringMode !== 'weighted') {
        const numScore = Number(score) || 0;
        return `${formatScoreValue(numScore)}/100`;
    }
    const effectiveMax = Number(maxScore) || 100;
    let earned;
    if (pointsEarned !== null && pointsEarned !== undefined && !isNaN(Number(pointsEarned))) {
        earned = Number(pointsEarned);
    } else if (score !== null && score !== undefined && !isNaN(Number(score))) {
        const numScore = Number(score);
        if (effectiveMax !== 100 && numScore > effectiveMax) {
            earned = (numScore / 100) * effectiveMax;
        } else {
            earned = numScore;
        }
    } else {
        earned = 0;
    }
    const formattedEarned = formatScoreValue(earned);
    const formattedMax = formatScoreValue(effectiveMax);
    return `${formattedEarned}/${formattedMax}`;
};

/**
 * Helper to determine evaluation predicate based on score:
 * - 90.01 - 100.00 : Sangat Memuaskan
 * - 80.01 - 90.00  : Memuaskan
 * - 70.01 - 80.00  : Cukup Memuaskan (atau >= 70.00)
 * - Di bawah 70.00 : Perlu Peningkatan
 */
const getScorePredicate = (score, maxScore = 100) => {
    if (score === null || score === undefined || score === "") return null;
    let num = Number(score);
    if (isNaN(num)) return null;
    const effectiveMax = Number(maxScore) || 100;
    if (effectiveMax > 0 && effectiveMax !== 100 && num <= effectiveMax) {
        num = (num / effectiveMax) * 100;
    }
    if (num > 90.00) {
        return {
            label: "Sangat Memuaskan",
            badgeClass: "predicate-gold",
            pillClass: "bg-warning-subtle text-warning-emphasis border border-warning",
            icon: "fa-crown",
            desc: "Hasil luar biasa! Anda menunjukkan penguasaan materi pelatihan pada level tertinggi (Sangat Memuaskan)."
        };
    }
    if (num > 80.00) {
        return {
            label: "Memuaskan",
            badgeClass: "predicate-teal",
            pillClass: "bg-success-subtle text-success border border-success-subtle",
            icon: "fa-medal",
            desc: "Hasil memuaskan! Anda telah menguasai kompetensi pembelajaran dengan sangat baik."
        };
    }
    if (num >= 70.00) {
        return {
            label: "Cukup Memuaskan",
            badgeClass: "predicate-blue",
            pillClass: "bg-info-subtle text-info-emphasis border border-info-subtle",
            icon: "fa-circle-check",
            desc: "Selamat! Anda telah memenuhi standar batas kompetensi kelulusan minimal dengan baik."
        };
    }
    return {
        label: "Perlu Peningkatan",
        badgeClass: "predicate-danger",
        pillClass: "bg-danger-subtle text-danger border border-danger-subtle",
        icon: "fa-triangle-exclamation",
        desc: "Nilai belum mencapai batas kelulusan minimal. Pelajari kembali materi modul dan tingkatkan pemahaman."
    };
};

function CourseDetail() {
    const param = useParams();

    // Course data and progress

    const [course, setCourse] = useState(null);  // ✨ PHASE 4.144+: Initialize as null instead of [] to avoid accessing .course on array

    const [isUpdatingCourse, setIsUpdatingCourse] = useState(false);

    const [isProgressCardLoading, setIsProgressCardLoading] = useState(true); // Track progress card loading state

    const [completionPercentage, setCompletionPercentage] = useState(0);

    const isSidebarCollapsed = useSidebarCollapse();

    const [completionStats, setCompletionStats] = useState({

        totalLessons: 0,

        completedLessons: 0,

        totalQuizzes: 0,

        passedQuizzes: 0

    });



    // Video player state (shared with LecturesTab)

    // ✨ PHASE 4.86: Show/hide replaced with inline display based on variantItem

    const [variantItem, setVariantItem] = useState(null);
    const [locallyCompletedIds, setLocallyCompletedIds] = useState([]);

    // ✨ Deskripsi Ringkas Materi Pelajaran & Petunjuk Kuis: state tersimpan di localStorage (Expanded by default)
    const [isLessonDescriptionExpanded, setIsLessonDescriptionExpanded] = useState(() => {
        try {
            return localStorage.getItem("lms_lesson_brief_expanded") !== "false";
        } catch {
            return true;
        }
    });
    const lessonDescriptionRef = useRef(null);

    const [isQuizDescriptionExpanded, setIsQuizDescriptionExpanded] = useState(() => {
        try {
            return localStorage.getItem("lms_lesson_brief_expanded") !== "false";
        } catch {
            return true;
        }
    });

    const toggleBriefDescription = useCallback(() => {
        setIsLessonDescriptionExpanded((prev) => {
            const next = !prev;
            setIsQuizDescriptionExpanded(next);
            try {
                localStorage.setItem("lms_lesson_brief_expanded", String(next));
            } catch {
                // ignore storage errors
            }
            return next;
        });
    }, []);

    // ✨ Tampilan Tag Kursus: 1 baris default, toggle show/hide seluruh tag
    const [showAllCourseTags, setShowAllCourseTags] = useState(false);

    const [autoplayVideo, setAutoplayVideo] = useState(false);  // ✨ PHASE 4.103: Track if video should autoplay

    const [isVideoPlaying, setIsVideoPlaying] = useState(false);  // ✨ PHASE 4.105: Track if video is currently playing

    const [seekPosition, setSeekPosition] = useState(null);  // ✨ PHASE 4.117: Position to seek to when video loads

    const [isResuming, setIsResuming] = useState(false);  // ✨ PHASE 4.117: Flag to prevent progress saves during resume

    const videoPlayerRef = useRef(null);  // ✨ PHASE 4.105: Ref to VideoPlayer component

    const videoPlayerContainerRef = useRef(null);  // ✨ PHASE X.X: Ref to video player container for auto-scroll
    const playerScrollTimerRef = useRef(null);

    // Scroll ke elemen player hanya jika berada di luar viewport (mencegah layar bergeser naik-turun saat navigasi)
    const scrollElementIntoViewIfNeeded = useCallback((element, topOffset = 120) => {
        if (!element) return;
        if (document.fullscreenElement || document.webkitFullscreenElement) return;

        const rect = element.getBoundingClientRect();
        const viewportHeight = window.innerHeight || document.documentElement.clientHeight;
        const isVisibleInViewport = rect.bottom > topOffset + 80 && rect.top < viewportHeight - 80;
        if (isVisibleInViewport) return;

        const targetTop = Math.max(0, rect.top + window.scrollY - topOffset);
        window.scrollTo({
            top: targetTop,
            behavior: 'smooth'
        });
    }, []);

    const scheduleScrollToPlayer = useCallback((getTarget, delay = 80, topOffset = 120) => {
        if (playerScrollTimerRef.current) {
            clearTimeout(playerScrollTimerRef.current);
        }
        playerScrollTimerRef.current = setTimeout(() => {
            playerScrollTimerRef.current = null;
            const target = typeof getTarget === 'function' ? getTarget() : getTarget;
            scrollElementIntoViewIfNeeded(target, topOffset);
        }, delay);
    }, [scrollElementIntoViewIfNeeded]);

    const lecturesTabProgressRef = useRef(null);  // ✨ PHASE 4.115: Ref to external progress update callback

    const lecturesTabCompletionRef = useRef(null);  // ✨ PHASE 4.133: Ref to lesson completion callback

    const currentVideoPlaybackTimeRef = useRef(0);  // ✨ Pilar 3: Track continuous video playback seconds

    const replyTextareaRef = useRef(null);  // ✨ Pilar 4: Ref to discussion reply textarea

    const [attachedTimestamp, setAttachedTimestamp] = useState(null);  // ✨ Pilar 3: Attached video timestamp for new question

    const [questionPreviewMode, setQuestionPreviewMode] = useState(false);  // ✨ Pilar 4: Preview mode for question modal

    const [replyPreviewMode, setReplyPreviewMode] = useState(false);  // ✨ Pilar 4: Preview mode for reply form



    // ✨ PHASE 4.146: Certificate state to hide video player when certificate exists
    const [existingCertificate, setExistingCertificate] = useState(null);
    const [certificateCheckLoading, setCertificateCheckLoading] = useState(false);
    const [certImageVersion, setCertImageVersion] = useState(Date.now());
    const [certRegenerateTrigger, setCertRegenerateTrigger] = useState(0);
    const [isCertFullscreen, setIsCertFullscreen] = useState(false);
    const [certTemplateConfig, setCertTemplateConfig] = useState(null);
    const [certActivePage, setCertActivePage] = useState(1);
    const [certPreviewScale, setCertPreviewScale] = useState(0.42);
    const [certLightboxScale, setCertLightboxScale] = useState(0.65);
    const certDisplayStageRef = useRef(null);
    const certLightboxStageRef = useRef(null);
    const certPage1StagingRef = useRef(null);
    const certPage2StagingRef = useRef(null);



    // ✨ PHASE 4.224: Track active tab for certificate display

    const [activeTab, setActiveTab] = useState('notes');



    // ✨ PHASE 4.225+: Quiz state - declared early for useEffect dependency

    const [quizzes, setQuizzes] = useState([]);

    const [selectedQuiz, setSelectedQuiz] = useState(null);

    // ✨ Auto-Next Progression State & Refs
    const [autoNextPrompt, setAutoNextPrompt] = useState(null);
    const autoNextTimerRef = useRef(null);
    const lastTriggeredAutoNextRef = useRef(null);
    const shouldRestoreFullscreenRef = useRef(false);
    const [autoOpenEvaluationModal, setAutoOpenEvaluationModal] = useState(false);
    const [evaluationSubmittedLocal, setEvaluationSubmittedLocal] = useState(false);

    // ✨ Intelligent Auto-Focus & Auto-Resume State (6-tier priority on page load/refresh)
    const [certificateCheckCompleted, setCertificateCheckCompleted] = useState(false);
    const [quizzesLoaded, setQuizzesLoaded] = useState(false);
    const initialFocusHandledRef = useRef(false);

    // Gamification Selected Game for GamePlayer Arena
    const [selectedGame, setSelectedGame] = useState(null);
    const [syncedCourseGames, setSyncedCourseGames] = useState(null);
    const [gamificationRefreshKey, setGamificationRefreshKey] = useState(0);

    const handleGameCompleted = async () => {
        try {
            await fetchCourseDetail(true);
            const currentCourseId = course?.course?.course_id || course?.course?.id || course?.id;
            if (currentCourseId && typeof fetchQuizzes === 'function') {
                await fetchQuizzes(currentCourseId);
            }
        } catch (err) {
            console.error("Error updating course detail after game completion:", err);
        } finally {
            setGamificationRefreshKey(prev => prev + 1);
        }
    };

    const handleSelectGame = (game) => {
        setSelectedGame(game);
        setActiveTab('gamification');
        const gamificationTabBtn = document.querySelector('#gamification-tab');
        if (gamificationTabBtn && !gamificationTabBtn.classList.contains('active')) {
            const tabInstance = window.bootstrap?.Tab?.getOrCreateInstance(gamificationTabBtn);
            if (tabInstance) tabInstance.show();
        }
        scheduleScrollToPlayer(() => document.querySelector('.game-player-column'), 100, 120);
    };

    const handleCloseGame = () => {
        setSelectedGame(null);
    };



    // ✨ Pre-test, Post-test & Sequential Progression Helpers

    const prePostQuiz = quizzes?.find(q => q.quiz_type === 'pre_post_test') || null;

    const regularQuizzes = quizzes?.filter(q => q.quiz_type === 'quiz') || [];

    const hasPrePostTest = Boolean(prePostQuiz);

    const hasCompletedPretest = hasPrePostTest ? Boolean(prePostQuiz.has_pre_test) : true;

    const hasCompletedPosttest = hasPrePostTest ? Boolean(prePostQuiz.has_post_test) : true;

    const hasCompletedEvaluation = Boolean(evaluationSubmittedLocal || course?.has_evaluation_completed);

    const pretestRequired = hasPrePostTest;



    const allLessonsCompleted = (() => {
        const totalLessons = course?.curriculum?.reduce((total, section) => {
            const items = section.variant_items || section.items || [];
            const actualLessonItems = items.filter(it => it.item_type !== 'quiz' && it.item_type !== 'pre_test' && it.item_type !== 'post_test' && !it.quiz_id && !it.quiz);
            return total + actualLessonItems.length;
        }, 0) || (course?.lectures?.length || 0);

        const completedCount = new Set(course?.completed_lesson?.map(cl => cl.variant_item?.variant_item_id)).size;

        return totalLessons > 0 && completedCount >= totalLessons;
    })();



    const allRegularQuizzesPassed = regularQuizzes.length === 0 || regularQuizzes.every(q => q.is_passed);

    // Gamifikasi completion check: semua mini-game harus sudah dikerjakan/lulus
    const isGameItemDone = (g) => Boolean(
        g?.user_is_passed ||
        (g?.user_attempts_count || 0) > 0 ||
        (Array.isArray(g?.attempts) && g.attempts.length > 0) ||
        (g?.best_score ?? g?.user_best_score ?? 0) >= 70
    );

    const courseGames = useMemo(() => {
        if (Array.isArray(syncedCourseGames) && syncedCourseGames.length > 0) {
            return syncedCourseGames;
        }
        const raw = course?.course?.games || course?.games || [];
        if (Array.isArray(raw)) return raw;
        if (raw && Array.isArray(raw.results)) return raw.results;
        return [];
    }, [course, syncedCourseGames]);

    const hasCourseGames = courseGames.length > 0;
    const allGamesCompleted = !hasCourseGames || courseGames.every(isGameItemDone);

    // Check if Post-Test is embedded in curriculum
    const isPostTestEmbedded = (() => {
        if (!course?.curriculum) return false;
        for (const v of course.curriculum) {
            for (const it of (v.variant_items || v.items || [])) {
                if (it.item_type === 'post_test') return true;
            }
        }
        return false;
    })();

    const canTakeEmbeddedPostTest = (() => {
        if (!hasPrePostTest) return false;
        if (!isPostTestEmbedded) {
            return allLessonsCompleted && allRegularQuizzesPassed && allGamesCompleted && (prePostQuiz?.can_take_post_test !== undefined ? prePostQuiz.can_take_post_test : true);
        }
        // If embedded, check if all items preceding post_test in curriculum are completed
        const flattened = [];
        for (const v of (course?.curriculum || [])) {
            for (const it of (v.variant_items || v.items || [])) {
                flattened.push(it);
            }
        }
        const postTestIdx = flattened.findIndex(it => it.item_type === 'post_test');
        if (postTestIdx === -1) return false;
        for (let i = 0; i < postTestIdx; i++) {
            const prev = flattened[i];
            if (prev.item_type === 'pre_test') {
                if (!hasCompletedPretest) return false;
            } else {
                const isQuiz = prev.item_type === 'quiz' || Boolean(prev.quiz_id) || Boolean(prev.quiz);
                if (isQuiz) {
                    const qId = prev.quiz_id || (prev.quiz && typeof prev.quiz === 'object' ? prev.quiz.quiz_id : prev.quiz);
                    const matched = (quizzes || []).find(q => q.quiz_id === qId || String(q.id) === String(qId)) || prev.quiz_detail;
                    if (!matched?.is_passed && !prev.is_completed) return false;
                } else {
                    const isDone = Boolean(
                        prev.is_completed ||
                        course?.completed_lesson?.some(cl => cl.variant_item?.variant_item_id === prev.variant_item_id)
                    );
                    if (!isDone) return false;
                }
            }
        }
        return true;
    })();

    const canTakePostTest = isPostTestEmbedded
        ? canTakeEmbeddedPostTest
        : (hasPrePostTest && allLessonsCompleted && allRegularQuizzesPassed && allGamesCompleted && (prePostQuiz?.can_take_post_test !== undefined ? prePostQuiz.can_take_post_test : true));

    const postTestLockReason = !hasPrePostTest
        ? null
        : isPostTestEmbedded
            ? (!canTakePostTest ? 'Selesaikan seluruh materi kurikulum sebelum Post-test ini terlebih dahulu untuk membukanya.' : null)
            : !allLessonsCompleted
                ? 'Selesaikan seluruh materi kurikulum kursus terlebih dahulu untuk membuka Post-test.'
                : !allRegularQuizzesPassed
                    ? 'Selesaikan dan luluskan semua kuis materi terlebih dahulu untuk membuka Post-test.'
                    : !allGamesCompleted
                        ? 'Selesaikan seluruh tantangan mini-game pada tab Gamifikasi terlebih dahulu untuk membuka Post-test.'
                        : (prePostQuiz?.lock_reason || null);

    // ✨ Menghitung jumlah soal riil yang akan muncul dikerjakan peserta (bukan sekadar total bank soal)
    const getQuizDisplayQuestionCount = (quizObj) => {
        if (!quizObj) return 0;
        if (quizObj.display_question_count !== undefined && quizObj.display_question_count !== null && Number(quizObj.display_question_count) > 0) {
            return Number(quizObj.display_question_count);
        }
        if (Array.isArray(quizObj.blueprint_rules) && quizObj.blueprint_rules.length > 0) {
            const sumRules = quizObj.blueprint_rules.reduce((acc, r) => {
                if (!r || typeof r !== 'object') return acc;
                const count = Number(r.question_count) || (Number(r.end_num) - Number(r.start_num) + 1) || 0;
                return acc + (count > 0 ? count : 0);
            }, 0);
            if (sumRules > 0) return sumRules;
        }
        if (quizObj.question_display_count !== undefined && quizObj.question_display_count !== null && Number(quizObj.question_display_count) > 0) {
            const bankTotal = Array.isArray(quizObj.questions) ? quizObj.questions.length : (Number(quizObj.total_questions) || 0);
            return bankTotal > 0 ? Math.min(Number(quizObj.question_display_count), bankTotal) : Number(quizObj.question_display_count);
        }
        if (Array.isArray(quizObj.questions) && quizObj.questions.length > 0) {
            return quizObj.questions.length;
        }
        return Number(quizObj.total_questions) || 0;
    };

    const handleStartPretest = () => {
        if (prePostQuiz) {
            setActiveTab('quiz');
            handleQuizShow({ ...prePostQuiz, current_mode: 'pre_test' });
        } else {
            Toast().fire({
                icon: 'info',
                title: 'Info Pre-test',
                text: 'Tidak ada Pre-test yang dikonfigurasi untuk kursus ini.'
            });
        }
    };

    const handleStartPosttest = () => {
        if (prePostQuiz) {
            if (!canTakePostTest) {
                Toast().fire({
                    icon: 'warning',
                    title: 'Post-test Terkunci',
                    text: postTestLockReason || 'Selesaikan seluruh materi kurikulum, kuis, dan gamifikasi terlebih dahulu untuk membuka Post-test.'
                });
                if (!allGamesCompleted) {
                    setActiveTab('gamification');
                    const gamificationTabBtn = document.querySelector('#gamification-tab');
                    if (gamificationTabBtn && window.bootstrap?.Tab) {
                        window.bootstrap.Tab.getOrCreateInstance(gamificationTabBtn).show();
                    }
                }
                return;
            }
            setActiveTab('quiz');
            handleQuizShow({ ...prePostQuiz, current_mode: 'post_test' });
        }
    };

    const [quizShow, setQuizShow] = useState(false);

    const [currentQuestionIndex, setCurrentQuestionIndex] = useState(0);

    const [timeRemaining, setTimeRemaining] = useState(60);

    const [isQuizActive, setIsQuizActive] = useState(false);

    const [isMouseInQuizArea, setIsMouseInQuizArea] = useState(true);  // ✨ PHASE 4.225+: Track if mouse is in quiz area

    const [showLeftQuizNotification, setShowLeftQuizNotification] = useState(false);  // ✨ PHASE 4.225+: Show notification when leaving quiz area

    const [quizAnswers, setQuizAnswers] = useState({});

    const [quizStartTime, setQuizStartTime] = useState(null);

    const [quizResult, setQuizResult] = useState(null);

    const [showQuizResult, setShowQuizResult] = useState(false);

    const [isTimeExpired, setIsTimeExpired] = useState(false);

    const [quizResumeData, setQuizResumeData] = useState(null);

    // ✨ Question Status Palette & Marked ("Ragu-ragu") Questions
    const [markedQuestions, setMarkedQuestions] = useState([]);
    const markedQuestionsRef = useRef([]);
    markedQuestionsRef.current = markedQuestions;
    const [showQuestionPalette, setShowQuestionPalette] = useState(true);

    const toggleMarkQuestion = (questionId) => {
        if (!questionId) return;
        setMarkedQuestions((prev) => {
            const updated = prev.includes(questionId)
                ? prev.filter((id) => id !== questionId)
                : [...prev, questionId];
            markedQuestionsRef.current = updated;
            if (isQuizActive && selectedQuiz) {
                saveQuizProgress(
                    selectedQuiz,
                    currentQuizStateRef.current?.answers || quizAnswers,
                    currentQuestionIndex,
                    timeRemaining,
                    quizStartTime,
                    updated
                );
            }
            return updated;
        });
    };

    const inlineQuizContainerRef = useRef(null);  // ✨ PHASE 4.225+: Ref for inline quiz container

    // ✨ Fullscreen Support untuk Kuis, Pre-Test, dan Post-Test
    const [isQuizFullscreen, setIsQuizFullscreen] = useState(false);

    useEffect(() => {
        const handleFullscreenChange = () => {
            const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
            setIsQuizFullscreen(Boolean(fsEl && (
                (inlineQuizContainerRef.current && (fsEl === inlineQuizContainerRef.current || inlineQuizContainerRef.current.contains(fsEl))) ||
                (fsEl === document.documentElement && (activeTab === 'quiz' || selectedQuiz))
            )));
        };

        // ✨ Sinkronisasi langsung saat activeTab atau selectedQuiz berubah
        handleFullscreenChange();

        document.addEventListener('fullscreenchange', handleFullscreenChange);
        document.addEventListener('webkitfullscreenchange', handleFullscreenChange);
        return () => {
            document.removeEventListener('fullscreenchange', handleFullscreenChange);
            document.removeEventListener('webkitfullscreenchange', handleFullscreenChange);
        };
    }, [activeTab, selectedQuiz]);

    // Matikan vertical scroll pada html/body saat berada dalam mode fullscreen terpadu
    useEffect(() => {
        let prevHtmlOverflow = '';
        let prevBodyOverflow = '';
        let locked = false;

        const syncBodyOverflowLock = () => {
            const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
            const shouldLock = Boolean(fsEl === document.documentElement || isQuizFullscreen);
            if (shouldLock && !locked) {
                prevHtmlOverflow = document.documentElement.style.overflow;
                prevBodyOverflow = document.body.style.overflow;
                document.documentElement.style.overflow = 'hidden';
                document.body.style.overflow = 'hidden';
                locked = true;
            } else if (!shouldLock && locked) {
                document.documentElement.style.overflow = prevHtmlOverflow;
                document.body.style.overflow = prevBodyOverflow;
                locked = false;
            }
        };

        syncBodyOverflowLock();
        document.addEventListener('fullscreenchange', syncBodyOverflowLock);
        document.addEventListener('webkitfullscreenchange', syncBodyOverflowLock);
        return () => {
            document.removeEventListener('fullscreenchange', syncBodyOverflowLock);
            document.removeEventListener('webkitfullscreenchange', syncBodyOverflowLock);
            if (locked) {
                document.documentElement.style.overflow = prevHtmlOverflow;
                document.body.style.overflow = prevBodyOverflow;
            }
        };
    }, [isQuizFullscreen]);

    const toggleQuizFullscreen = useCallback(() => {
        if (!inlineQuizContainerRef.current) return;
        const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
        if (fsEl) {
            exitAllFullscreen();
        } else {
            const target = document.documentElement;
            if (target.requestFullscreen) {
                target.requestFullscreen().catch(err => console.warn('Request fullscreen error:', err));
            } else if (target.webkitRequestFullscreen) {
                target.webkitRequestFullscreen();
            }
        }
    }, []);



    // ✨ PHASE 7.13: Draggable/Resizable Modal State - Initial position: bottom-centered

    // Calculate initial position: centered horizontally, at bottom of viewport

    const getInitialModalPosition = () => {

        const width = 900;

        const height = 500;

        return {

            x: Math.max(0, (window.innerWidth - width) / 2),

            y: Math.max(50, window.innerHeight - height - 20)  // 20px margin from bottom

        };

    };



    const [modalPosition, setModalPosition] = useState(getInitialModalPosition());

    const [modalSize, setModalSize] = useState({ width: 900, height: 500 });

    const [isDragging, setIsDragging] = useState(false);

    const [isResizing, setIsResizing] = useState(false);

    const dragStartPos = useRef({ x: 0, y: 0, modalX: 0, modalY: 0, modalWidth: 900, modalHeight: 500 });

    // ✨ PHASE 7.13: Use refs to avoid closure issues during drag/resize

    const initialPos = getInitialModalPosition();

    const modalPositionRef = useRef(initialPos);

    const modalSizeRef = useRef({ width: 900, height: 500 });

    const isDraggingRef = useRef(false);

    const isResizingRef = useRef(false);



    // ✨ PHASE 11.159 FIX: Notes Modal Drag/Resize State - Separate from question modal

    const getInitialNoteModalPosition = () => {

        const width = 800;

        const height = 600;

        return {

            x: Math.max(0, (window.innerWidth - width) / 2),

            y: Math.max(50, (window.innerHeight - height) / 2)  // Center vertically and horizontally

        };

    };



    const [noteModalPosition, setNoteModalPosition] = useState(getInitialNoteModalPosition());

    const [noteModalSize, setNoteModalSize] = useState({ width: 800, height: 600 });

    const [isNoteDragging, setIsNoteDragging] = useState(false);

    const [isNoteResizing, setIsNoteResizing] = useState(false);

    const noteDragStartPos = useRef({ x: 0, y: 0, modalX: 0, modalY: 0, modalWidth: 800, modalHeight: 600 });

    const noteModalPositionRef = useRef(getInitialNoteModalPosition());

    const noteModalSizeRef = useRef({ width: 800, height: 600 });

    const isNoteDraggingRef = useRef(false);

    const isNoteResizingRef = useRef(false);



    // ✨ PHASE 11.161: Note Detail Modal Drag/Resize State

    const getInitialNoteDetailModalPosition = () => {

        const width = 700;

        const height = 500;

        return {

            x: Math.max(0, (window.innerWidth - width) / 2),

            y: Math.max(50, (window.innerHeight - height) / 2)

        };

    };



    const [noteDetailModalPosition, setNoteDetailModalPosition] = useState(getInitialNoteDetailModalPosition());

    const [noteDetailModalSize, setNoteDetailModalSize] = useState({ width: 700, height: 500 });

    const [isNoteDetailDragging, setIsNoteDetailDragging] = useState(false);

    const [isNoteDetailResizing, setIsNoteDetailResizing] = useState(false);

    const noteDetailDragStartPos = useRef({ x: 0, y: 0, modalX: 0, modalY: 0, modalWidth: 700, modalHeight: 500 });

    const noteDetailModalPositionRef = useRef(getInitialNoteDetailModalPosition());

    const noteDetailModalSizeRef = useRef({ width: 700, height: 500 });

    const isNoteDetailDraggingRef = useRef(false);

    const isNoteDetailResizingRef = useRef(false);



    // ✨ PHASE 7.14: Textarea auto-resize ref

    const questionTextareaRef = useRef(null);



    // ✨ PHASE 7.7-7.9: Q&A management - Declare early before useEffect that references them

    const [questions, setQuestions] = useState([]);
    const [qaPage, setQaPage] = useState(1);
    const [qaHasMore, setQaHasMore] = useState(false);
    const [isLoadingMoreQA, setIsLoadingMoreQA] = useState(false);

    const [addQuestionShow, setAddQuestionShow] = useState(false);

    const [ConversationShow, setConversationShow] = useState(false);

    const [selectedConversation, setSelectedConversation] = useState(null);

    const [createMessage, setCreateMessage] = useState({ title: "", message: "" });

    const [isSubmittingReply, setIsSubmittingReply] = useState(false);  // ✨ Loading state for reply submission
    const [questionAttachment, setQuestionAttachment] = useState(null);
    const [isCompressingQuestionAttachment, setIsCompressingQuestionAttachment] = useState(false);

    const [currentVariantContext, setCurrentVariantContext] = useState(null);

    const [discussionFilters, setDiscussionFilters] = useState({

        search: '',

        bagian: null,

        pelajaran: null,

        tab: 'all',

        sort: 'newest'

    });

    const [filteredQuestions, setFilteredQuestions] = useState([]);

    // ✨ PHASE 7.10: Inline forum view - track opened question for inline display instead of modal

    const [openedQuestionId, setOpenedQuestionId] = useState(null);



    // ✨ Pilar 2: Hitung Statistik Q&A secara Real-Time untuk Quick Filter Tabs

    const qaStats = useMemo(() => {

        const all = questions || [];

        const currentUserId = UserData()?.user_id;

        const teacherUserId = course?.course?.teacher?.user_id;



        const solved = all.filter(q => q.is_solved || q.messages?.some(m => m.is_solution)).length;

        const unsolved = Math.max(0, all.length - solved);

        const instructor = all.filter(q =>

            q.has_instructor_reply ||

            (teacherUserId && q.messages?.slice(1).some(m => m.user_id === teacherUserId || m.profile?.user_id === teacherUserId))

        ).length;

        const myQuestions = all.filter(q => q.user_id === currentUserId || q.profile?.user_id === currentUserId).length;



        return {

            total: all.length,

            unsolved,

            solved,

            instructor,

            myQuestions

        };

    }, [questions, course]);



    // ✨ PHASE 11.160: Notes filter state - same pattern as discussions

    const [noteFilters, setNoteFilters] = useState({ search: '', bagian: null, pelajaran: null, color: null });

    const [filteredNotes, setFilteredNotes] = useState([]);

    const [currentNoteVariantContext, setCurrentNoteVariantContext] = useState(null);

    // ✨ PHASE 11.163: Changed from single note to array to support multiple open notes

    const [openNotes, setOpenNotes] = useState([]);  // Array of {note, position, isEditing}

    const [selectedNoteForView, setSelectedNoteForView] = useState(null);  // ✨ PHASE 11.160 FIX: Track note selected for viewing (deprecated - kept for compat)



    // ✨ PHASE 7.16: Q&A Report Modal State - Modeled after ReviewAbuse report system

    const [showQAReportModal, setShowQAReportModal] = useState(false);

    const [reportingQAId, setReportingQAId] = useState(null);  // qa_id being reported

    const [reportingQAType, setReportingQAType] = useState('question');  // 'question' or 'message'

    const [qaReportReason, setQaReportReason] = useState('');

    const [qaReportDescription, setQaReportDescription] = useState('');

    const [reportingQA, setReportingQA] = useState(false);  // Loading state during submission



    // ✨ PHASE 7.16: Track submitted Q&A reports for status display

    const [qaReports, setQaReports] = useState({

        question_reports: [],

        message_reports: []

    });

    const [loadingQAReports, setLoadingQAReports] = useState(false);



    // ✨ PHASE 7.16+: Track the current report being viewed in modal (for showing feedback)

    const [currentReportData, setCurrentReportData] = useState(null);



    // ✨ PHASE 7.16+: Track if we're editing an existing report

    const [editingReportId, setEditingReportId] = useState(null);



    // ✨ PHASE 7.16+: Track which reports have been closed by user (Set of report IDs)

    const [closedReports, setClosedReports] = useState(new Set());



    // ✨ PHASE 7.23: Track user's likes on questions and messages for UI feedback

    const [userLikedQuestions, setUserLikedQuestions] = useState(new Set());  // Set of qa_ids that user has liked

    const [userLikedMessages, setUserLikedMessages] = useState(new Set());  // Set of message IDs that user has liked



    // ✨ PHASE 7.23: Polling for live updates in forum

    const forumPollingIntervalRef = useRef(null);



    // ✨ PHASE 11.160 FIX: Filter notes by search term, bagian, pelajaran, and color

    useEffect(() => {

        let filtered = course?.note || [];



        // Filter by search term (title or content)

        if (noteFilters.search?.trim()) {

            const searchLower = noteFilters.search.toLowerCase();

            filtered = filtered.filter(n => {

                const titleMatch = n.title?.toLowerCase().includes(searchLower);

                const contentMatch = n.note?.toLowerCase().includes(searchLower);

                return titleMatch || contentMatch;

            });

        }



        // Filter by bagian (section)

        if (noteFilters.bagian) {

            filtered = filtered.filter(n =>

                n.variant?.variant_id === noteFilters.bagian

            );

        }



        // Filter by pelajaran (lesson)

        if (noteFilters.pelajaran) {

            filtered = filtered.filter(n =>

                n.variant_item?.variant_item_id === noteFilters.pelajaran

            );

        }



        // ✨ PHASE 11.160 FIX: Filter by color

        if (noteFilters.color) {

            filtered = filtered.filter(n => n.color === noteFilters.color);

        }



        setFilteredNotes(filtered);

    }, [course?.note, noteFilters]);



    // ✨ PHASE 7.8-7.9 & Pilar 2: Filter and sort questions (Tab Quick Filter, Search, Bagian, Pelajaran, Sorting)

    useEffect(() => {

        let filtered = [...(questions || [])];

        const currentUserId = UserData()?.user_id;

        const teacherUserId = course?.course?.teacher?.user_id;



        // 1. Tab Quick Filter

        const activeTab = discussionFilters.tab || 'all';

        if (activeTab === 'unsolved') {

            filtered = filtered.filter(q => !q.is_solved && !q.messages?.some(m => m.is_solution));

        } else if (activeTab === 'solved') {

            filtered = filtered.filter(q => q.is_solved || q.messages?.some(m => m.is_solution));

        } else if (activeTab === 'instructor') {

            filtered = filtered.filter(q =>

                q.has_instructor_reply ||

                (teacherUserId && q.messages?.slice(1).some(m => m.user_id === teacherUserId || m.profile?.user_id === teacherUserId))

            );

        } else if (activeTab === 'my_questions') {

            filtered = filtered.filter(q => q.user_id === currentUserId || q.profile?.user_id === currentUserId);

        } else if (activeTab === 'popular') {

            filtered = filtered.filter(q => (q.likes_count || 0) > 0 || (q.replies_count || q.messages?.length - 1 || 0) > 0);

        }



        // 2. Filter by search term (title, message, or author name)

        if (discussionFilters.search?.trim()) {

            const searchLower = discussionFilters.search.toLowerCase();

            filtered = filtered.filter(q => {

                const titleMatch = q.title?.toLowerCase().includes(searchLower);

                const messageMatch = (q.message || q.messages?.[0]?.message)?.toLowerCase().includes(searchLower);

                const authorMatch = q.profile?.full_name?.toLowerCase().includes(searchLower);

                // ✨ Deep search: include all reply messages and replier names

                const repliesMatch = q.messages && Array.isArray(q.messages) && q.messages.some(m =>

                    m.message?.toLowerCase().includes(searchLower) ||

                    m.profile?.full_name?.toLowerCase().includes(searchLower)

                );

                return titleMatch || messageMatch || authorMatch || repliesMatch;

            });

        }



        // 3. Filter by bagian (section)

        if (discussionFilters.bagian) {

            filtered = filtered.filter(q =>

                q.variant?.variant_id === discussionFilters.bagian

            );

        }



        // 4. Filter by pelajaran (lesson)

        if (discussionFilters.pelajaran) {

            filtered = filtered.filter(q =>

                q.variant_item?.variant_item_id === discussionFilters.pelajaran

            );

        }



        // 5. Sorting (✨ Pilar 5: Pinned questions prioritized at the top!)

        const sort = discussionFilters.sort || (activeTab === 'popular' ? 'most_liked' : 'newest');

        filtered.sort((a, b) => {

            if (a.is_pinned && !b.is_pinned) return -1;

            if (!a.is_pinned && b.is_pinned) return 1;



            if (sort === 'most_liked') {

                return (b.likes_count || 0) - (a.likes_count || 0);

            } else if (sort === 'most_replies') {

                const countA = a.replies_count ?? Math.max(0, (a.messages?.length || 0) - 1);

                const countB = b.replies_count ?? Math.max(0, (b.messages?.length || 0) - 1);

                return countB - countA;

            } else {

                return new Date(b.date) - new Date(a.date);

            }

        });



        setFilteredQuestions(filtered);



        // ✨ PHASE 7.24: Populate user's liked questions from API data (user_liked field)

        const likedQuestionIds = new Set();

        filtered.forEach(q => {

            if (q.user_liked) {

                likedQuestionIds.add(q.qa_id);

            }

        });

        setUserLikedQuestions(likedQuestionIds);



    }, [questions, discussionFilters, course]);

    // ✨ PHASE 4.224: Set up Bootstrap tab change listeners

    useEffect(() => {

        const tabElements = document.querySelectorAll('[data-bs-toggle="tab"]');

        const handleTabChange = (e) => {

            const target = e.target.getAttribute('data-bs-target');

            const tabName = target?.replace('#', '');

            if (tabName) {

                setActiveTab(tabName);

                if (tabName === 'quiz') {

                    setTimeout(() => {

                        const targetRow = document.querySelector('.course-quiz-layout-row');

                        if (targetRow) {

                            targetRow.scrollIntoView({ behavior: 'smooth', block: 'start' });

                        }

                    }, 50);

                } else if (tabName === 'gamification') {

                    setTimeout(() => {

                        const targetCol = document.querySelector('.game-player-column');

                        if (targetCol) {

                            targetCol.scrollIntoView({ behavior: 'smooth', block: 'start' });

                        }

                    }, 50);

                } else if (tabName === 'certificate') {

                    setTimeout(() => {

                        const targetRow = document.querySelector('.course-certificate-review-row');

                        if (targetRow) {

                            targetRow.scrollIntoView({ behavior: 'smooth', block: 'start' });

                        }

                    }, 50);

                }

            }

        };



        tabElements.forEach(tab => {

            tab.addEventListener('shown.bs.tab', handleTabChange);

        });



        return () => {

            tabElements.forEach(tab => {

                tab.removeEventListener('shown.bs.tab', handleTabChange);

            });

        };

    }, []);



    // ✨ Preferensi tampil/sembunyikan deskripsi pelajaran dipertahankan antar-materi (disimpan di localStorage)

    // ✨ PHASE X.X: Auto-scroll to lesson description or video player when lesson item is clicked (only if outside viewport)
    useEffect(() => {
        if (variantItem && (videoPlayerContainerRef.current || lessonDescriptionRef.current)) {
            scheduleScrollToPlayer(() => {
                return (variantItem?.description && lessonDescriptionRef.current)
                    ? lessonDescriptionRef.current
                    : videoPlayerContainerRef.current;
            }, 100, 120);
        }
    }, [variantItem?.variant_item_id, variantItem?.id, scheduleScrollToPlayer]);



    // ✨ PHASE 4.225+: Monitor mouse position for quiz integrity
    useEffect(() => {
        if (!isQuizActive) {
            setShowLeftQuizNotification(false);
            setIsMouseInQuizArea(true);
            return;
        }

        const handleMouseMove = (e) => {
            const quizCol = document.querySelector('.quiz-player-column.has-active-quiz');
            const inlineContainer = inlineQuizContainerRef.current;
            const targetEl = inlineContainer || quizCol;
            if (!targetEl) return;

            const rect = targetEl.getBoundingClientRect();
            let isInside = (
                e.clientX >= rect.left &&
                e.clientX <= rect.right &&
                e.clientY >= rect.top &&
                e.clientY <= rect.bottom
            );

            if (!isInside && quizCol) {
                const colRect = quizCol.getBoundingClientRect();
                isInside = (
                    e.clientX >= colRect.left &&
                    e.clientX <= colRect.right &&
                    e.clientY >= colRect.top &&
                    e.clientY <= colRect.bottom
                );
            }

            if (isInside) {
                setIsMouseInQuizArea(true);
                setShowLeftQuizNotification(false);
            } else {
                setIsMouseInQuizArea(false);
                setShowLeftQuizNotification(true);
            }
        };

        const handleMouseLeaveDoc = (e) => {
            // Only trigger if cursor genuinely left the document/window
            if (!e.relatedTarget && !e.toElement) {
                setIsMouseInQuizArea(false);
                setShowLeftQuizNotification(true);
            }
        };

        const handleVisibilityChange = () => {
            if (document.hidden) {
                setIsMouseInQuizArea(false);
                setShowLeftQuizNotification(true);

                if (isSubmittingQuizRef.current || showQuizResult) return;

                quizViolationsRef.current += 1;
                const vCount = quizViolationsRef.current;
                setQuizViolations(vCount);

                const fsTarget = (document.fullscreenElement && document.fullscreenElement !== document.documentElement && document.body?.contains(document.fullscreenElement))
                    ? document.fullscreenElement
                    : (document.body || 'body');

                if (vCount === 1) {
                    Swal.fire({
                        target: fsTarget,
                        icon: 'warning',
                        title: '⚠️ Peringatan Integritas (1/3)',
                        html: '<p class="fw-semibold">Anda terdeteksi meninggalkan halaman atau berpindah tab ujian!</p><div class="alert alert-warning py-2 text-start small mb-0"><strong>Integritas Akademik:</strong> Membuka tab atau aplikasi lain selama ujian dilarang.<br><strong>Toleransi tersisa: 2 kali lagi.</strong> Jika mencapai 3 kali, ujian akan otomatis dihentikan dan diserahkan ke sistem.</div>',
                        confirmButtonText: 'Saya Mengerti, Kembali ke Ujian',
                        confirmButtonColor: '#0f766e',
                        allowOutsideClick: false
                    });
                } else if (vCount === 2) {
                    Swal.fire({
                        target: fsTarget,
                        icon: 'error',
                        title: '🚨 Peringatan Keras Integritas (2/3)!',
                        html: '<p class="text-danger fw-bold">Anda meninggalkan jendela ujian untuk kedua kalinya!</p><div class="alert alert-danger py-2 text-start small mb-0"><strong>PERINGATAN TERAKHIR:</strong> Jika Anda berpindah tab atau meminimalisir jendela sekali lagi, ujian akan <strong>OTOMATIS TERKUNCI & DISERAHKAN</strong> ke sistem apa adanya.</div>',
                        confirmButtonText: 'Kembali Mengerjakan Ujian',
                        confirmButtonColor: '#d97706',
                        allowOutsideClick: false
                    });
                } else if (vCount >= 3) {
                    isSubmittingQuizRef.current = true;
                    Swal.fire({
                        target: fsTarget,
                        icon: 'error',
                        title: '⛔ Ujian Terkunci Otomatis (3/3)',
                        html: '<p class="fw-bold text-danger">Batas toleransi perpindahan jendela (3x) telah terlampaui.</p><p class="text-muted small">Demi menjamin validitas dan integritas peringkat, ujian Anda telah dihentikan dan diserahkan secara otomatis ke sistem.</p>',
                        confirmButtonText: 'Tutup & Lihat Hasil',
                        confirmButtonColor: '#dc2626',
                        allowOutsideClick: false
                    }).then(() => {
                        submitQuiz(3);
                    });
                }
            }
        };

        document.addEventListener('mousemove', handleMouseMove);
        document.addEventListener('mouseleave', handleMouseLeaveDoc);
        document.addEventListener('visibilitychange', handleVisibilityChange);

        return () => {
            document.removeEventListener('mousemove', handleMouseMove);
            document.removeEventListener('mouseleave', handleMouseLeaveDoc);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, [isQuizActive, showLeftQuizNotification]);



    // ✨ PHASE 4.9+: Prevent scroll, copy, cut, paste, and text selection when quiz is active on Kuis tab

    useEffect(() => {

        if (!isQuizActive || !selectedQuiz || showQuizResult) {
            document.body.style.overflow = 'unset';
            document.documentElement.style.overflow = 'unset';
            document.body.classList.remove('quiz-taking-active');
            return;
        }

        // Disable scroll until pretest/quiz is finished so page stays completely locked in place
        document.body.style.overflow = 'hidden';
        document.documentElement.style.overflow = 'hidden';
        document.body.classList.add('quiz-taking-active');



        // Prevent copy/cut/paste

        const handleCopy = (e) => {

            e.preventDefault();

            return false;

        };



        const handleCut = (e) => {

            e.preventDefault();

            return false;

        };



        const handlePaste = (e) => {

            e.preventDefault();

            return false;

        };



        // Prevent text selection

        const handleSelectStart = (e) => {

            e.preventDefault();

            return false;

        };



        // Prevent all selection with mousedown

        const handleMouseDown = (e) => {

            const target = e.target;

            // Only prevent if inside quiz container

            if (inlineQuizContainerRef.current && inlineQuizContainerRef.current.contains(target)) {

                // Allow radio button/checkbox clicks

                if (target.type === 'radio' || target.type === 'checkbox') {

                    return;

                }

                // Prevent text selection attempts

                if (e.detail > 1) { // Multi-click detection

                    e.preventDefault();

                }

            }

        };



        // Anti-Cheat: Context Menu & Developer Tools Blockers
        const handleContextMenu = (e) => {
            e.preventDefault();
            return false;
        };

        const handleKeyDown = (e) => {
            // Block F12 (Inspect Element)
            if (e.key === 'F12') {
                e.preventDefault();
                e.stopPropagation();
                return false;
            }
            // Block Ctrl+C, Ctrl+V, Ctrl+X, Ctrl+U, Ctrl+Shift+I/J/C
            if (e.ctrlKey || e.metaKey) {
                const k = e.key.toLowerCase();
                if (['c', 'v', 'x', 'u', 'a', 'p', 's'].includes(k) || (e.shiftKey && ['i', 'j', 'c'].includes(k))) {
                    e.preventDefault();
                    e.stopPropagation();
                    return false;
                }
            }
        };

        // Add event listeners
        document.addEventListener('copy', handleCopy, true);
        document.addEventListener('cut', handleCut, true);
        document.addEventListener('paste', handlePaste, true);
        document.addEventListener('selectstart', handleSelectStart, true);
        document.addEventListener('mousedown', handleMouseDown, true);
        document.addEventListener('contextmenu', handleContextMenu, true);
        document.addEventListener('keydown', handleKeyDown, true);



        return () => {

            // Cleanup: remove all event listeners and restore scroll

            document.removeEventListener('copy', handleCopy, true);
            document.removeEventListener('cut', handleCut, true);
            document.removeEventListener('paste', handlePaste, true);
            document.removeEventListener('selectstart', handleSelectStart, true);
            document.removeEventListener('mousedown', handleMouseDown, true);
            document.removeEventListener('contextmenu', handleContextMenu, true);
            document.removeEventListener('keydown', handleKeyDown, true);

            document.body.style.overflow = 'unset';
            document.documentElement.style.overflow = 'unset';
            document.body.classList.remove('quiz-taking-active');

        };

    }, [isQuizActive, selectedQuiz, showQuizResult]);



    // ✨ PHASE 4.132: Memoize onProgressUpdate to prevent unnecessary re-registration

    // Use useCallback with empty dependencies so the function reference never changes

    // This ensures LecturesTab's useEffect only runs once on mount, not on every CourseDetail render

    const handleProgressUpdateCallback = useCallback((callback) => {

        lecturesTabProgressRef.current = callback;

    }, []);  // Empty dependency array = stable reference



    // ✨ PHASE 4.143+: Memoize lesson completion handler to prevent excessive effect re-runs

    // ✨ PHASE 12.6: CRITICAL FIX - Pass courseId to callback to fix auto-completion

    // The callback needs courseId because handleMarkLessonAsCompleted in LecturesTab

    // may fail if course object is not yet loaded

    const handleMarkLessonAsCompletedCallback = useCallback((lessonId, isAutoComplete, courseIdParam) => {
        if (lessonId) {
            const idStr = String(lessonId);
            setLocallyCompletedIds(prev => (prev.includes(idStr) ? prev : [...prev, idStr]));
        }

        if (lecturesTabCompletionRef.current) {

            // Extract courseId from course object OR use the one passed as parameter

            const courseIdToUse = courseIdParam || course?.course?.id;

            lecturesTabCompletionRef.current(lessonId, isAutoComplete, courseIdToUse);

        }

    }, [course]);  // Include course in deps so courseId updates are captured

    // Sinkronisasi otomatis skor & status materi SCORM 1.2 / H5P secara live ke kurikulum
    const handleScormScoreUpdate = useCallback((targetVariantItemId, newScore, newStatus, newPercentage) => {
        const targetVIdStr = String(targetVariantItemId || "");

        // 1. Update variantItem state agar viewer aktif langsung sinkron
        setVariantItem(prev => {
            if (!prev) return prev;
            const currentVIdStr = String(prev.variant_item_id || prev.id || "");
            const currentIdStr = String(prev.id || "");
            if (targetVIdStr && (currentVIdStr !== targetVIdStr && currentIdStr !== targetVIdStr)) {
                return prev;
            }
            const prevStatus = (prev.learning_module_info?.lesson_status || "").toLowerCase();
            const isPrevDone = prevStatus === "passed" || prevStatus === "completed";
            const incomingDone = newStatus === "passed" || newStatus === "completed";
            const safeStatus = isPrevDone && !incomingDone ? prevStatus : (newStatus || prev.learning_module_info?.lesson_status);
            return {
                ...prev,
                is_completed: incomingDone ? true : prev.is_completed,
                learning_module_info: {
                    ...(prev.learning_module_info || {}),
                    score_raw: newScore !== undefined && newScore !== null ? Number(newScore) : prev.learning_module_info?.score_raw,
                    lesson_status: safeStatus,
                    percentage: (isPrevDone || incomingDone) ? 100 : (newPercentage !== undefined ? newPercentage : prev.learning_module_info?.percentage)
                }
            };
        });

        // 2. Update course.curriculum agar badge skor di LecturesTab (.lesson-item) langsung terupdate reaktif
        setCourse(prevCourse => {
            if (!prevCourse || !prevCourse.curriculum) return prevCourse;
            let updated = false;

            const newCurriculum = prevCourse.curriculum.map(section => {
                if (!section.variant_items) return section;
                const newItems = section.variant_items.map(item => {
                    const itemIdStr = String(item.variant_item_id || item.id || "");
                    const numIdStr = String(item.id || "");
                    if (targetVIdStr && (itemIdStr === targetVIdStr || numIdStr === targetVIdStr)) {
                        updated = true;
                        const prevItemStatus = (item.learning_module_info?.lesson_status || "").toLowerCase();
                        const isPrevItemDone = prevItemStatus === "passed" || prevItemStatus === "completed";
                        const incomingItemDone = newStatus === "passed" || newStatus === "completed";
                        const safeItemStatus = isPrevItemDone && !incomingItemDone ? prevItemStatus : (newStatus || item.learning_module_info?.lesson_status);
                        return {
                            ...item,
                            is_completed: incomingItemDone ? true : item.is_completed,
                            learning_module_info: {
                                ...(item.learning_module_info || {}),
                                score_raw: newScore !== undefined && newScore !== null ? Number(newScore) : item.learning_module_info?.score_raw,
                                lesson_status: safeItemStatus,
                                percentage: (isPrevItemDone || incomingItemDone) ? 100 : (newPercentage !== undefined ? newPercentage : item.learning_module_info?.percentage)
                            }
                        };
                    }
                    return item;
                });
                return { ...section, variant_items: newItems };
            });

            if (!updated) return prevCourse;
            return {
                ...prevCourse,
                curriculum: newCurriculum
            };
        });
    }, []);



    // ✨ PHASE 4.143+: Memoize lesson completion registration to prevent LecturesTab effect re-runs

    const handleLessonCompletionRegistration = useCallback((callback) => {

        lecturesTabCompletionRef.current = callback;

    }, []);  // Empty deps - function never changes



    // ✨ PHASE 17.12 FIX: Memoize onClose callback to prevent unnecessary VideoPlayer re-renders

    // This was previously an inline arrow function recreated on every render

    const handleVideoPlayerClose = useCallback(() => {

        setVariantItem(null);

        setAutoplayVideo(false);  // ✨ PHASE 4.103: Reset autoplay when closing video

        setIsVideoPlaying(false);  // ✨ PHASE 4.105: Reset playing state

        setSeekPosition(null);  // ✨ PHASE 4.117: Reset seek position

        setIsResuming(false);  // ✨ PHASE 4.117: Reset resume flag

        isResumingRef.current = false;  // ✨ PHASE 17.8: Clear ref too

    }, []);  // Empty deps - function never changes



    // ✨ PHASE 4.118: Log variantItem changes (for debugging lesson selection)

    useEffect(() => {

        if (variantItem) {

        } else {

        }

    }, [variantItem?.variant_item_id]);



    // ✨ PHASE 4.105: Log playing state changes (for debugging)

    useEffect(() => {

        // Playing state tracking

    }, [isVideoPlaying]);



    // ✨ PHASE 4.105: Toggle video play/pause from lesson button

    // ✨ PHASE 4.112: Added better logging for debugging toggle issues

    const toggleVideoPlayPause = () => {

        if (videoPlayerRef.current?.togglePlayPause) {

            videoPlayerRef.current.togglePlayPause();

        } else {

        }

    };



    // ✨ PHASE 4.115: Handle video progress updates from VideoPlayer

    const lastProgressSaveRef = useRef(0);  // ✨ PHASE 4.116+: Time-based throttling instead of random



    // ✨ PHASE 17.7: Track resume timer to clear old ones when effect re-runs

    // ✨ PHASE 17.8: Also track resume status in ref to avoid state closure issues

    const resumeTimerRef = useRef(null);

    const isResumingRef = useRef(false);  // Ref-based tracking for faster responses



    // ✨ PHASE 4.117: Reset throttle timer when variant changes

    useEffect(() => {

        lastProgressSaveRef.current = 0;  // Allow immediate save when switching lessons

    }, [variantItem?.variant_item_id]);



    // ✨ PHASE 4.143+: Memoize handleVideoProgress to prevent excessive effect re-runs

    const handleVideoProgress = useCallback(async (progress) => {

        // ✨ PHASE 17.8: CRITICAL - Check ONLY ref for timing-sensitive progress blocking

        // State updates are async, so ref is the ONLY reliable source during timeout transitions

        if (isResumingRef.current) {

            console.log('[CourseDetail] ⏭️ STILL RESUMING: Skipping progress save', {

                refValue: isResumingRef.current,

                currentTime: progress.currentTime?.toFixed(2) + 's',

                timestamp: Date.now()

            });

            return;

        }



        if (!variantItem) {

            console.log('[CourseDetail] ⚠️ variantItem is null, cannot save progress');

            return;

        }



        const itemId = variantItem.variant_item_id;

        const { played, duration, currentTime } = progress;



        // ✨ Pilar 3: Continuously capture current playback seconds

        if (typeof currentTime === 'number' && !isNaN(currentTime) && currentTime >= 0) {

            currentVideoPlaybackTimeRef.current = currentTime;

        }



        if (!itemId) {

            console.warn('[CourseDetail] ❌ itemId is empty/null:', { variantItem });

            return;

        }



        // Only save if we have valid progress

        if (itemId && duration && currentTime >= 0) {

            const progressPercentage = played * 100;



            // ✨ PHASE 4.116+: Time-based throttle - only save every 1 second (not random!)

            const now = Date.now();

            const timeSinceLastSave = now - lastProgressSaveRef.current;



            if (timeSinceLastSave > 1000) { // Save max once per second

                lastProgressSaveRef.current = now;



                try {

                    // ✨ PHASE 17: COMPREHENSIVE ERROR LOGGING - Debug progress save failures

                    const debugEnabled = window.DEV_DEBUG ? window.DEV_DEBUG : false;



                    // ✨ PHASE 17.6: ALWAYS log progress attempts, not just sampled

                    console.log('[CourseDetail] 💾 ATTEMPT #' + Math.floor(Date.now() / 1000), 'Progress save:', {

                        itemId: itemId,

                        currentTime: currentTime.toFixed(2) + 's',

                        duration: duration.toFixed(2) + 's',

                        percentage: progressPercentage.toFixed(1) + '%',

                        isResuming,

                        variantItemExists: !!variantItem,

                        timestamp: new Date().toISOString()

                    });



                    // ✨ PHASE 4.134: Get courseId from course data OR from localStorage if course not loaded yet (hard refresh case)

                    let courseId = course?.course?.id;



                    // ✨ PHASE 17: Log courseId resolution for debugging

                    if (!courseId) {

                        console.log('[CourseDetail] ⚠️ No courseId from course.course.id, checking localStorage...');



                        const savedData = localStorage.getItem("lms_current_lesson");

                        if (savedData) {

                            try {

                                const parsed = JSON.parse(savedData);

                                courseId = parsed.courseId;

                                if (courseId) {

                                    console.log('[CourseDetail] 📦 SUCCESS: courseId from localStorage:', courseId);

                                }

                            } catch (e) {

                                console.error('[CourseDetail] ❌ Failed to parse localStorage:', e.message);

                            }

                        } else {

                            console.log('[CourseDetail] ℹ️ localStorage has no saved lesson data');

                        }

                    } else {

                        console.log('[CourseDetail] ✓ SUCCESS: courseId from course.course.id:', courseId);

                    }



                    // ✨ PHASE 17: CRITICAL - Log if courseId missing (this causes silent skip!)

                    if (!courseId) {

                        console.warn('[CourseDetail] ❌ CRITICAL: courseId is MISSING! Progress CANNOT be saved!', {

                            itemId: itemId,

                            percentage: progressPercentage.toFixed(1) + '%',

                            course_structure: {

                                course: typeof course,

                                course_course: typeof course?.course,

                                course_course_id: course?.course?.id,

                                fullCourseObject: course

                            },

                            localStorageData: localStorage.getItem("lms_current_lesson")

                        });

                        return;  // Return early, but with proper logging now

                    }



                    // ✨ PHASE 17: Verify user data

                    const userId = UserData()?.user_id;

                    if (!userId) {

                        console.error('[CourseDetail] ❌ CRITICAL: user_id is missing! Cannot save progress.', {

                            itemId: itemId,

                            userData: UserData()

                        });

                        return;

                    }



                    console.log('[CourseDetail] 🔵 SENDING API REQUEST with:', {

                        endpoint: '/api/v1/student/video-progress/',

                        user_id: userId,

                        course_id: courseId,

                        variant_item_id: itemId,

                        progress_percentage: progressPercentage.toFixed(1),

                        last_watched_position: currentTime.toFixed(2),

                        total_duration: duration.toFixed(2)

                    });



                    const response = await apiInstance.post("/student/video-progress/", {

                        user_id: userId,  // ✨ PHASE 4.115: Use user_id instead of user

                        course_id: courseId,    // ✨ PHASE 4.134: Use fallback courseId from localStorage if needed

                        variant_item_id: itemId,        // ✨ PHASE 4.115: Use variant_item_id instead of variant_item

                        progress_percentage: progressPercentage,

                        last_watched_position: currentTime,

                        total_duration: duration

                    });



                    // ✨ PHASE 17: COMPREHENSIVE SUCCESS LOGGING

                    console.log('[CourseDetail] ✅ API RESPONSE SUCCESS:', {

                        itemId: itemId,

                        percentage: progressPercentage.toFixed(1) + '%',

                        lastWatchedPosition: currentTime.toFixed(2) + 's',

                        responseStatus: response.status,

                        responseData: response.data,

                        timestamp: new Date().toISOString()

                    });



                    // ✨ PHASE 4.115: Update LecturesTab progress status in real-time

                    if (lecturesTabProgressRef.current) {

                        lecturesTabProgressRef.current(itemId, {

                            position: currentTime,

                            duration: duration,

                            percentage: progressPercentage,

                            isCompleted: progressPercentage >= 99.8,

                            isInProgress: progressPercentage > 1 && progressPercentage < 99.8

                        });

                    } else {

                        console.warn('[CourseDetail] ⚠️ lecturesTabProgressRef.current is not set');

                    }

                } catch (error) {

                    // ✨ PHASE 17: COMPREHENSIVE ERROR LOGGING - log ALL errors, not silently

                    console.error('[CourseDetail] ❌ API REQUEST FAILED:', {

                        errorMessage: error.message,

                        errorStatus: error.response?.status,

                        errorData: error.response?.data,

                        itemId: itemId,

                        percentage: played * 100,

                        fullError: error,

                        timestamp: new Date().toISOString()

                    });



                    // ✨ PHASE 12.14: Handle 400 errors due to invalid variant_item_id

                    if (error.response?.status === 400) {

                        // Check if this is a "variant not found" error

                        const errorMsg = error.response?.data?.detail || '';

                        if (errorMsg.includes('not found') || errorMsg.includes('invalid')) {

                            console.warn('[CourseDetail] ⚠️ Variant not found - skipping progress save:', {

                                itemId: itemId,

                                errorMsg: errorMsg

                            });

                            // Don't throw - just silently skip this iteration

                            return;

                        }

                    }

                    // Silently handle other errors but don't stop polling

                }

            }

        }

    }, [isResuming, variantItem, course]);  // ✨ PHASE 4.143+: Memoize dependencies



    // ✨ PHASE 4.103: Helper function to set variant item with autoplay

    // ✨ PHASE 4.116: Save lesson to localStorage for hard refresh recovery

    // ✨ PHASE 16: FIXED - Auto-play should be TRUE when user clicks a fresh lesson

    // Helper untuk mendeteksi apakah elemen fullscreen saat ini sama dengan player target berikutnya
    const isSameFullscreenPlayerContainer = (currentFsEl, targetLesson) => {
        if (!currentFsEl || !targetLesson) return false;
        const isOpenAssignment = targetLesson.item_type === 'open_assignment' || targetLesson.file_type === 'open_assignment';
        if (isOpenAssignment) {
            return currentFsEl.classList?.contains('open-assignment-player-box');
        }
        const isScorm = targetLesson.file_type === 'scorm' || targetLesson.file_type === 'h5p' || Boolean(targetLesson.learning_module_info);
        if (isScorm) {
            return currentFsEl.classList?.contains('scorm-player-wrapper');
        }
        const activeMedia = targetLesson.file || targetLesson.uploadedFile || targetLesson.youtubeLink || targetLesson.gdriveLink || '';
        const explicitMediaType = (targetLesson.media_type && targetLesson.media_type !== 'auto') ? targetLesson.media_type : null;
        const isUploadedVideo = Boolean(
            activeMedia &&
            (explicitMediaType ? explicitMediaType === 'video' : isVideoFile(activeMedia)) &&
            !activeMedia.includes('youtube.com') &&
            !activeMedia.includes('youtu.be') &&
            !activeMedia.includes('drive.google.com') &&
            !activeMedia.includes('drive.usercontent.google.com')
        );
        if (isUploadedVideo) {
            return currentFsEl.classList?.contains('video-player-video-container');
        }
        return currentFsEl.classList?.contains('non-video-media-viewer');
    };

    const handlePlayLessonWithAutoplay = (lesson, shouldAutoplay = false) => {
        // Batalkan timer auto-next yang sedang aktif jika user beralih materi
        if (autoNextTimerRef.current) {
            clearInterval(autoNextTimerRef.current);
            autoNextTimerRef.current = null;
        }
        setAutoNextPrompt(null);

        const proceedPlay = () => {
            ensurePlayerVisible();
            setShowQuizResult(false);
            setSelectedQuiz(null);
            setSeekPosition(0);
            setVariantItem(lesson);

            // ✨ PHASE 16: FIX - Set autoplay sesuai parameter (true jika dari auto-next)
            setAutoplayVideo(shouldAutoplay);

            localStorage.setItem("lms_current_lesson", JSON.stringify({
                courseId: course?.course?.id,
                lessonId: lesson.variant_item_id,
                lessonData: lesson,
                savedAt: new Date().toISOString()
            }));
        };

        // Jika sedang dalam mode fullscreen pada elemen player anak (bukan documentElement),
        // aktifkan continuous restoration & bridge ke kontainer induk yang stabil SEBELUM unmount.
        // Jika sudah di document.documentElement, fullscreen tetap aktif secara seamless tanpa requestFullscreen ulang.
        const currentFsEl = document.fullscreenElement || document.webkitFullscreenElement;
        const wasInFullscreen = Boolean(currentFsEl);
        if (wasInFullscreen && currentFsEl !== document.documentElement) {
            shouldRestoreFullscreenRef.current = true;
            const bridgeTarget = videoPlayerContainerRef.current || document.documentElement;
            if (
                currentFsEl &&
                currentFsEl !== bridgeTarget &&
                currentFsEl !== document.documentElement
            ) {
                try {
                    const reqFs = bridgeTarget.requestFullscreen
                        ? bridgeTarget.requestFullscreen()
                        : (bridgeTarget.webkitRequestFullscreen ? bridgeTarget.webkitRequestFullscreen() : null);
                    if (reqFs && typeof reqFs.then === 'function') {
                        reqFs.then(() => {
                            proceedPlay();
                        }).catch(() => {
                            proceedPlay();
                        });
                        return;
                    }
                } catch (e) {
                    console.warn('Fullscreen bridge error in handlePlayLessonWithAutoplay:', e);
                }
            }
        }

        proceedPlay();
    };

    // ✨ Fullscreen Continuity: Pertahankan mode fullscreen saat berpindah antar materi pembelajaran atau kuis
    useEffect(() => {
        if (!shouldRestoreFullscreenRef.current) return;

        // 1. Jika berpindah ke Kuis (activeTab === 'quiz' atau selectedQuiz aktif)
        if (activeTab === 'quiz' || selectedQuiz) {
            let attempts = 0;
            let interval = null;
            let rafId = null;

            const tryRestoreQuizFullscreen = () => {
                attempts++;
                const currentFs = document.fullscreenElement || document.webkitFullscreenElement;
                if (!currentFs && attempts > 5) {
                    // Beri toleransi beberapa tick saat transisi elemen, batalkan jika memang sudah keluar fullscreen
                    shouldRestoreFullscreenRef.current = false;
                    if (interval) clearInterval(interval);
                    return true;
                }
                const target = document.documentElement;
                if (inlineQuizContainerRef.current && shouldRestoreFullscreenRef.current) {
                    if (currentFs === target) {
                        shouldRestoreFullscreenRef.current = false;
                        if (interval) clearInterval(interval);
                        return true;
                    }
                    shouldRestoreFullscreenRef.current = false;
                    if (interval) clearInterval(interval);
                    if (target.requestFullscreen) {
                        target.requestFullscreen().catch(() => { });
                    } else if (target.webkitRequestFullscreen) {
                        target.webkitRequestFullscreen();
                    }
                    return true;
                } else if (attempts >= 35) {
                    shouldRestoreFullscreenRef.current = false;
                    if (interval) clearInterval(interval);
                    return true;
                }
                return false;
            };

            rafId = requestAnimationFrame(() => {
                const done = tryRestoreQuizFullscreen();
                if (!done) {
                    interval = setInterval(tryRestoreQuizFullscreen, 80);
                }
            });

            return () => {
                if (rafId) cancelAnimationFrame(rafId);
                if (interval) clearInterval(interval);
            };
        }

        // 2. Jika berpindah ke Materi Pembelajaran (video, pdf, scorm, pptx)
        if (variantItem) {
            let attempts = 0;
            let interval = null;
            let rafId = null;

            const tryRestorePlayerFullscreen = () => {
                attempts++;
                const currentFs = document.fullscreenElement || document.webkitFullscreenElement;
                if (!currentFs && attempts > 5) {
                    // Beri toleransi beberapa tick saat transisi elemen, batalkan jika memang sudah keluar fullscreen
                    shouldRestoreFullscreenRef.current = false;
                    if (interval) clearInterval(interval);
                    return true;
                }
                const playerEl = videoPlayerContainerRef.current?.querySelector('.video-player-video-container') ||
                    videoPlayerContainerRef.current?.querySelector('.non-video-media-viewer') ||
                    videoPlayerContainerRef.current?.querySelector('.pdf-viewer-player-container') ||
                    videoPlayerContainerRef.current?.querySelector('.pptx-viewer-player') ||
                    videoPlayerContainerRef.current?.querySelector('.scorm-player-wrapper') ||
                    videoPlayerContainerRef.current?.querySelector('.open-assignment-player-box') ||
                    videoPlayerContainerRef.current;
                if (playerEl && shouldRestoreFullscreenRef.current) {
                    if (currentFs === playerEl) {
                        shouldRestoreFullscreenRef.current = false;
                        if (interval) clearInterval(interval);
                        return true;
                    }
                    if (playerEl.requestFullscreen) {
                        playerEl.requestFullscreen().then(() => {
                            shouldRestoreFullscreenRef.current = false;
                            if (interval) clearInterval(interval);
                        }).catch(() => { });
                    } else if (playerEl.webkitRequestFullscreen) {
                        playerEl.webkitRequestFullscreen();
                        shouldRestoreFullscreenRef.current = false;
                        if (interval) clearInterval(interval);
                    }
                    if (attempts >= 35) {
                        shouldRestoreFullscreenRef.current = false;
                        if (interval) clearInterval(interval);
                        return true;
                    }
                    return false;
                } else if (attempts >= 35) {
                    shouldRestoreFullscreenRef.current = false;
                    if (interval) clearInterval(interval);
                    return true;
                }
                return false;
            };

            rafId = requestAnimationFrame(() => {
                const done = tryRestorePlayerFullscreen();
                if (!done) {
                    interval = setInterval(tryRestorePlayerFullscreen, 80);
                }
            });

            return () => {
                if (rafId) cancelAnimationFrame(rafId);
                if (interval) clearInterval(interval);
            };
        }

        // 3. Jika berpindah ke Gamifikasi (activeTab === 'gamification' && selectedGame)
        if (activeTab === 'gamification' && selectedGame) {
            let attempts = 0;
            let interval = null;
            let rafId = null;

            const tryRestoreGameFullscreen = () => {
                attempts++;
                const currentFs = document.fullscreenElement || document.webkitFullscreenElement;
                if (!currentFs && attempts > 5) {
                    shouldRestoreFullscreenRef.current = false;
                    if (interval) clearInterval(interval);
                    return true;
                }
                const gameEl = document.querySelector('.game-player-arena-card');
                if (gameEl && shouldRestoreFullscreenRef.current) {
                    if (currentFs === gameEl) {
                        shouldRestoreFullscreenRef.current = false;
                        if (interval) clearInterval(interval);
                        return true;
                    }
                    if (gameEl.requestFullscreen) {
                        gameEl.requestFullscreen().then(() => {
                            shouldRestoreFullscreenRef.current = false;
                            if (interval) clearInterval(interval);
                        }).catch(() => { });
                    } else if (gameEl.webkitRequestFullscreen) {
                        gameEl.webkitRequestFullscreen();
                        shouldRestoreFullscreenRef.current = false;
                        if (interval) clearInterval(interval);
                    }
                    if (attempts >= 35) {
                        shouldRestoreFullscreenRef.current = false;
                        if (interval) clearInterval(interval);
                        return true;
                    }
                    return false;
                } else if (attempts >= 35) {
                    shouldRestoreFullscreenRef.current = false;
                    if (interval) clearInterval(interval);
                    return true;
                }
                return false;
            };

            rafId = requestAnimationFrame(() => {
                const done = tryRestoreGameFullscreen();
                if (!done) {
                    interval = setInterval(tryRestoreGameFullscreen, 80);
                }
            });

            return () => {
                if (rafId) cancelAnimationFrame(rafId);
                if (interval) clearInterval(interval);
            };
        }
    }, [variantItem?.variant_item_id, selectedQuiz?.quiz_id, selectedGame?.game_id, activeTab]);

    // Quick resume helper to jump straight to current pending lesson

    const handleQuickResumeLearning = useCallback(() => {

        if (variantItem && videoPlayerContainerRef.current) {

            videoPlayerContainerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });

            return;

        }

        if (course?.curriculum && Array.isArray(course.curriculum)) {

            for (const variant of course.curriculum) {

                for (const item of (variant.variant_items || [])) {

                    const isDone = course.completed_lesson?.some(

                        cl => cl.variant_item?.variant_item_id === item.variant_item_id

                    );

                    if (!isDone) {

                        handlePlayLessonWithAutoplay(item);

                        setTimeout(() => {

                            if (videoPlayerContainerRef.current) {

                                videoPlayerContainerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });

                            }

                        }, 120);

                        return;

                    }

                }

            }

            const firstLesson = course.curriculum[0]?.variant_items?.[0];

            if (firstLesson) {

                handlePlayLessonWithAutoplay(firstLesson);

                setTimeout(() => {

                    if (videoPlayerContainerRef.current) {

                        videoPlayerContainerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });

                    }

                }, 120);

            }

        }

    }, [course, variantItem]);



    // ✨ Pilar 3: Get current video playback time in seconds

    const getCurrentVideoTime = useCallback(() => {

        if (videoPlayerRef.current?.getCurrentTime) {

            const t = videoPlayerRef.current.getCurrentTime();

            if (typeof t === 'number' && !isNaN(t) && t >= 0) return t;

        }

        return currentVideoPlaybackTimeRef.current || 0;

    }, []);



    // ✨ Pilar 3: Video Timestamp Linking handler (with Sequential Progression & Multi-Format Protection)
    const handleJumpToVideoTimestamp = useCallback((targetVariantItemId, seconds) => {
        const secNum = Math.max(0, Math.floor(Number(seconds) || 0));

        // 1. Verifikasi Prasyarat Pre-test & Evaluasi Kuncian
        const flattened = [];
        if (course?.curriculum) {
            for (const variant of course.curriculum) {
                const items = variant.variant_items || variant.items || [];
                for (const it of items) {
                    flattened.push({
                        ...it,
                        sectionTitle: variant.title
                    });
                }
            }
        }

        // 2. Evaluasi Status Kuncian Sekuensial Kurikulum
        let targetLesson = null;
        let isLocked = false;
        let lockReason = '';

        if (targetVariantItemId) {
            const targetIdx = flattened.findIndex(it => it.variant_item_id === targetVariantItemId);
            if (targetIdx !== -1) {
                targetLesson = flattened[targetIdx];
                // Periksa apakah semua materi dan kuis sebelumnya sudah selesai / lulus
                for (let i = 0; i < targetIdx; i++) {
                    const prev = flattened[i];
                    let isDone = false;

                    if (prev.item_type === 'pre_test') {
                        isDone = Boolean(hasCompletedPretest);
                    } else if (prev.item_type === 'post_test') {
                        isDone = Boolean(hasCompletedPosttest);
                    } else {
                        const isQuiz = prev.item_type === 'quiz' || Boolean(prev.quiz_id) || Boolean(prev.quiz);
                        if (isQuiz) {
                            const qId = prev.quiz_id || (prev.quiz && typeof prev.quiz === 'object' ? prev.quiz.quiz_id : prev.quiz);
                            const matchedQuiz = (quizzes || []).find(q => q.quiz_id === qId || String(q.id) === String(qId)) || prev.quiz_detail;
                            isDone = Boolean(matchedQuiz?.is_passed || prev.is_completed);
                        } else {
                            isDone = Boolean(
                                prev.is_completed ||
                                course.completed_lesson?.some(cl => cl.variant_item?.variant_item_id === prev.variant_item_id)
                            );
                        }
                    }

                    if (!isDone) {
                        isLocked = true;
                        lockReason = prev.item_type === 'pre_test'
                            ? `Selesaikan Pre-test diagnostik terlebih dahulu.`
                            : prev.item_type === 'post_test'
                                ? `Selesaikan Post-test evaluasi akhir terlebih dahulu.`
                                : `Selesaikan ${prev.item_type === 'quiz' || Boolean(prev.quiz_id) ? 'kuis' : 'pembelajaran'} "${prev.title}" terlebih dahulu sebelum membuka materi ini.`;
                        break;
                    }
                }
            }
        }

        if (isLocked) {
            Toast().fire({
                icon: 'warning',
                title: 'Materi Masih Terkunci 🔒',
                text: lockReason,
                timer: 4500
            });
            return;
        }

        // If target lesson is already active
        if (variantItem && (!targetVariantItemId || variantItem.variant_item_id === targetVariantItemId)) {
            if (videoPlayerRef.current?.seekToPosition) {
                videoPlayerRef.current.seekToPosition(secNum);
            }
            if (videoPlayerContainerRef.current) {
                videoPlayerContainerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
            if (secNum > 0) {
                Toast().fire({
                    icon: 'info',
                    title: `Melompat ke menit ${formatTimestamp(secNum)}`,
                    timer: 1800,
                    showConfirmButton: false
                });
            }
            return;
        }

        // If target lesson is different or no lesson open, locate and play
        if (targetLesson) {
            handlePlayLessonWithAutoplay(targetLesson);
            if (secNum > 0) {
                setSeekPosition(secNum);
                setTimeout(() => {
                    if (videoPlayerRef.current?.seekToPosition) {
                        videoPlayerRef.current.seekToPosition(secNum);
                    }
                    if (videoPlayerContainerRef.current) {
                        videoPlayerContainerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }
                }, 350);
                Toast().fire({
                    icon: 'info',
                    title: `Membuka materi & melompat ke ${formatTimestamp(secNum)}`,
                    timer: 2200,
                    showConfirmButton: false
                });
            } else {
                setTimeout(() => {
                    if (videoPlayerContainerRef.current) {
                        videoPlayerContainerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    }
                }, 200);
                Toast().fire({
                    icon: 'info',
                    title: `Membuka materi: ${targetLesson.title}`,
                    timer: 1800,
                    showConfirmButton: false
                });
            }
        } else {
            // Fallback: seek current player if possible
            if (videoPlayerRef.current?.seekToPosition && secNum > 0) {
                videoPlayerRef.current.seekToPosition(secNum);
            }
            if (videoPlayerContainerRef.current) {
                videoPlayerContainerRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }
    }, [variantItem, course, pretestRequired, hasCompletedPretest, quizzes]);

    // ✨ Listener untuk Manta AI Contextual Video Timestamp Jumper
    useEffect(() => {
        const handleMantaJumpEvent = (e) => {
            const { variantItemId, seconds } = e.detail || {};
            if (seconds !== undefined && seconds !== null) {
                handleJumpToVideoTimestamp(variantItemId, seconds);
            }
        };
        window.addEventListener('manta_jump_to_video_timestamp', handleMantaJumpEvent);
        return () => {
            window.removeEventListener('manta_jump_to_video_timestamp', handleMantaJumpEvent);
        };
    }, [handleJumpToVideoTimestamp]);

    // ✨ Cek URL Search Params (?seek=xx&lesson=yy) saat dibuka dari tautan Manta AI
    useEffect(() => {
        if (!course) return;
        const searchParams = new URLSearchParams(window.location.search);
        const seekVal = searchParams.get('seek');
        const lessonVal = searchParams.get('lesson');
        if (seekVal !== null) {
            const parsedSec = parseInt(seekVal, 10);
            if (!isNaN(parsedSec)) {
                const timer = setTimeout(() => {
                    handleJumpToVideoTimestamp(lessonVal, parsedSec);
                    const cleanUrl = new URL(window.location.href);
                    cleanUrl.searchParams.delete('seek');
                    cleanUrl.searchParams.delete('lesson');
                    window.history.replaceState({}, '', cleanUrl.toString());
                }, 600);
                return () => clearTimeout(timer);
            }
        }
    }, [course, handleJumpToVideoTimestamp]);





    // ✨ PHASE 4.116: Load saved progress when video changes and notify user if resuming

    // ✨ PHASE 17.7: CRITICAL FIX - Move cleanup outside async function to properly reset isResuming flag

    useEffect(() => {

        // ✨ PHASE 4.118: Fixed - load progress as soon as variantItem is set (don't wait for course)

        if (!variantItem) {
            return;  // Wait for variantItem to be set
        }

        // ✨ Skip regular video progress tracking if this is a SCORM, H5P, Tugas Isian, PDF/document, or quiz item
        if (
            variantItem.item_type === 'open_assignment' ||
            variantItem.item_type === 'quiz' ||
            variantItem.file_type === 'open_assignment' ||
            variantItem.file_type === 'pdf' ||
            variantItem.file_type === 'document' ||
            variantItem.file_type === 'webpage' ||
            variantItem.file_type === 'image' ||
            variantItem.file_type === 'file' ||
            (variantItem.media_type && !['auto', 'video', 'audio'].includes(variantItem.media_type)) ||
            variantItem.file_type === 'quiz' ||
            variantItem.learning_module ||
            variantItem.learning_module_info ||
            variantItem.file_type === 'scorm' ||
            variantItem.file_type === 'h5p'
        ) {
            setSeekPosition(0);
            setIsResuming(false);
            isResumingRef.current = false;
            return;
        }



        // ✨ PHASE 17.8: Clear any OLD resume timer from previous effect run

        // This prevents cascading timers that keep isResuming=true

        if (resumeTimerRef.current) {

            console.log('[CourseDetail] 🎬 EFFECT RUN - Clearing OLD timer from previous effect', {

                variantItemId: variantItem?.variant_item_id,

                timestamp: new Date().toISOString()

            });

            clearTimeout(resumeTimerRef.current);

            resumeTimerRef.current = null;

        } else {

            console.log('[CourseDetail] 🎬 EFFECT RUN - First timer for lesson', {

                variantItemId: variantItem?.variant_item_id,

                timestamp: new Date().toISOString()

            });

        }



        // Reset seekPosition segera agar video baru tidak mewarisi posisi video sebelumnya
        // saat API progress masih dimuat.
        setSeekPosition(0);

        console.log('[CourseDetail] 🎬 Fetching progress for new lesson: ' + variantItem?.variant_item_id);



        // ✨ PHASE 17.7: Track timer outside async function so cleanup can properly clear it

        let resumeTimer = null;



        const loadAndResumeProgress = async () => {

            try {

                const itemId = variantItem.variant_item_id;

                const userId = UserData()?.user_id;



                if (!itemId || !userId) {

                    console.warn('[CourseDetail] Missing itemId or userId:', { itemId, userId });

                    // ✨ PHASE 39.2: Set to 0 if no data, not null (null causes seek effect to skip)

                    setSeekPosition(0);

                    return;

                }



                try {

                    const response = await apiInstance.get(`/student/video-progress/${userId}/${itemId}/`);



                    const progressData = response.data?.data || response.data;  // ✨ PHASE 4.117: Unwrap API response wrapper



                    // ✨ PHASE 11.185 + PHASE 17.1: FIXED - Parse Decimal strings and check if last_watched_position exists

                    // DRF serializes Decimal fields as strings, so we must convert before numeric comparison

                    // If student watched any portion of the video, restore from saved position

                    const lastWatchedPos = progressData && parseFloat(progressData.last_watched_position);

                    const progressPct = progressData && parseFloat(progressData.progress_percentage);



                    const hasValidPosition = lastWatchedPos && lastWatchedPos > 0;



                    const hasValidProgress = progressPct !== undefined &&

                        progressPct !== null &&

                        progressPct > 0 &&

                        progressPct < 99.8;



                    if (hasValidPosition && hasValidProgress) {

                        // ✨ PHASE 17.1: Use parsed numeric value, not the string from API

                        const resumePosition = lastWatchedPos;

                        const resumePercentage = progressPct;



                        console.log('[CourseDetail] 📍 RESUMING from:', { resumePosition, resumePercentage });



                        // ✨ PHASE 14: Set resume flag to prevent progress saves during seek

                        setIsResuming(true);

                        // ✨ PHASE 17.8: Also set ref for immediate effect

                        isResumingRef.current = true;



                        // ✨ PHASE 14: Set seek position as state for VideoPlayer to use when ready

                        setSeekPosition(resumePosition);



                        // ✨ PHASE 16: Autoplay disabled on resume for safety

                        // Better UX: Let user manually resume after seek completes

                        // This prevents jarring auto-play when continuing a paused video

                        // If auto-play on resume is desired, change to setAutoplayVideo(true)

                        setAutoplayVideo(false);



                        // ✨ PHASE 17.8: Create timer and store in BOTH local var and ref

                        const timerStartTime = Date.now();

                        resumeTimer = setTimeout(() => {

                            const elapsed = Date.now() - timerStartTime;

                            console.log('[CourseDetail] ✅ TIMEOUT FIRED - Resetting isResuming flag', {

                                itemId: itemId,

                                elapsedMs: elapsed,

                                timestamp: new Date().toISOString()

                            });

                            setIsResuming(false);

                            // ✨ PHASE 17.8: Also clear ref immediately

                            isResumingRef.current = false;

                        }, 1500);



                        // ✨ PHASE 17.8: Store in ref so it can be cleared if effect runs again

                        resumeTimerRef.current = resumeTimer;

                        console.log('[CourseDetail] ⏱️ NEW TIMER scheduled for ' + itemId, {

                            willFireAt: new Date(timerStartTime + 1500).toISOString(),

                            timestamp: new Date().toISOString()

                        });

                    } else {

                        // ✨ PHASE 4.128: Don't reset autoplay when no saved progress - keep it enabled so video can play on click

                        console.log('[CourseDetail] ℹ️ No saved progress found, isResuming stays FALSE');

                        setSeekPosition(0);  // ✨ PHASE 39.2: Start from beginning (0, not null)

                        setIsResuming(false);

                        // ✨ PHASE 17.8: Clear ref too

                        isResumingRef.current = false;

                        // Note: autoplayVideo remains true from handlePlayLessonWithAutoplay - we don't override it here

                    }

                } catch (apiError) {

                    // ✨ PHASE 14: Improved error handling for progress API

                    console.log('[CourseDetail] ❌ API Error loading progress:', apiError.message);

                    setSeekPosition(0);  // ✨ PHASE 39.2: Start from beginning on error (0, not null)

                    setIsResuming(false);

                    // ✨ PHASE 17.8: Clear ref too

                    isResumingRef.current = false;

                }

            } catch (error) {

                // ✨ PHASE 4.128: Don't reset autoplay on error - keep video playable even if progress load fails

                console.log('[CourseDetail] ❌ Error loading progress:', error.message);

                setSeekPosition(0);  // ✨ PHASE 39.2: Start from beginning on error (0, not null)

                setIsResuming(false);

                // ✨ PHASE 17.8: Clear ref too

                isResumingRef.current = false;

                // Note: autoplayVideo remains true from handlePlayLessonWithAutoplay - we don't override it here

            }

        };



        // Load progress immediately without delay - useEffect handles timing

        loadAndResumeProgress();



        // ✨ PHASE 17.7: CRITICAL FIX - Return cleanup function from useEffect (not from async function)

        // This ensures cleanup fires properly when effect re-runs or component unmounts

        return () => {

            if (resumeTimer) {

                console.log('[CourseDetail] 🧹 CLEANUP: Effect cleaning up - clearing timer');

                clearTimeout(resumeTimer);

            }

        };

    }, [variantItem?.variant_item_id]);  // ✨ PHASE 14: FIX - Only depend on variant_item_id, not the object or course

    // Removed: course?.course?.id (not used in effect), variantItem (redundant with variant_item_id)

    // Having both variant_item_id AND variantItem caused effect to re-run when course data refreshed

    // This created race conditions where seekPosition was set then cleared unpredictably



    // Reset initial auto-focus flag when enrollment ID changes
    useEffect(() => {
        initialFocusHandledRef.current = false;
        setQuizzesLoaded(false);
        setCertificateCheckCompleted(false);
    }, [param.enrollment_id]);

    // ✨ PHASE 4.146: Check if certificate exists and hide video player accordingly
    const checkCertificateExists = async () => {
        if (!course?.course?.course_id || !UserData()?.user_id) {
            setCertificateCheckCompleted(true);
            return;
        }

        setCertificateCheckLoading(true);
        try {
            const response = await apiInstance.get(
                `student/certificate-eligibility/${UserData()?.user_id}/${course?.course?.course_id}/`
            );

            if (response.data.certificate) {
                setExistingCertificate(response.data.certificate);
            } else {
                setExistingCertificate(null);
            }
        } catch (error) {
            // Silently fail - certificate not found or error getting eligibility
            setExistingCertificate(null);
        } finally {
            setCertificateCheckLoading(false);
            setCertificateCheckCompleted(true);
        }
    };



    // Fetch active certificate template config (cascading course vs system default)
    const certTargetCourseId = course?.course?.course_id || course?.course_id;
    const fetchCertificateTemplateConfig = useCallback(async () => {
        try {
            if (!certTargetCourseId) return null;
            const endpoint = `/certificate/template-config/?course_id=${certTargetCourseId}&_t=${Date.now()}`;
            const res = await apiInstance.get(endpoint);
            if (res.data) {
                setCertTemplateConfig(res.data);
                if (res.data.page_count !== 2) {
                    setCertActivePage(1);
                }
                return res.data;
            }
        } catch (e) {
            console.error("Failed to load course certificate template config:", e);
        }
        return null;
    }, [certTargetCourseId]);

    // ✨ PHASE 4.146: Check for existing certificate and template config when course loads
    useEffect(() => {
        if (certTargetCourseId) {
            checkCertificateExists();
            fetchCertificateTemplateConfig();
        }
    }, [certTargetCourseId, fetchCertificateTemplateConfig]);

    // Dynamic scale calculation for responsive certificate easel
    const updateCertDisplayScale = useCallback(() => {
        if (certDisplayStageRef.current) {
            const availableW = certDisplayStageRef.current.clientWidth - 32;
            const scale = Math.max(0.2, Math.min(0.95, +(availableW / 1414).toFixed(3)));
            setCertPreviewScale(scale);
        }
        if (certLightboxStageRef.current) {
            const availableW = certLightboxStageRef.current.clientWidth - 40;
            const availableH = certLightboxStageRef.current.clientHeight - 40;
            const scaleX = availableW / 1414;
            const scaleY = availableH / 1000;
            const scale = Math.max(0.25, Math.min(1.15, +Math.min(scaleX, scaleY).toFixed(3)));
            setCertLightboxScale(scale);
        }
    }, []);

    useEffect(() => {
        updateCertDisplayScale();
        const handleResize = () => updateCertDisplayScale();
        window.addEventListener('resize', handleResize);
        const timer = setTimeout(updateCertDisplayScale, 200);
        return () => {
            window.removeEventListener('resize', handleResize);
            clearTimeout(timer);
        };
    }, [updateCertDisplayScale, activeTab, existingCertificate, isCertFullscreen, certActivePage]);

    const handleDownloadCertFromDisplay = async () => {
        if (!existingCertificate || !course?.course?.course_id) return;
        const courseId = course?.course?.course_id;
        const userId = UserData()?.user_id;
        const isMultiPage = certTemplateConfig?.page_count === 2;

        let page1Url = existingCertificate.image_file_url;
        let page2Url = null;

        // If multi-page or if staging refs are available, generate crisp canvas captures
        if (isMultiPage && certPage1StagingRef.current && certPage2StagingRef.current) {
            Toast().fire({
                icon: 'info',
                title: 'Menyiapkan Berkas Sertifikat...',
                text: 'Memproses dokumen 2 halaman (Sertifikat & Transkrip Materi)...'
            });

            try {
                const canvas1 = await html2canvas(certPage1StagingRef.current, {
                    scale: 1,
                    useCORS: true,
                    backgroundColor: '#ffffff',
                    logging: false
                });
                const canvas2 = await html2canvas(certPage2StagingRef.current, {
                    scale: 1,
                    useCORS: true,
                    backgroundColor: '#ffffff',
                    logging: false
                });
                page1Url = canvas1.toDataURL('image/png');
                page2Url = canvas2.toDataURL('image/png');
            } catch (err) {
                console.error("Error capturing certificate pages:", err);
            }
        }

        await promptCertificateDownload({
            imageUrl: page1Url,
            imageUrls: page2Url ? [page1Url, page2Url] : (page1Url ? [page1Url] : null),
            pageCount: isMultiPage ? 2 : 1,
            courseId,
            userId,
            certificateId: existingCertificate.formatted_certificate_id || existingCertificate.certificate_id,
            courseTitle: course?.course?.title || "Kursus",
            targetElement: document.querySelector('.cert-lightbox-container') || document.body
        });
    };

    const handleCopyCertId = (id) => {
        if (!id) return;
        navigator.clipboard.writeText(id).then(() => {
            Toast().fire({
                icon: 'success',
                title: 'Nomor Sertifikat Tersalin!',
                text: id,
                timer: 1600
            });
        });
    };

    const formatDate = (date) => {
        if (!date) return '-';
        return moment(date).format('DD MMMM YYYY');
    };



    // Notes management

    const [noteShow, setNoteShow] = useState(false);

    const [createNote, setCreateNote] = useState({ title: "", note: "", color: "#f39c12" });

    const [selectedNote, setSelectedNote] = useState(null);

    const [selectedNoteColor, setSelectedNoteColor] = useState("#f39c12");



    // Reviews management

    const [createReview, setCreateReview] = useState({ rating: 1, review: "" });

    const [studentReview, setStudentReview] = useState([]);

    const [isEditingReview, setIsEditingReview] = useState(false);



    const [courseId, setCourseId] = useState(null);



    const lastElementRef = useRef();

    const quizTimerRef = useRef(null);
    const [quizViolations, setQuizViolations] = useState(0);
    const quizViolationsRef = useRef(0);
    const isSubmittingQuizRef = useRef(false);

    const saveCounterRef = useRef(0);

    const currentQuizStateRef = useRef({

        answers: {},

        questionIndex: 0,

        startTime: null

    });



    const handleNoteChange = (event) => {

        setCreateNote({

            ...createNote,

            [event.target.name]: event.target.value,

        });

    };



    const handleNoteClose = () => {

        setNoteShow(false);

        setSelectedNote(null);

        setCreateNote({ title: "", note: "", color: "#f39c12" });

        setSelectedNoteColor("#f39c12");

        setCurrentNoteVariantContext(null);  // ✨ PHASE 11.160: Reset lesson context on close

    };



    const handleNoteShow = (note) => {

        setNoteShow(true);

        setSelectedNote(note);

        if (note) {

            // Load existing note data for editing

            setCreateNote({

                title: note.title || "",

                note: note.note || "",

                color: note.color || "#f39c12"

            });

            setSelectedNoteColor(note.color || "#f39c12");

            // ✨ PHASE 11.160: Load existing lesson context if available

            if (note.variant_item) {

                setCurrentNoteVariantContext({

                    variant_item_id: note.variant_item?.variant_item_id,

                    title: note.variant_item?.title,

                    variant_id: note.variant?.variant_id,

                    variant_title: note.variant?.title

                });

            } else {

                setCurrentNoteVariantContext(null);

            }

        } else {

            // Reset for new note

            setCreateNote({ title: "", note: "", color: "#f39c12" });

            setSelectedNoteColor("#f39c12");

            setCurrentNoteVariantContext(null);

        }

    };



    // ✨ PHASE 7.25: Start polling for live updates when Diskusi tab is opened (not just detail view)

    useEffect(() => {

        if (activeTab === 'discussions') {

            // Lazy-load paginated Q&A when Diskusi tab is opened
            if (courseId && fetchForumQuestionsRef.current) {
                fetchForumQuestionsRef.current(1, false);
            }

            // Start polling for the entire list view, not just individual conversations

            startForumPolling(null);  // null = polling for list view

        } else {

            // Stop polling when leaving Diskusi tab

            if (forumPollingIntervalRef.current) {



                clearInterval(forumPollingIntervalRef.current);

                forumPollingIntervalRef.current = null;

            }

        }



        // Cleanup: stop polling when component unmounts or tab changes

        return () => {

            if (forumPollingIntervalRef.current && activeTab !== 'discussions') {

                clearInterval(forumPollingIntervalRef.current);

                forumPollingIntervalRef.current = null;

            }

        };

    }, [activeTab, courseId]);  // ✨ Re-trigger immediate Q&A load once courseId resolves



    const handleConversationClose = () => {

        // ✨ PHASE 7.10: Close inline forum view instead of modal

        setOpenedQuestionId(null);

        setSelectedConversation(null);



        // ✨ PHASE 7.23: Clear polling when closing forum (but keep running if still on Diskusi tab)

        // Don't clear polling here - let the tab change handler manage it



        // Clear likes state when closing conversation

        setUserLikedQuestions(new Set());

        setUserLikedMessages(new Set());

    };



    // ✨ PHASE 7.23+: Populate user's likes when viewing conversation - Fixed to use user_liked field

    const populateUserLikes = useCallback((conversation) => {

        if (!conversation) return;



        const userId = UserData()?.user_id;

        if (!userId) return;



        try {

            // ✨ FIX: Check if current user likes the question using user_liked boolean field

            const likedQuestionIds = new Set();

            if (conversation.user_liked) {

                likedQuestionIds.add(conversation.qa_id);

            }

            setUserLikedQuestions(likedQuestionIds);



            // ✨ FIX: Check if current user likes each message using msg.user_liked field

            const likedMessageIds = new Set();

            if (conversation.messages && Array.isArray(conversation.messages)) {

                conversation.messages.forEach(msg => {

                    if (msg.user_liked) {

                        likedMessageIds.add(msg.id);

                    }

                });

            }

            setUserLikedMessages(likedMessageIds);



            console.log("[populateUserLikes] ✅ User likes populated:", {

                likedQuestions: Array.from(likedQuestionIds),

                likedMessages: Array.from(likedMessageIds),

                question_user_liked: conversation.user_liked,

                messages_count: conversation.messages?.length

            });

        } catch (error) {

            console.log("[populateUserLikes] Could not determine user likes:", error);

            // Continue without likes state - not critical

        }

    }, []);



    // ✨ PHASE 7.24: Refs to hold current implementations of fetch functions (defined later in component)

    const fetchCourseDetailRef = useRef(null);

    const fetchForumQuestionsRef = useRef(null);

    const fetchQAReportsRef = useRef(null);



    // ✨ PHASE 7.23+PHASE 7.24: Set up polling for live forum updates

    const startForumPolling = useCallback((qaId) => {

        // Clear existing polling

        if (forumPollingIntervalRef.current) {

            clearInterval(forumPollingIntervalRef.current);

        }



        // Poll every 5 seconds using lightweight Q&A endpoint (avoids re-fetching full course payload)

        forumPollingIntervalRef.current = setInterval(async () => {

            try {

                if (fetchForumQuestionsRef.current) {

                    await fetchForumQuestionsRef.current();

                } else if (fetchCourseDetailRef.current) {

                    await fetchCourseDetailRef.current(true);  // true = prevent loading state to avoid UI flash

                }

                if (fetchQAReportsRef.current) {

                    await fetchQAReportsRef.current();

                }

            } catch (error) {

                // Silently fail - polling is best-effort

            }

        }, 5000);  // Poll every 5 seconds

    }, []);  // ✨ PHASE 7.24: No dependencies needed - uses refs to call functions



    // ✨ PHASE 7.24: Clean up forum polling interval on component unmount

    useEffect(() => {

        return () => {

            if (forumPollingIntervalRef.current) {

                clearInterval(forumPollingIntervalRef.current);

                forumPollingIntervalRef.current = null;

            }

        };

    }, []);



    // ✨ PHASE 7.24: Update refs after render so polling always calls latest implementations

    useEffect(() => {

        fetchCourseDetailRef.current = fetchCourseDetail;

        fetchForumQuestionsRef.current = fetchForumQuestionsOnly;

        fetchQAReportsRef.current = fetchQAReports;

    });  // No dependencies - runs after every render to keep refs fresh



    const handleConversationShow = (conversation) => {

        // ✨ PHASE 7.10: Show inline forum view instead of modal

        setOpenedQuestionId(conversation?.qa_id);

        setSelectedConversation(conversation);



        // ✨ PHASE 7.23: Populate user's likes and set up live polling

        populateUserLikes(conversation);

        startForumPolling(conversation?.qa_id);



        // ✨ DEBUG: Log selectedConversation details

        console.log("[handleConversationShow] 📌 === CONVERSATION OPENED ===");

        console.log("  - qa_id:", conversation?.qa_id);

        console.log("  - title:", conversation?.title);

        console.log("  - Full conversation object:", conversation);

        console.log("  - messages array:", conversation?.messages);

        console.log("  - messages count:", conversation?.messages?.length);

        if (conversation?.messages?.length > 0) {

            conversation.messages.forEach((msg, idx) => {

                console.log(`  - Message ${idx}:`, {

                    user_id: msg.user_id,

                    profile: msg.profile,

                    profile_user_id: msg.profile?.user_id,

                    message_text: msg.message?.substring(0, 50)

                });

            });

        }



        // Scroll to top of discussions tab

        setTimeout(() => {

            const discussionsTab = document.getElementById('discussions');

            if (discussionsTab) {

                discussionsTab.scrollIntoView({ behavior: 'smooth' });

            }

        }, 100);

    };



    const handleQuestionClose = () => {

        setAddQuestionShow(false);

        setAttachedTimestamp(null);

        setQuestionPreviewMode(false);

        setQuestionAttachment(null);

        setIsCompressingQuestionAttachment(false);

    };

    const handleQuestionShow = () => {

        setAddQuestionShow(true);

        // Pre-capture active video playback timestamp if available

        const curTime = Math.floor(getCurrentVideoTime());

        if (curTime > 0 && variantItem) {

            setAttachedTimestamp(curTime);

        }

    };



    // ✨ PHASE 7.12: Sync state refs when state changes

    useEffect(() => {

        modalPositionRef.current = modalPosition;

        modalSizeRef.current = modalSize;

        isDraggingRef.current = isDragging;

        isResizingRef.current = isResizing;

    }, [modalPosition, modalSize, isDragging, isResizing]);



    // ✨ PHASE 11.159 FIX: Sync notes modal refs when state changes

    useEffect(() => {

        noteModalPositionRef.current = noteModalPosition;

        noteModalSizeRef.current = noteModalSize;

        isNoteDraggingRef.current = isNoteDragging;

        isNoteResizingRef.current = isNoteResizing;

    }, [noteModalPosition, noteModalSize, isNoteDragging, isNoteResizing]);



    // ✨ PHASE 11.161: Sync note detail modal refs when state changes

    useEffect(() => {

        noteDetailModalPositionRef.current = noteDetailModalPosition;

        noteDetailModalSizeRef.current = noteDetailModalSize;

        isNoteDetailDraggingRef.current = isNoteDetailDragging;

        isNoteDetailResizingRef.current = isNoteDetailResizing;

    }, [noteDetailModalPosition, noteDetailModalSize, isNoteDetailDragging, isNoteDetailResizing]);



    // ✨ PHASE 7.12: Modal Drag and Resize Functionality with fixed positioning

    useEffect(() => {

        if (!addQuestionShow) return;



        const modalDialog = document.querySelector('.create-question-modal .modal-dialog');

        const header = modalDialog?.querySelector('.modal-header-modern');

        const resizeHandle = document.querySelector('.modal-resize-handle');



        if (!modalDialog || !header) return;



        // Apply initial position

        const applyPosition = (dialog, pos, size) => {

            if (!dialog) return;

            dialog.style.position = 'fixed';

            dialog.style.left = `${pos.x}px`;

            dialog.style.top = `${pos.y}px`;

            dialog.style.width = `${size.width}px`;

            dialog.style.height = `${size.height}px`;  /* ✨ PHASE 7.13: Use height instead of minHeight */

            dialog.style.zIndex = '1050';

        };



        // \u2728 PHASE 7.13: Update resize handle position - use top/left for fixed positioning

        const updateResizeHandle = (handle, pos, size) => {

            if (!handle) return;

            handle.style.position = 'fixed';

            // Position at bottom-right corner of modal (offset by 15px for diamond shape)

            handle.style.top = `${pos.y + size.height - 20}px`;

            handle.style.left = `${pos.x + size.width - 20}px`;

            handle.style.zIndex = '1051';

        };



        applyPosition(modalDialog, modalPositionRef.current, modalSizeRef.current);

        updateResizeHandle(resizeHandle, modalPositionRef.current, modalSizeRef.current);



        // Handle drag on header

        const handleHeaderMouseDown = (e) => {

            if (e.target.closest('.btn-close-modern')) return;

            e.preventDefault();

            isDraggingRef.current = true;

            setIsDragging(true);

            dragStartPos.current = {

                x: e.clientX,

                y: e.clientY,

                modalX: modalPositionRef.current.x,

                modalY: modalPositionRef.current.y,

                modalWidth: modalSizeRef.current.width,

                modalHeight: modalSizeRef.current.height

            };

        };



        // Handle resize on resize handle

        const handleResizeMouseDown = (e) => {

            e.preventDefault();

            e.stopPropagation();

            isResizingRef.current = true;

            setIsResizing(true);

            dragStartPos.current = {

                x: e.clientX,

                y: e.clientY,

                modalX: modalPositionRef.current.x,

                modalY: modalPositionRef.current.y,

                modalWidth: modalSizeRef.current.width,

                modalHeight: modalSizeRef.current.height

            };

        };



        const handleMouseMove = (e) => {

            // Use refs to avoid closure issues

            if (isDraggingRef.current) {

                const deltaX = e.clientX - dragStartPos.current.x;

                const deltaY = e.clientY - dragStartPos.current.y;



                const newX = dragStartPos.current.modalX + deltaX;

                const newY = dragStartPos.current.modalY + deltaY;



                // Constrain to viewport

                const constrainedX = Math.max(0, Math.min(newX, window.innerWidth - modalSizeRef.current.width));

                const constrainedY = Math.max(0, newY);



                // Update state for React to track

                setModalPosition({

                    x: constrainedX,

                    y: constrainedY

                });



                // Update DOM immediately without waiting for state

                modalDialog.style.left = `${constrainedX}px`;

                modalDialog.style.top = `${constrainedY}px`;



                // Update resize handle position

                updateResizeHandle(resizeHandle,

                    { x: constrainedX, y: constrainedY },

                    modalSizeRef.current

                );

            } else if (isResizingRef.current) {

                const deltaX = e.clientX - dragStartPos.current.x;

                const deltaY = e.clientY - dragStartPos.current.y;



                const newWidth = Math.max(400, dragStartPos.current.modalWidth + deltaX);

                const newHeight = Math.max(300, dragStartPos.current.modalHeight + deltaY);



                // Update state for React to track

                setModalSize({

                    width: newWidth,

                    height: newHeight

                });



                // Update DOM immediately without waiting for state

                modalDialog.style.width = `${newWidth}px`;

                modalDialog.style.height = `${newHeight}px`;  /* ✨ PHASE 7.13: Use height instead of minHeight for resize */



                // Update resize handle position

                updateResizeHandle(resizeHandle,

                    modalPositionRef.current,

                    { width: newWidth, height: newHeight }

                );

            }

        };



        const handleMouseUp = () => {

            isDraggingRef.current = false;

            isResizingRef.current = false;

            setIsDragging(false);

            setIsResizing(false);

        };



        header.addEventListener('mousedown', handleHeaderMouseDown);

        if (resizeHandle) resizeHandle.addEventListener('mousedown', handleResizeMouseDown);

        document.addEventListener('mousemove', handleMouseMove);

        document.addEventListener('mouseup', handleMouseUp);



        return () => {

            header.removeEventListener('mousedown', handleHeaderMouseDown);

            if (resizeHandle) resizeHandle.removeEventListener('mousedown', handleResizeMouseDown);

            document.removeEventListener('mousemove', handleMouseMove);

            document.removeEventListener('mouseup', handleMouseUp);

        };

    }, [addQuestionShow]);



    // ✨ PHASE 11.159 FIX: Notes Modal Drag and Resize Functionality - Same as question modal

    useEffect(() => {

        if (!noteShow) return;



        const noteModalDialog = document.querySelector('.add-note-modal .modal-dialog');

        const noteHeader = noteModalDialog?.querySelector('.note-modal-header-draggable');

        const resizeHandle = document.querySelector('.add-note-modal .modal-resize-handle');



        if (!noteModalDialog || !noteHeader) return;



        // Apply initial position

        const applyNotePosition = (dialog, pos, size) => {

            if (!dialog) return;

            dialog.style.position = 'fixed';

            dialog.style.left = `${pos.x}px`;

            dialog.style.top = `${pos.y}px`;

            dialog.style.width = `${size.width}px`;

            dialog.style.height = `${size.height}px`;

            dialog.style.zIndex = '1050';

        };



        // ✨ PHASE 11.160+: Update resize handle position - use top/left for fixed positioning

        const updateNoteResizeHandle = (handle, pos, size) => {

            if (!handle) return;

            handle.style.position = 'fixed';

            // Position at bottom-right corner of modal (offset by 15px for diamond shape)

            handle.style.top = `${pos.y + size.height - 20}px`;

            handle.style.left = `${pos.x + size.width - 20}px`;

            handle.style.zIndex = '1051';

        };



        applyNotePosition(noteModalDialog, noteModalPositionRef.current, noteModalSizeRef.current);

        updateNoteResizeHandle(resizeHandle, noteModalPositionRef.current, noteModalSizeRef.current);



        // Handle drag on header

        const handleNoteHeaderMouseDown = (e) => {

            if (e.target.closest('.btn-close-modern') || e.target.closest('button')) return;

            e.preventDefault();

            isNoteDraggingRef.current = true;

            setIsNoteDragging(true);

            noteDragStartPos.current = {

                x: e.clientX,

                y: e.clientY,

                modalX: noteModalPositionRef.current.x,

                modalY: noteModalPositionRef.current.y,

                modalWidth: noteModalSizeRef.current.width,

                modalHeight: noteModalSizeRef.current.height

            };

        };



        // Handle resize on resize handle

        const handleNoteResizeMouseDown = (e) => {

            e.preventDefault();

            e.stopPropagation();

            isNoteResizingRef.current = true;

            setIsNoteResizing(true);

            noteDragStartPos.current = {

                x: e.clientX,

                y: e.clientY,

                modalX: noteModalPositionRef.current.x,

                modalY: noteModalPositionRef.current.y,

                modalWidth: noteModalSizeRef.current.width,

                modalHeight: noteModalSizeRef.current.height

            };

        };



        const handleNoteMouseMove = (e) => {

            if (isNoteDraggingRef.current) {

                const deltaX = e.clientX - noteDragStartPos.current.x;

                const deltaY = e.clientY - noteDragStartPos.current.y;



                const newX = noteDragStartPos.current.modalX + deltaX;

                const newY = noteDragStartPos.current.modalY + deltaY;



                // Constrain to viewport

                const constrainedX = Math.max(0, Math.min(newX, window.innerWidth - noteModalSizeRef.current.width));

                const constrainedY = Math.max(0, newY);



                // Update state for React to track

                setNoteModalPosition({

                    x: constrainedX,

                    y: constrainedY

                });



                // Update DOM immediately without waiting for state

                noteModalDialog.style.left = `${constrainedX}px`;

                noteModalDialog.style.top = `${constrainedY}px`;



                // Update resize handle position

                updateNoteResizeHandle(resizeHandle,

                    { x: constrainedX, y: constrainedY },

                    noteModalSizeRef.current

                );

            } else if (isNoteResizingRef.current) {

                const deltaX = e.clientX - noteDragStartPos.current.x;

                const deltaY = e.clientY - noteDragStartPos.current.y;



                const newWidth = Math.max(400, noteDragStartPos.current.modalWidth + deltaX);

                const newHeight = Math.max(300, noteDragStartPos.current.modalHeight + deltaY);



                // Update state for React to track

                setNoteModalSize({

                    width: newWidth,

                    height: newHeight

                });



                // Update DOM immediately without waiting for state

                noteModalDialog.style.width = `${newWidth}px`;

                noteModalDialog.style.height = `${newHeight}px`;



                // Update resize handle position

                updateNoteResizeHandle(resizeHandle,

                    noteModalPositionRef.current,

                    { width: newWidth, height: newHeight }

                );

            }

        };



        const handleNoteMouseUp = () => {

            isNoteDraggingRef.current = false;

            isNoteResizingRef.current = false;

            setIsNoteDragging(false);

            setIsNoteResizing(false);

        };



        noteHeader.addEventListener('mousedown', handleNoteHeaderMouseDown);

        if (resizeHandle) resizeHandle.addEventListener('mousedown', handleNoteResizeMouseDown);

        document.addEventListener('mousemove', handleNoteMouseMove);

        document.addEventListener('mouseup', handleNoteMouseUp);



        return () => {

            noteHeader.removeEventListener('mousedown', handleNoteHeaderMouseDown);

            if (resizeHandle) resizeHandle.removeEventListener('mousedown', handleNoteResizeMouseDown);

            document.removeEventListener('mousemove', handleNoteMouseMove);

            document.removeEventListener('mouseup', handleNoteMouseUp);

        };

    }, [noteShow]);





    // Quiz handlers

    const handleQuizClose = () => {

        if (!shouldRestoreFullscreenRef.current) {
            if (document.fullscreenElement || document.webkitFullscreenElement) {
                exitAllFullscreen();
            }
        }

        setQuizShow(false);

        setSelectedQuiz(null);

        setCurrentQuestionIndex(0);

        setQuizAnswers({});

        setTimeRemaining(60);

        setIsQuizActive(false);

        setQuizStartTime(null);

        setShowQuizResult(false);

        setQuizResult(null);

        setIsTimeExpired(false);



        // Clear timer if active

        if (quizTimerRef.current) {

            clearInterval(quizTimerRef.current);

            quizTimerRef.current = null;

        }

        if (activeTab === 'quiz') {
            setActiveTab('notes');
        }

    };



    const handleReturnToLessons = () => {

        handleQuizClose();

        setActiveTab('notes');

        const notesTabBtn = document.querySelector('#notes-tab');

        if (notesTabBtn && window.bootstrap?.Tab) {

            window.bootstrap.Tab.getOrCreateInstance(notesTabBtn).show();

        }

    };

    const ensurePlayerVisible = useCallback(() => {
        let switched = false;
        if (activeTab === 'quiz') {
            const currentFsEl = document.fullscreenElement || document.webkitFullscreenElement;
            const isUnifiedFullscreen = currentFsEl === document.documentElement;
            if (!shouldRestoreFullscreenRef.current && !isUnifiedFullscreen) {
                handleQuizClose();
            } else {
                setQuizShow(false);
                setSelectedQuiz(null);
                setCurrentQuestionIndex(0);
                setQuizAnswers({});
                setTimeRemaining(60);
                setIsQuizActive(false);
                setQuizStartTime(null);
                setShowQuizResult(false);
                setQuizResult(null);
                setIsTimeExpired(false);
                if (quizTimerRef.current) {
                    clearInterval(quizTimerRef.current);
                    quizTimerRef.current = null;
                }
            }
            switched = true;
        }
        if (selectedGame) {
            setSelectedGame(null);
            switched = true;
        }
        if (activeTab === 'certificate' || activeTab === 'review' || activeTab === 'gamification' || activeTab === 'quiz') {
            setActiveTab('notes');
            const notesTabBtn = document.querySelector('#notes-tab');
            if (notesTabBtn && window.bootstrap?.Tab) {
                window.bootstrap.Tab.getOrCreateInstance(notesTabBtn).show();
            }
            switched = true;
        }
        scheduleScrollToPlayer(() => videoPlayerContainerRef.current, 60, 120);
        return switched;
    }, [activeTab, selectedGame, scheduleScrollToPlayer]);



    const handleQuizShow = async (quiz) => {
        // Batalkan timer auto-next yang sedang aktif jika user beralih kuis/materi
        if (autoNextTimerRef.current) {
            clearInterval(autoNextTimerRef.current);
            autoNextTimerRef.current = null;
        }
        setAutoNextPrompt(null);

        const currentFsEl = document.fullscreenElement || document.webkitFullscreenElement;
        const wasInFullscreen = Boolean(currentFsEl);
        const isAlreadyInQuizFullscreen = Boolean(wasInFullscreen && inlineQuizContainerRef.current && (
            currentFsEl === inlineQuizContainerRef.current ||
            inlineQuizContainerRef.current.contains(currentFsEl)
        ));

        if (wasInFullscreen && currentFsEl !== document.documentElement) {
            shouldRestoreFullscreenRef.current = true;
            // Hanya bridge ke documentElement jika BELUM di dalam inlineQuizContainerRef
            // (misalnya saat berpindah dari video/pdf ke kuis)
            if (!isAlreadyInQuizFullscreen) {
                try {
                    if (document.documentElement.requestFullscreen) {
                        document.documentElement.requestFullscreen().catch(() => { });
                    } else if (document.documentElement.webkitRequestFullscreen) {
                        document.documentElement.webkitRequestFullscreen();
                    }
                } catch (e) {
                    console.warn('Fullscreen bridge error:', e);
                }
            }
        }

        // ✨ Segera aktifkan tab kuis dan pasang state kuis sementara secara sinkron
        // agar React langsung me-mount kontainer kuis (inlineQuizContainerRef)
        // selagi gestur klik pengguna (User Activation) masih aktif dan segar!
        setSelectedQuiz(prev => ({
            ...(prev && String(prev.quiz_id) === String(quiz.quiz_id) ? prev : {}),
            ...quiz,
            current_mode: quiz.current_mode || (prev && String(prev.quiz_id) === String(quiz.quiz_id) ? prev.current_mode : undefined),
            isLoadingQuestions: true
        }));
        setQuizShow(true);
        setActiveTab('quiz');
        setShowQuizResult(false);
        setQuizResult(null);
        setIsQuizActive(false);
        setCurrentQuestionIndex(0);
        setQuizAnswers({});

        try {
            // Fetch full quiz details with questions and choices
            const response = await apiInstance.get(`student/quiz-detail/${UserData()?.user_id}/${quiz.quiz_id}/`);
            const fullQuizData = response.data;



            // Preserve attempt info from the quiz list

            const quizWithAttemptInfo = {
                ...fullQuizData,
                current_mode: quiz.current_mode || fullQuizData.current_mode,
                can_attempt: fullQuizData.can_attempt !== undefined ? fullQuizData.can_attempt : (quiz.can_attempt !== undefined ? quiz.can_attempt : true),
                today_attempts: fullQuizData.today_attempts !== undefined ? fullQuizData.today_attempts : (quiz.today_attempts || 0),
                attempts_count: fullQuizData.attempts_count !== undefined ? fullQuizData.attempts_count : (quiz.attempts_count || 0),
                best_score: fullQuizData.best_score !== undefined ? fullQuizData.best_score : (quiz.best_score || 0),
                last_score: fullQuizData.last_score !== undefined ? fullQuizData.last_score : quiz.last_score,
                points_earned: fullQuizData.points_earned !== undefined ? fullQuizData.points_earned : (quiz.points_earned !== undefined ? quiz.points_earned : quiz.best_points_earned),
                best_points_earned: fullQuizData.best_points_earned !== undefined ? fullQuizData.best_points_earned : (quiz.best_points_earned !== undefined ? quiz.best_points_earned : quiz.points_earned),
                last_points_earned: fullQuizData.last_points_earned !== undefined ? fullQuizData.last_points_earned : quiz.last_points_earned,
                max_possible_points: fullQuizData.max_possible_points !== undefined ? fullQuizData.max_possible_points : quiz.max_possible_points,
                scoring_mode: fullQuizData.scoring_mode || quiz.scoring_mode || 'standard',
                is_passed: fullQuizData.is_passed !== undefined ? fullQuizData.is_passed : Boolean(quiz.is_passed),
                last_is_passed: fullQuizData.last_is_passed !== undefined ? fullQuizData.last_is_passed : Boolean(quiz.last_is_passed),
                isLoadingQuestions: false
            };



            setSelectedQuiz(quizWithAttemptInfo);

            setQuizShow(true);

            setActiveTab('quiz');

            setCurrentQuestionIndex(0);

            setQuizAnswers({});

            setTimeRemaining(60);

            setShowQuizResult(false);

            setQuizResult(null);

            setIsQuizActive(false);
            setMarkedQuestions([]);
            markedQuestionsRef.current = [];



            // ✨ PHASE 11.168: Scroll to inline quiz container when quiz is opened (only if outside viewport)
            scheduleScrollToPlayer(() => inlineQuizContainerRef.current, 100, 120);

        } catch (error) {

            Toast().fire({

                icon: "error",

                title: "Gagal memuat detail kuis"

            });

        }

    };

    // =========================================================================
    // ✨ AUTO-NEXT LOGIC (Player Column & Sidebar Focus)
    // Otomatis menanyakan & melanjutkan ke pelajaran / kuis / post-test berikutnya setelah selesai
    // =========================================================================

    // Temukan item berikutnya di urutan kurikulum (lessons, quizzes, pre-test, post-test)
    const findNextCurriculumItem = useCallback((currentVariantItemId = null, currentQuizId = null, isCurrentPreTest = false, isCurrentPostTest = false) => {
        const flatItems = [];
        if (course?.curriculum && Array.isArray(course.curriculum)) {
            course.curriculum.forEach((sec, sIdx) => {
                const items = sec.variant_items || sec.items || [];
                items.forEach((it, lIdx) => {
                    const isPreTest = it.item_type === 'pre_test';
                    const isPostTest = it.item_type === 'post_test';
                    const isQuizItem = isPreTest || isPostTest || it.item_type === 'quiz' || Boolean(it.quiz_id) || Boolean(it.quiz);
                    flatItems.push({
                        variant_item_id: it.variant_item_id,
                        id: it.id,
                        isQuiz: isQuizItem,
                        isPreTest,
                        isPostTest,
                        quiz_id: it.quiz_id || (it.quiz && typeof it.quiz === 'object' ? it.quiz.quiz_id : (typeof it.quiz === 'string' ? it.quiz : null)),
                        sectionIndex: sIdx,
                        lessonIndex: lIdx,
                        title: it.title,
                        sectionTitle: sec.title,
                        file_type: it.file_type,
                        raw: isPreTest && prePostQuiz ? { ...prePostQuiz, current_mode: 'pre_test' } : isPostTest && prePostQuiz ? { ...prePostQuiz, current_mode: 'post_test' } : it
                    });
                });
            });
        }

        const buildCompletionTarget = () => {
            if (!hasCompletedEvaluation) {
                return {
                    isKirkpatrickEvaluation: true,
                    isCertificate: true,
                    title: "Evaluasi Pelatihan (Kirkpatrick Level 1)",
                    sectionTitle: "Prasyarat Wajib Sebelum Penerbitan Sertifikat",
                    file_type: "evaluation"
                };
            }
            return {
                isCertificate: true,
                title: "Penerbitan Sertifikat Kelulusan Resmi",
                sectionTitle: "Sertifikat Kelulusan & Ulasan Kursus",
                file_type: "certificate"
            };
        };

        // KASUS 1: Jika yang selesai adalah PRE-TEST -> Arahkan ke item berikutnya di kurikulum
        if (isCurrentPreTest) {
            const preTestIndex = flatItems.findIndex(it => it.isPreTest);
            if (preTestIndex !== -1 && preTestIndex < flatItems.length - 1) {
                return flatItems[preTestIndex + 1];
            }
            if (flatItems.length > 0) {
                return flatItems[0];
            }
            return null;
        }

        // KASUS 1B: Jika yang selesai adalah POST-TEST -> Cek apakah masih ada materi setelah Post-Test
        if (isCurrentPostTest) {
            const postTestIndex = flatItems.findIndex(it => it.isPostTest);
            if (postTestIndex !== -1 && postTestIndex < flatItems.length - 1) {
                return flatItems[postTestIndex + 1];
            }
            if (hasCourseGames && !allGamesCompleted) {
                const nextGame = courseGames.find(g => !(g.user_is_passed || (g.user_attempts_count || 0) > 0 || (Array.isArray(g.attempts) && g.attempts.length > 0))) || courseGames[0];
                return {
                    isGamification: true,
                    game: nextGame,
                    title: nextGame?.title ? `Mini-Game: ${nextGame.title}` : "Tantangan Gamifikasi Materi",
                    sectionTitle: "Gamifikasi Pembelajaran",
                    file_type: "game"
                };
            }
            return buildCompletionTarget();
        }

        if (flatItems.length === 0) return null;

        let currentIndex = -1;
        const currentVIdStr = currentVariantItemId ? String(currentVariantItemId) : null;
        const currentQIdStr = currentQuizId ? String(currentQuizId) : null;

        currentIndex = flatItems.findIndex(it => {
            if (currentQIdStr && it.isQuiz && !it.isPreTest && !it.isPostTest) {
                return String(it.quiz_id) === currentQIdStr;
            }
            if (currentVIdStr) {
                return String(it.variant_item_id) === currentVIdStr || String(it.id) === currentVIdStr;
            }
            return false;
        });

        // KASUS 2: Masih ada materi berikutnya di dalam kurikulum
        if (currentIndex >= 0 && currentIndex < flatItems.length - 1) {
            return flatItems[currentIndex + 1];
        }

        // KASUS 3: Berada di MATERI TERAKHIR kurikulum -> Arahkan ke Gamifikasi, Post-Test, Evaluasi Kirkpatrick, atau Sertifikat
        if (currentIndex === flatItems.length - 1) {
            // Jika ada mini-game yang belum selesai, arahkan ke Gamifikasi terlebih dahulu
            if (hasCourseGames && !allGamesCompleted) {
                const nextGame = courseGames.find(g => !(g.user_is_passed || (g.user_attempts_count || 0) > 0 || (Array.isArray(g.attempts) && g.attempts.length > 0))) || courseGames[0];
                return {
                    isGamification: true,
                    game: nextGame,
                    title: nextGame?.title ? `Mini-Game: ${nextGame.title}` : "Tantangan Gamifikasi Materi",
                    sectionTitle: "Gamifikasi Pembelajaran",
                    file_type: "game"
                };
            }
            const isPostTestEmbedded = flatItems.some(it => it.isPostTest);
            if (!isPostTestEmbedded && hasPrePostTest && !hasCompletedPosttest && prePostQuiz) {
                return {
                    isPostTest: true,
                    isQuiz: true,
                    quiz_id: prePostQuiz.quiz_id,
                    title: "Post-Test Evaluasi Akhir",
                    sectionTitle: "Uji Pemahaman & Kelulusan Akhir Kursus",
                    file_type: "quiz",
                    raw: { ...prePostQuiz, current_mode: 'post_test' }
                };
            }
            if (!hasPrePostTest || hasCompletedPosttest) {
                return buildCompletionTarget();
            }
        }

        return null;
    }, [course, hasPrePostTest, hasCompletedPosttest, hasCompletedEvaluation, prePostQuiz, hasCourseGames, allGamesCompleted, courseGames]);

    // Batalkan countdown auto-next (siswa memilih tetap di materi saat ini)
    const cancelAutoNext = useCallback(() => {
        if (autoNextTimerRef.current) {
            clearInterval(autoNextTimerRef.current);
            autoNextTimerRef.current = null;
        }
        setAutoNextPrompt(null);
        Toast().fire({
            target: (document.fullscreenElement && document.fullscreenElement !== document.documentElement && document.body?.contains(document.fullscreenElement))
                ? document.fullscreenElement
                : (document.body || 'body'),
            icon: "info",
            title: "Auto-Next Dibatalkan",
            text: "Anda tetap berada di materi saat ini.",
            timer: 2500
        });
    }, []);

    // Konfirmasi & eksekusi auto-next (baik lewat countdown habis atau klik 'Lanjut Sekarang')
    const confirmAutoNext = useCallback((targetItemParam = null) => {
        if (autoNextTimerRef.current) {
            clearInterval(autoNextTimerRef.current);
            autoNextTimerRef.current = null;
        }

        const itemToPlay = targetItemParam || autoNextPrompt?.nextItem;
        setAutoNextPrompt(null);

        if (!itemToPlay) return;

        const isTargetQuiz = Boolean(itemToPlay.isQuiz || itemToPlay.quiz_id || itemToPlay.isPostTest);
        const isTargetGame = Boolean(itemToPlay.isGamification);
        const isTargetCert = Boolean(itemToPlay.isCertificate || itemToPlay.isKirkpatrickEvaluation);
        const wasInFullscreen = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
        const isAlreadyInQuizFullscreen = Boolean(wasInFullscreen && inlineQuizContainerRef.current && (
            document.fullscreenElement === inlineQuizContainerRef.current ||
            inlineQuizContainerRef.current.contains(document.fullscreenElement)
        ));

        const executeTransition = () => {
            // 1. Jika lanjut ke Kuis Reguler Kurikulum
            if (itemToPlay.isQuiz || itemToPlay.quiz_id) {
                const targetQuizId = String(itemToPlay.quiz_id || '');
                const matchedQuiz = (quizzes || []).find(q =>
                    String(q.quiz_id || q.id) === targetQuizId
                ) || { quiz_id: itemToPlay.quiz_id, title: itemToPlay.title };

                handleQuizShow(matchedQuiz);
                return;
            }

            // 2. Jika lanjut ke Post-Test
            if (itemToPlay.isPostTest) {
                handleStartPosttest();
                return;
            }

            // 3. Jika lanjut ke Evaluasi Kirkpatrick Level 1 atau Sertifikat Kelulusan
            if (itemToPlay.isCertificate || itemToPlay.isKirkpatrickEvaluation) {
                setShowQuizResult(false);
                setSelectedQuiz(null);
                setActiveTab('certificate');
                if (itemToPlay.isKirkpatrickEvaluation) {
                    setAutoOpenEvaluationModal(true);
                }
                return;
            }

            // 4. Jika lanjut ke Gamifikasi
            if (itemToPlay.isGamification) {
                setShowQuizResult(false);
                setSelectedQuiz(null);
                setActiveTab('gamification');
                const gamificationTabBtn = document.querySelector('#gamification-tab');
                if (gamificationTabBtn && window.bootstrap?.Tab) {
                    window.bootstrap.Tab.getOrCreateInstance(gamificationTabBtn).show();
                }
                if (itemToPlay.game) {
                    handleSelectGame(itemToPlay.game);
                }
                return;
            }

            // 5. Jika lanjut ke Pelajaran Biasa (Video / SCORM / File)
            ensurePlayerVisible();
            if (activeTab === 'quiz') {
                setActiveTab('lectures');
                setShowQuizResult(false);
                setSelectedQuiz(null);
            }
            handlePlayLessonWithAutoplay(itemToPlay.raw || itemToPlay, true);
        };

        if (isTargetCert) {
            shouldRestoreFullscreenRef.current = false;
            if (wasInFullscreen) {
                exitAllFullscreen().then(() => {
                    executeTransition();
                });
                return;
            }
            executeTransition();
            return;
        }

        const currentFsEl = document.fullscreenElement || document.webkitFullscreenElement;
        const isSameLessonPlayer = Boolean(
            currentFsEl && (
                (isTargetGame && currentFsEl.classList?.contains('game-player-arena-card')) ||
                (!isTargetQuiz && !isTargetGame && isSameFullscreenPlayerContainer(currentFsEl, itemToPlay.raw || itemToPlay))
            )
        );

        if (wasInFullscreen && currentFsEl !== document.documentElement) {
            shouldRestoreFullscreenRef.current = true;
            const bridgeTarget = (!isTargetQuiz && !isTargetGame && videoPlayerContainerRef.current)
                ? videoPlayerContainerRef.current
                : document.documentElement;
            if (
                currentFsEl &&
                currentFsEl !== bridgeTarget &&
                currentFsEl !== document.documentElement &&
                !(activeTab === 'quiz' && isTargetQuiz && isAlreadyInQuizFullscreen)
            ) {
                try {
                    const reqFs = bridgeTarget.requestFullscreen
                        ? bridgeTarget.requestFullscreen()
                        : (bridgeTarget.webkitRequestFullscreen ? bridgeTarget.webkitRequestFullscreen() : null);
                    if (reqFs && typeof reqFs.then === 'function') {
                        reqFs.then(() => {
                            executeTransition();
                        }).catch(() => {
                            executeTransition();
                        });
                        return;
                    }
                } catch (e) {
                    console.warn('Fullscreen bridge error in confirmAutoNext:', e);
                }
            }
        }

        executeTransition();
    }, [autoNextPrompt, ensurePlayerVisible, quizzes, activeTab, handleQuizShow, handleStartPosttest, handleSelectGame]);

    // Navigasi manual Sebelumnya / Selanjutnya dari bottom bar player (normal & fullscreen)
    const handleNavigateCurriculumItem = useCallback((itemToPlay) => {
        if (!itemToPlay) return;

        const isTargetQuiz = Boolean(itemToPlay.isQuiz || itemToPlay.quiz_id || itemToPlay.isPreTest || itemToPlay.isPostTest);
        const isTargetGame = Boolean(itemToPlay.isGamification);
        const wasInFullscreen = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
        const isAlreadyInQuizFullscreen = Boolean(wasInFullscreen && inlineQuizContainerRef.current && (
            document.fullscreenElement === inlineQuizContainerRef.current ||
            inlineQuizContainerRef.current.contains(document.fullscreenElement)
        ));

        const executeTransition = () => {
            if (itemToPlay.isCertificate || itemToPlay.isKirkpatrickEvaluation) {
                setShowQuizResult(false);
                setSelectedQuiz(null);
                setActiveTab('certificate');
                if (itemToPlay.isKirkpatrickEvaluation) {
                    setAutoOpenEvaluationModal(true);
                }
                return;
            }
            if (itemToPlay.isGamification) {
                setShowQuizResult(false);
                setSelectedQuiz(null);
                setActiveTab('gamification');
                const gamificationTabBtn = document.querySelector('#gamification-tab');
                if (gamificationTabBtn && window.bootstrap?.Tab) {
                    window.bootstrap.Tab.getOrCreateInstance(gamificationTabBtn).show();
                }
                if (itemToPlay.game) {
                    handleSelectGame(itemToPlay.game);
                }
                return;
            }
            if (itemToPlay.isPreTest) {
                handleStartPretest();
                return;
            }
            if (itemToPlay.isPostTest) {
                handleStartPosttest();
                return;
            }
            if (itemToPlay.isQuiz || itemToPlay.quiz_id) {
                const targetQuizId = String(itemToPlay.quiz_id || '');
                const matchedQuiz = (quizzes || []).find(q =>
                    String(q.quiz_id || q.id) === targetQuizId
                ) || { quiz_id: itemToPlay.quiz_id, title: itemToPlay.title };

                const isEmbeddedPre = Boolean(
                    !itemToPlay.isPostTest &&
                    prePostQuiz?.quiz_id &&
                    targetQuizId === String(prePostQuiz.quiz_id)
                );
                handleQuizShow(isEmbeddedPre ? { ...matchedQuiz, current_mode: 'pre_test' } : matchedQuiz);
                return;
            }

            ensurePlayerVisible();
            setShowQuizResult(false);
            setSelectedQuiz(null);
            if (activeTab !== 'lectures') {
                setActiveTab('lectures');
            }
            handlePlayLessonWithAutoplay(itemToPlay.raw || itemToPlay, false);
        };

        const currentFsEl = document.fullscreenElement || document.webkitFullscreenElement;
        const isSameLessonPlayer = Boolean(
            currentFsEl && (
                (isTargetGame && currentFsEl.classList?.contains('game-player-arena-card')) ||
                (!isTargetQuiz && !isTargetGame && isSameFullscreenPlayerContainer(currentFsEl, itemToPlay.raw || itemToPlay))
            )
        );

        if (wasInFullscreen && currentFsEl !== document.documentElement) {
            shouldRestoreFullscreenRef.current = true;
            const bridgeTarget = (!isTargetQuiz && !isTargetGame && videoPlayerContainerRef.current)
                ? videoPlayerContainerRef.current
                : document.documentElement;
            if (
                currentFsEl &&
                currentFsEl !== bridgeTarget &&
                currentFsEl !== document.documentElement &&
                !(activeTab === 'quiz' && isTargetQuiz && isAlreadyInQuizFullscreen)
            ) {
                try {
                    const reqFs = bridgeTarget.requestFullscreen
                        ? bridgeTarget.requestFullscreen()
                        : (bridgeTarget.webkitRequestFullscreen ? bridgeTarget.webkitRequestFullscreen() : null);
                    if (reqFs && typeof reqFs.then === 'function') {
                        reqFs.then(() => {
                            executeTransition();
                        }).catch(() => {
                            executeTransition();
                        });
                        return;
                    }
                } catch (e) {
                    console.warn('Fullscreen bridge error in handleNavigateCurriculumItem:', e);
                }
            }
        }

        executeTransition();
    }, [ensurePlayerVisible, quizzes, prePostQuiz, activeTab, handleQuizShow, handleStartPretest, handleStartPosttest]);

    // Daftar item kurikulum datar + helper status selesai untuk navigasi player & kuis
    const flattenedCurriculumItems = useMemo(() => {
        if (!course?.curriculum || !Array.isArray(course.curriculum)) return [];
        const flatItems = [];
        course.curriculum.forEach((sec, sIdx) => {
            const items = sec.variant_items || sec.items || [];
            items.forEach((it, lIdx) => {
                const isPreTest = it.item_type === 'pre_test';
                const isPostTest = it.item_type === 'post_test';
                const isQuizItem = isPreTest || isPostTest || it.item_type === 'quiz' || Boolean(it.quiz_id) || Boolean(it.quiz);
                const qId = it.quiz_id || (it.quiz && typeof it.quiz === 'object' ? it.quiz.quiz_id : (typeof it.quiz === 'string' ? it.quiz : null));
                flatItems.push({
                    variant_item_id: it.variant_item_id,
                    id: it.id,
                    isQuiz: isQuizItem,
                    isPreTest,
                    isPostTest,
                    quiz_id: qId,
                    sectionIndex: sIdx,
                    lessonIndex: lIdx,
                    title: it.title,
                    sectionTitle: sec.title,
                    file_type: it.file_type,
                    raw: isPreTest && prePostQuiz ? { ...prePostQuiz, current_mode: 'pre_test' } : isPostTest && prePostQuiz ? { ...prePostQuiz, current_mode: 'post_test' } : it
                });
            });
        });
        return flatItems;
    }, [course?.curriculum, prePostQuiz]);

    const buildCurriculumNavForIndex = useCallback((currentIndex, forceCompleted = false) => {
        if (currentIndex < 0 || currentIndex >= flattenedCurriculumItems.length) return null;

        const prePostQuizIdStr = prePostQuiz?.quiz_id ? String(prePostQuiz.quiz_id) : null;

        const isItemDone = (it) => {
            if (!it) return false;
            const isEmbeddedPreItem = it.isPreTest || (!it.isPostTest && prePostQuizIdStr && String(it.quiz_id || '') === prePostQuizIdStr);
            if (isEmbeddedPreItem) return Boolean(hasCompletedPretest);
            if (it.isPostTest) return Boolean(hasCompletedPosttest);
            if (it.isQuiz) {
                const matchedQuiz = (quizzes || []).find(q => String(q.quiz_id || q.id) === String(it.quiz_id)) || it.raw?.quiz_detail;
                return Boolean(
                    matchedQuiz?.is_passed ||
                    it.raw?.is_completed ||
                    locallyCompletedIds.includes(String(it.variant_item_id || it.id || ''))
                );
            }
            return Boolean(
                it.raw?.is_completed ||
                locallyCompletedIds.includes(String(it.variant_item_id || it.id || '')) ||
                course?.completed_lesson?.some(cl => String(cl.variant_item?.variant_item_id ?? cl.variant_item_id ?? '') === String(it.variant_item_id))
            );
        };

        const isPreTestEmbedded = flattenedCurriculumItems.some(it =>
            it.isPreTest ||
            (!it.isPostTest && prePostQuizIdStr && String(it.quiz_id || '') === prePostQuizIdStr)
        );
        const embeddedPostTestIdx = flattenedCurriculumItems.findIndex(it => it.isPostTest);
        const lastPrePostItemIdx = embeddedPostTestIdx !== -1 ? embeddedPostTestIdx - 1 : flattenedCurriculumItems.length - 1;

        let prevItem = currentIndex > 0 ? flattenedCurriculumItems[currentIndex - 1] : null;
        if (!prevItem && currentIndex === 0 && !isPreTestEmbedded && hasPrePostTest && prePostQuiz) {
            prevItem = {
                isPreTest: true,
                isQuiz: true,
                quiz_id: prePostQuiz.quiz_id,
                title: "Pre-Test Diagnostik Wajib",
                sectionTitle: "Asesmen Awal Kursus",
                file_type: "quiz",
                raw: { ...prePostQuiz, current_mode: 'pre_test' }
            };
        }
        if (hasCourseGames && courseGames.length > 0 && embeddedPostTestIdx !== -1 && currentIndex === embeddedPostTestIdx) {
            prevItem = {
                isGamification: true,
                game: courseGames[courseGames.length - 1],
                title: courseGames[courseGames.length - 1]?.title || "Gamifikasi Pembelajaran",
            };
        }

        let nextItem = currentIndex < flattenedCurriculumItems.length - 1 ? flattenedCurriculumItems[currentIndex + 1] : null;
        if (hasCourseGames && courseGames.length > 0 && currentIndex === lastPrePostItemIdx) {
            const nextGame = courseGames.find(g => !(g.user_is_passed || (g.user_attempts_count || 0) > 0 || (Array.isArray(g.attempts) && g.attempts.length > 0))) || courseGames[0];
            nextItem = {
                isGamification: true,
                game: nextGame,
                title: nextGame?.title ? `Mini-Game: ${nextGame.title}` : "Tantangan Gamifikasi Materi",
                sectionTitle: "Gamifikasi Pembelajaran",
                file_type: "game",
            };
        } else if (!nextItem && currentIndex === flattenedCurriculumItems.length - 1 && !isPostTestEmbedded && hasPrePostTest && prePostQuiz) {
            nextItem = {
                isPostTest: true,
                isQuiz: true,
                quiz_id: prePostQuiz.quiz_id,
                title: "Post-Test Evaluasi Akhir",
                sectionTitle: "Uji Pemahaman & Kelulusan Akhir Kursus",
                file_type: "quiz",
                raw: { ...prePostQuiz, current_mode: 'post_test' }
            };
        } else if (!nextItem && currentIndex === flattenedCurriculumItems.length - 1 && (!hasPrePostTest || hasCompletedPosttest) && (!hasCourseGames || allGamesCompleted)) {
            nextItem = !hasCompletedEvaluation
                ? {
                    isKirkpatrickEvaluation: true,
                    isCertificate: true,
                    title: "Evaluasi Pelatihan (Kirkpatrick Level 1)",
                    sectionTitle: "Prasyarat Wajib Sebelum Penerbitan Sertifikat",
                    file_type: "evaluation"
                }
                : {
                    isCertificate: true,
                    title: "Penerbitan Sertifikat Kelulusan Resmi",
                    sectionTitle: "Sertifikat Kelulusan & Ulasan Kursus",
                    file_type: "certificate"
                };
        }
        const isCurrentCompleted = Boolean(forceCompleted || isItemDone(flattenedCurriculumItems[currentIndex]));

        let isNextLocked = false;
        let nextLockReason = '';
        if (nextItem) {
            for (let i = 0; i < currentIndex + 1; i++) {
                const preceding = flattenedCurriculumItems[i];
                const precedingDone = i === currentIndex ? isCurrentCompleted : isItemDone(preceding);
                if (!precedingDone) {
                    isNextLocked = true;
                    nextLockReason = preceding.isPreTest
                        ? 'Selesaikan Pre-test diagnostik terlebih dahulu.'
                        : preceding.isPostTest
                            ? 'Selesaikan Post-test evaluasi akhir terlebih dahulu.'
                            : `Selesaikan ${preceding.isQuiz ? 'kuis' : 'pembelajaran'} "${preceding.title}" terlebih dahulu.`;
                    break;
                }
            }
            if (!isNextLocked && nextItem.isPostTest && !canTakePostTest) {
                isNextLocked = true;
                nextLockReason = postTestLockReason || 'Selesaikan seluruh materi dan prasyarat terlebih dahulu untuk membuka Post-test.';
            }
        }

        return {
            hasPrev: Boolean(prevItem),
            prevItem,
            onPrev: prevItem ? () => handleNavigateCurriculumItem(prevItem) : null,
            hasNext: Boolean(nextItem),
            nextItem,
            isNextLocked,
            nextLockReason,
            onNext: nextItem && !isNextLocked ? () => handleNavigateCurriculumItem(nextItem) : null,
            isCurrentCompleted,
        };
    }, [flattenedCurriculumItems, hasCompletedPretest, hasCompletedPosttest, hasCompletedEvaluation, quizzes, course?.completed_lesson, locallyCompletedIds, hasCourseGames, allGamesCompleted, courseGames, isPostTestEmbedded, hasPrePostTest, prePostQuiz, canTakePostTest, postTestLockReason, handleNavigateCurriculumItem]);

    // Data navigasi kurikulum untuk Gamifikasi aktif
    const gameCurriculumNav = useMemo(() => {
        if (!selectedGame || courseGames.length === 0) return null;
        const currentGameIdx = courseGames.findIndex(g => String(g.game_id) === String(selectedGame.game_id));
        if (currentGameIdx === -1) return null;

        const embeddedPostTestIdx = flattenedCurriculumItems.findIndex(it => it.isPostTest);
        const lastLessonBeforePostTest = embeddedPostTestIdx > 0
            ? flattenedCurriculumItems[embeddedPostTestIdx - 1]
            : (flattenedCurriculumItems.length > 0 ? flattenedCurriculumItems[flattenedCurriculumItems.length - 1] : null);

        const prevItem = currentGameIdx > 0
            ? {
                isGamification: true,
                game: courseGames[currentGameIdx - 1],
                title: courseGames[currentGameIdx - 1]?.title || "Mini-Game Sebelumnya",
            }
            : lastLessonBeforePostTest;

        let nextItem = null;
        if (currentGameIdx < courseGames.length - 1) {
            nextItem = {
                isGamification: true,
                game: courseGames[currentGameIdx + 1],
                title: courseGames[currentGameIdx + 1]?.title || "Mini-Game Selanjutnya",
            };
        } else if (embeddedPostTestIdx !== -1 && !hasCompletedPosttest) {
            nextItem = flattenedCurriculumItems[embeddedPostTestIdx];
        } else if (embeddedPostTestIdx !== -1 && embeddedPostTestIdx < flattenedCurriculumItems.length - 1 && !allLessonsCompleted) {
            nextItem = flattenedCurriculumItems[embeddedPostTestIdx + 1];
        } else if (!isPostTestEmbedded && hasPrePostTest && !hasCompletedPosttest && prePostQuiz) {
            nextItem = {
                isPostTest: true,
                isQuiz: true,
                quiz_id: prePostQuiz.quiz_id,
                title: "Post-Test Evaluasi Akhir",
                sectionTitle: "Uji Pemahaman & Kelulusan Akhir Kursus",
                file_type: "quiz",
                raw: { ...prePostQuiz, current_mode: 'post_test' }
            };
        } else if (allLessonsCompleted && (!hasPrePostTest || hasCompletedPosttest)) {
            nextItem = !hasCompletedEvaluation
                ? {
                    isKirkpatrickEvaluation: true,
                    isCertificate: true,
                    title: "Evaluasi Pelatihan (Kirkpatrick Level 1)",
                    sectionTitle: "Prasyarat Wajib Sebelum Penerbitan Sertifikat",
                    file_type: "evaluation"
                }
                : {
                    isCertificate: true,
                    title: "Penerbitan Sertifikat Kelulusan Resmi",
                    sectionTitle: "Sertifikat Kelulusan & Ulasan Kursus",
                    file_type: "certificate"
                };
        }

        const currentGame = courseGames[currentGameIdx] || selectedGame;
        const isCurrentCompleted = isGameItemDone(selectedGame) || isGameItemDone(currentGame);
        const isNextLocked = Boolean(nextItem?.isPostTest && !canTakePostTest);
        const nextLockReason = isNextLocked
            ? (postTestLockReason || "Selesaikan seluruh tantangan mini-game dan materi terlebih dahulu untuk membuka Post-test.")
            : "";

        return {
            hasPrev: Boolean(prevItem),
            prevItem,
            onPrev: prevItem ? () => handleNavigateCurriculumItem(prevItem) : null,
            hasNext: Boolean(nextItem),
            nextItem,
            isNextLocked,
            nextLockReason,
            onNext: nextItem && !isNextLocked ? () => handleNavigateCurriculumItem(nextItem) : null,
            isCurrentCompleted,
        };
    }, [selectedGame, courseGames, flattenedCurriculumItems, isPostTestEmbedded, hasPrePostTest, hasCompletedPosttest, allLessonsCompleted, hasCompletedEvaluation, prePostQuiz, canTakePostTest, postTestLockReason, handleNavigateCurriculumItem]);

    // Data navigasi kurikulum untuk player materi aktif
    const currentCurriculumNav = useMemo(() => {
        if (!variantItem || flattenedCurriculumItems.length === 0) return null;
        const currentVIdStr = variantItem?.variant_item_id ? String(variantItem.variant_item_id) : null;
        const currentIdStr = variantItem?.id ? String(variantItem.id) : null;
        const currentIndex = flattenedCurriculumItems.findIndex(it =>
            (currentVIdStr && String(it.variant_item_id) === currentVIdStr) ||
            (currentIdStr && String(it.id) === currentIdStr)
        );
        return buildCurriculumNavForIndex(currentIndex);
    }, [variantItem, flattenedCurriculumItems, buildCurriculumNavForIndex]);

    // Data navigasi kurikulum untuk inline quiz / pre-test / post-test aktif
    const quizCurriculumNav = useMemo(() => {
        if (!selectedQuiz || flattenedCurriculumItems.length === 0) return null;
        const selectedQIdStr = selectedQuiz.quiz_id || selectedQuiz.id ? String(selectedQuiz.quiz_id || selectedQuiz.id) : null;
        const hasEmbeddedNonPostMatch = Boolean(
            selectedQIdStr && flattenedCurriculumItems.some(it => !it.isPostTest && String(it.quiz_id) === selectedQIdStr)
        );
        const isPre = selectedQuiz.quiz_type === 'pre_post_test' && (
            selectedQuiz.current_mode === 'pre_test' ||
            (!selectedQuiz.current_mode && (!selectedQuiz.has_pre_test || hasEmbeddedNonPostMatch))
        );
        const isPost = selectedQuiz.quiz_type === 'pre_post_test' && !isPre;

        const currentIndex = flattenedCurriculumItems.findIndex(it => {
            if (isPre) {
                return it.isPreTest || (!it.isPostTest && selectedQIdStr && String(it.quiz_id) === selectedQIdStr);
            }
            if (isPost) return it.isPostTest;
            return it.isQuiz && selectedQIdStr && String(it.quiz_id) === selectedQIdStr;
        });

        const justCompletedInResult = Boolean(
            (showQuizResult && quizResult && (quizResult.passed || isPre || isPost)) ||
            (isPre && selectedQuiz.has_pre_test) ||
            (isPost && selectedQuiz.has_post_test)
        );

        // Fallback untuk Pre-Test / Post-Test standalone (tidak tertanam di course.curriculum)
        if (currentIndex === -1) {
            if (isPre) {
                const nextItem = flattenedCurriculumItems[0] || null;
                const isCurrentCompleted = Boolean(hasCompletedPretest || justCompletedInResult);
                return {
                    hasPrev: false,
                    prevItem: null,
                    onPrev: null,
                    hasNext: Boolean(nextItem),
                    nextItem,
                    isNextLocked: !isCurrentCompleted,
                    nextLockReason: !isCurrentCompleted ? 'Selesaikan Pre-test diagnostik terlebih dahulu.' : '',
                    onNext: nextItem && isCurrentCompleted ? () => handleNavigateCurriculumItem(nextItem) : null,
                    isCurrentCompleted,
                };
            }
            if (isPost) {
                const prevItem = (hasCourseGames && courseGames.length > 0)
                    ? {
                        isGamification: true,
                        game: courseGames[courseGames.length - 1],
                        title: courseGames[courseGames.length - 1]?.title || "Gamifikasi Pembelajaran",
                    }
                    : (flattenedCurriculumItems[flattenedCurriculumItems.length - 1] || null);
                const isCurrentCompleted = Boolean(hasCompletedPosttest || justCompletedInResult);
                return {
                    hasPrev: Boolean(prevItem),
                    prevItem,
                    onPrev: prevItem ? () => handleNavigateCurriculumItem(prevItem) : null,
                    hasNext: false,
                    nextItem: null,
                    isNextLocked: true,
                    nextLockReason: '',
                    onNext: null,
                    isCurrentCompleted,
                };
            }
            return null;
        }

        return buildCurriculumNavForIndex(currentIndex, justCompletedInResult);
    }, [selectedQuiz, flattenedCurriculumItems, buildCurriculumNavForIndex, showQuizResult, quizResult, hasCompletedPretest, hasCompletedPosttest, hasCourseGames, courseGames, handleNavigateCurriculumItem]);

    // Memulai hitungan mundur jeda auto-next
    const startAutoNextCountdown = useCallback((currentTitle, nextItem, itemType = 'lesson') => {
        if (!nextItem) return;

        if (autoNextTimerRef.current) {
            clearInterval(autoNextTimerRef.current);
            autoNextTimerRef.current = null;
        }

        const TOTAL_SECONDS = 8;
        setAutoNextPrompt({
            currentItemTitle: currentTitle || "Materi Pelajaran",
            nextItem: nextItem,
            secondsRemaining: TOTAL_SECONDS,
            totalSeconds: TOTAL_SECONDS,
            type: itemType
        });

        let remaining = TOTAL_SECONDS;
        autoNextTimerRef.current = setInterval(() => {
            remaining -= 1;
            if (remaining <= 0) {
                if (autoNextTimerRef.current) {
                    clearInterval(autoNextTimerRef.current);
                    autoNextTimerRef.current = null;
                }
                confirmAutoNext(nextItem);
            } else {
                setAutoNextPrompt(prev => prev ? { ...prev, secondsRemaining: remaining } : null);
            }
        }, 1000);
    }, [confirmAutoNext]);

    // Pemicu auto-next dari Pre-Test ke Pelajaran Pertama
    const triggerAutoNextForPreTest = useCallback(() => {
        const nextItem = findNextCurriculumItem(null, null, true);
        if (!nextItem) return;
        startAutoNextCountdown("Pre-Test Diagnostik Wajib", nextItem, 'pre_test');
    }, [findNextCurriculumItem, startAutoNextCountdown]);

    // Pemicu auto-next dari Post-Test: lanjut ke materi berikutnya jika ada, atau ke Evaluasi Kirkpatrick Level 1 / Sertifikat
    const triggerAutoNextForPostTest = useCallback(() => {
        const nextItem = findNextCurriculumItem(null, prePostQuiz?.quiz_id || null, false, true);
        if (!nextItem) return;
        const promptType = nextItem.isKirkpatrickEvaluation ? 'evaluation' : (nextItem.isCertificate ? 'certificate' : 'post_test');
        startAutoNextCountdown("Post-Test Evaluasi", nextItem, promptType);
    }, [findNextCurriculumItem, prePostQuiz, startAutoNextCountdown]);

    // Pemicu auto-next untuk materi pelajaran yang baru selesai
    const triggerAutoNextForLesson = useCallback((variantItemId) => {
        if (!variantItemId) return;
        const now = Date.now();
        if (lastTriggeredAutoNextRef.current &&
            lastTriggeredAutoNextRef.current.id === String(variantItemId) &&
            now - lastTriggeredAutoNextRef.current.time < 5000) {
            return;
        }
        lastTriggeredAutoNextRef.current = { id: String(variantItemId), time: now };

        const nextItem = findNextCurriculumItem(variantItemId, null, false);
        if (!nextItem) return;

        let currentTitle = "Pelajaran Selesai";
        let isScorm = false;
        if (course?.curriculum) {
            for (const sec of course.curriculum) {
                const found = (sec.variant_items || []).find(it =>
                    String(it.variant_item_id) === String(variantItemId) || String(it.id) === String(variantItemId)
                );
                if (found) {
                    currentTitle = found.title;
                    if (found.file_type === 'scorm' || found.file_type === 'h5p' || found.learning_module_info) {
                        isScorm = true;
                    }
                    break;
                }
            }
        }

        startAutoNextCountdown(currentTitle, nextItem, isScorm ? 'scorm' : 'lesson');
    }, [course, findNextCurriculumItem, startAutoNextCountdown]);

    // Pemicu auto-next untuk kuis reguler yang baru selesai
    const triggerAutoNextForQuiz = useCallback((quizId) => {
        if (!quizId) return;
        const now = Date.now();
        if (lastTriggeredAutoNextRef.current &&
            lastTriggeredAutoNextRef.current.id === `quiz_${quizId}` &&
            now - lastTriggeredAutoNextRef.current.time < 5000) {
            return;
        }
        lastTriggeredAutoNextRef.current = { id: `quiz_${quizId}`, time: now };

        const nextItem = findNextCurriculumItem(null, quizId, false);
        if (!nextItem) return;

        startAutoNextCountdown(selectedQuiz?.title || "Kuis Pembelajaran", nextItem, 'quiz');
    }, [selectedQuiz, findNextCurriculumItem, startAutoNextCountdown]);

    // Listen event lessonCompletedSuccess & lessonAnsweredCorrectly
    useEffect(() => {
        const handleLessonCompletedSuccess = (e) => {
            const vId = e.detail?.variantItemId;
            if (vId) {
                triggerAutoNextForLesson(vId);
            }
        };

        const handleLessonAnsweredCorrectly = (e) => {
            const vId = e.detail?.variantItemId;
            if (vId) {
                triggerAutoNextForLesson(vId);
            }
        };

        const handleLessonUncompleted = (e) => {
            const vId = e.detail?.variantItemId;
            if (vId) {
                const idStr = String(vId);
                setLocallyCompletedIds(prev => prev.filter(id => id !== idStr));
            }
        };

        window.addEventListener('lessonCompletedSuccess', handleLessonCompletedSuccess);
        window.addEventListener('lessonAnsweredCorrectly', handleLessonAnsweredCorrectly);
        window.addEventListener('lessonUncompleted', handleLessonUncompleted);

        return () => {
            window.removeEventListener('lessonCompletedSuccess', handleLessonCompletedSuccess);
            window.removeEventListener('lessonAnsweredCorrectly', handleLessonAnsweredCorrectly);
            window.removeEventListener('lessonUncompleted', handleLessonUncompleted);
        };
    }, [triggerAutoNextForLesson]);

    // Cleanup interval on unmount
    useEffect(() => {
        return () => {
            if (autoNextTimerRef.current) {
                clearInterval(autoNextTimerRef.current);
            }
        };
    }, []);

    // =========================================================================
    // ✨ INTELLIGENT AUTO-FOCUS & AUTO-RESUME ON REFRESH / PAGE LOAD
    // Mengatur fokus otomatis saat halaman pertama kali dimuat atau di-refresh (F5):
    // Prioritas 1: Pre-test (jika ada dan belum dikerjakan)
    // Prioritas 2: Materi / Kuis Kurikulum Pertama yang belum diselesaikan
    // Prioritas 3: Post-test (jika kurikulum selesai tapi post-test belum dikerjakan)
    // Prioritas 4: Gamifikasi (jika ada mini-game dan belum semuanya lengkap)
    // Prioritas 5: Penerbitan Sertifikat (semua tuntas tapi sertifikat belum terbit)
    // Prioritas 6: Full Complete Review Mode (semua 100% tuntas & sertifikat terbit -> buka pelajaran pertama)
    // =========================================================================
    useEffect(() => {
        if (initialFocusHandledRef.current) return;
        if (!course?.course?.id || !course?.curriculum || !quizzesLoaded || !certificateCheckCompleted) return;

        // Kunci agar hanya berjalan sekali pada saat initial page load / refresh
        initialFocusHandledRef.current = true;

        const isPreTestEmbedded = (course.curriculum || []).some(s => (s.variant_items || s.items || []).some(it => it.item_type === 'pre_test'));
        const isPostTestEmbedded = (course.curriculum || []).some(s => (s.variant_items || s.items || []).some(it => it.item_type === 'post_test'));

        // 0. PRIORITAS 0: Pre-Test Standalone (tidak disematkan di kurikulum dan belum selesai)
        if (!isPreTestEmbedded && hasPrePostTest && !hasCompletedPretest && prePostQuiz) {
            console.log('[InitialAutoFocus] Priority 0: Focusing on standalone Pre-Test');
            handleStartPretest();
            return;
        }

        // 1. PRIORITAS 1: Materi Pelajaran atau Kuis pertama dalam kurikulum yang belum diselesaikan (Urutan paling atas ke paling akhir)
        let firstIncomplete = null;
        if (Array.isArray(course.curriculum)) {
            for (const section of course.curriculum) {
                const items = section.variant_items || section.items || [];
                for (const item of items) {
                    if (item.item_type === 'pre_test') {
                        if (!hasCompletedPretest) {
                            firstIncomplete = { type: 'pre_test', quiz: prePostQuiz || item, raw: item };
                            break;
                        }
                    } else if (item.item_type === 'post_test') {
                        if (!hasCompletedPosttest) {
                            firstIncomplete = { type: 'post_test', quiz: prePostQuiz || item, raw: item };
                            break;
                        }
                    } else if (item.item_type === 'quiz' || Boolean(item.quiz_id) || Boolean(item.quiz)) {
                        const targetQuizId = item.quiz_id || (item.quiz && typeof item.quiz === 'object' ? item.quiz.quiz_id : (typeof item.quiz === 'string' ? item.quiz : null));
                        const matchedQuiz = (quizzes || []).find(q =>
                            (targetQuizId && (String(q.quiz_id) === String(targetQuizId) || String(q.id) === String(targetQuizId))) ||
                            String(q.quiz_id) === String(item.id) ||
                            String(q.id) === String(item.variant_item_id)
                        );
                        const isPassed = Boolean(matchedQuiz?.is_passed || item.is_passed);
                        if (!isPassed) {
                            firstIncomplete = { type: 'quiz', quiz: matchedQuiz || item, raw: item };
                            break;
                        }
                    } else {
                        const scormStatus = item.learning_module_info?.lesson_status?.toLowerCase();
                        const isScormDone = scormStatus === 'passed' || scormStatus === 'completed';
                        const isCompleted = (item.is_completed === true) || isScormDone ||
                            (course.completed_lesson || []).some(cl => {
                                const targetVId = String(item.variant_item_id || item.id || "");
                                const targetId = String(item.id || "");
                                const clVId = String(cl.variant_item?.variant_item_id || cl.variant_item?.id || "");
                                const clId = String(cl.variant_item?.id || "");
                                return (targetVId && (clVId === targetVId || clId === targetVId)) ||
                                    (targetId && (clId === targetId || clVId === targetId));
                            });
                        if (!isCompleted) {
                            firstIncomplete = { type: 'lesson', lesson: item, raw: item };
                            break;
                        }
                    }
                }
                if (firstIncomplete) break;
            }
        }

        if (firstIncomplete) {
            if (firstIncomplete.type === 'pre_test') {
                console.log('[InitialAutoFocus] Priority 2: Focusing on embedded Pre-Test');
                handleStartPretest();
            } else if (firstIncomplete.type === 'post_test') {
                console.log('[InitialAutoFocus] Priority 2: Focusing on embedded Post-Test');
                handleStartPosttest();
            } else if (firstIncomplete.type === 'quiz') {
                console.log('[InitialAutoFocus] Priority 2: Focusing on first incomplete quiz:', firstIncomplete.quiz?.title);
                setActiveTab('quiz');
                handleQuizShow(firstIncomplete.quiz);
            } else {
                console.log('[InitialAutoFocus] Priority 2: Focusing on first incomplete lesson:', firstIncomplete.lesson?.title);
                ensurePlayerVisible();
                setActiveTab('lectures');
                handlePlayLessonWithAutoplay(firstIncomplete.lesson, false);
            }
            return;
        }

        // 3. PRIORITAS 3: Gamifikasi (jika ada mini-game dan belum semuanya selesai)
        const currentGames = course?.course?.games || course?.games || [];
        const gamesArray = Array.isArray(currentGames) ? currentGames : (currentGames?.results || []);
        if (gamesArray.length > 0) {
            const pendingGame = gamesArray.find(g => !(g.user_is_passed || (g.user_attempts_count || 0) > 0 || (Array.isArray(g.attempts) && g.attempts.length > 0)));
            if (pendingGame) {
                console.log('[InitialAutoFocus] Priority 3: Focusing on Gamification tab & game:', pendingGame.title);
                setActiveTab('gamification');
                const gamificationTabBtn = document.querySelector('#gamification-tab');
                if (gamificationTabBtn && window.bootstrap?.Tab) {
                    window.bootstrap.Tab.getOrCreateInstance(gamificationTabBtn).show();
                }
                handleSelectGame(pendingGame);
                return;
            }
        }

        // 4. PRIORITAS 4: Post-test (hanya jika TIDAK disematkan di kurikulum, dan kurikulum & gamifikasi selesai tapi post-test belum dikerjakan)
        if (!isPostTestEmbedded && hasPrePostTest && !hasCompletedPosttest && prePostQuiz) {
            console.log('[InitialAutoFocus] Priority 4: Opening Post-Test');
            handleStartPosttest();
            return;
        }

        // 5. PRIORITAS 5: Evaluasi Kirkpatrick Level 1 / Penerbitan Sertifikat (semua pembelajaran selesai tapi sertifikat belum terbit)
        if (!existingCertificate) {
            console.log('[InitialAutoFocus] Priority 5: Focusing on Certificate tab');
            setActiveTab('certificate');
            if (!hasCompletedEvaluation) {
                setAutoOpenEvaluationModal(true);
            }
            const certTabBtn = document.querySelector('#certificate-tab');
            if (certTabBtn && window.bootstrap?.Tab) {
                window.bootstrap.Tab.getOrCreateInstance(certTabBtn).show();
            }
            setTimeout(() => {
                const certSec = document.querySelector('#certificate');
                if (certSec) certSec.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 150);
            return;
        }

        // 6. PRIORITAS 6: Full Completion & Review Mode
        // Semua tuntas (pre-test, kurikulum, post-test, gamifikasi) & sertifikat sudah diterbitkan
        // -> Otomatis buka pelajaran pertama materi (bukan pre-test, bukan kuis, bukan post-test)
        let firstLessonInCourse = null;
        if (Array.isArray(course.curriculum)) {
            for (const section of course.curriculum) {
                const items = section.variant_items || section.items || [];
                for (const item of items) {
                    const isQuiz = item.item_type === 'quiz' || item.item_type === 'pre_test' || item.item_type === 'post_test' || Boolean(item.quiz_id) || Boolean(item.quiz);
                    if (!isQuiz) {
                        firstLessonInCourse = item;
                        break;
                    }
                }
                if (firstLessonInCourse) break;
            }
        }

        if (firstLessonInCourse) {
            console.log('[InitialAutoFocus] Priority 6: Full completion mode, opening first lesson for review:', firstLessonInCourse.title);
            ensurePlayerVisible();
            setActiveTab('lectures');
            handlePlayLessonWithAutoplay(firstLessonInCourse, false);
        }
    }, [
        course?.course?.id,
        course?.curriculum,
        quizzesLoaded,
        certificateCheckCompleted,
        hasPrePostTest,
        hasCompletedPretest,
        hasCompletedPosttest,
        prePostQuiz,
        quizzes,
        existingCertificate,
        handleStartPretest,
        handleStartPosttest,
        handleQuizShow,
        handlePlayLessonWithAutoplay,
        handleSelectGame,
        ensurePlayerVisible
    ]);

    // Render Auto-Next Centered Modal Component (Tampil tepat di tengah layar & terlihat saat fullscreen)
    const renderAutoNextCard = () => {
        if (!autoNextPrompt || !autoNextPrompt.nextItem) return null;

        const portalTarget = (document.fullscreenElement && document.fullscreenElement !== document.documentElement && document.body?.contains(document.fullscreenElement))
            ? document.fullscreenElement
            : (document.body || 'body');

        const modalContent = (
            <div className="course-auto-next-modal-backdrop">
                <div className="course-auto-next-center-dialog animate__animated animate__zoomIn">
                    <div className="auto-next-center-badge">
                        <i className="fas fa-check-circle"></i>
                    </div>

                    <h4 className="auto-next-center-title">
                        {autoNextPrompt.type === 'pre_test'
                            ? 'Pre-Test Selesai Dikerjakan!'
                            : autoNextPrompt.type === 'post_test'
                                ? 'Post-Test Berhasil Diselesaikan!'
                                : autoNextPrompt.type === 'quiz'
                                    ? 'Kuis Berhasil Diselesaikan!'
                                    : autoNextPrompt.type === 'scorm'
                                        ? 'Modul Pembelajaran Selesai!'
                                        : 'Pelajaran Selesai!'}
                    </h4>
                    <p className="auto-next-center-subtitle text-truncate px-2">
                        {autoNextPrompt.currentItemTitle}
                    </p>

                    <div className="auto-next-center-timer-wrap">
                        <span className="auto-next-center-timer-num">{autoNextPrompt.secondsRemaining}</span>
                        <span className="auto-next-center-timer-label">detik melanjutkan otomatis...</span>
                    </div>

                    {/* Next Item Card */}
                    <div className="auto-next-center-preview">
                        <div className="auto-next-preview-icon">
                            {autoNextPrompt.nextItem.isKirkpatrickEvaluation ? (
                                <i className="fas fa-clipboard-list text-primary" style={{ fontSize: '1.4rem' }}></i>
                            ) : autoNextPrompt.nextItem.isCertificate ? (
                                <i className="fas fa-award text-teal" style={{ fontSize: '1.4rem' }}></i>
                            ) : autoNextPrompt.nextItem.isGamification ? (
                                <i className="fas fa-gamepad text-primary" style={{ fontSize: '1.4rem' }}></i>
                            ) : autoNextPrompt.nextItem.isPostTest ? (
                                <i className="fas fa-graduation-cap text-success" style={{ fontSize: '1.4rem' }}></i>
                            ) : autoNextPrompt.nextItem.isQuiz ? (
                                <i className="fas fa-clipboard-check text-warning" style={{ fontSize: '1.4rem' }}></i>
                            ) : autoNextPrompt.nextItem.file_type === 'scorm' || autoNextPrompt.nextItem.file_type === 'h5p' ? (
                                <i className="fas fa-cubes text-info" style={{ fontSize: '1.4rem' }}></i>
                            ) : (
                                <i className="fas fa-play-circle text-teal" style={{ fontSize: '1.4rem' }}></i>
                            )}
                        </div>
                        <div className="auto-next-preview-info text-start">
                            <div className="auto-next-preview-label">
                                {autoNextPrompt.nextItem.isKirkpatrickEvaluation ? 'Evaluasi Pelatihan (Wajib)' : autoNextPrompt.nextItem.isCertificate ? 'Langkah Selanjutnya' : autoNextPrompt.nextItem.isGamification ? 'Tantangan Gamifikasi' : autoNextPrompt.nextItem.isPostTest ? 'Ujian Kelulusan' : 'Materi Selanjutnya'}
                            </div>
                            <div className="auto-next-preview-title fw-bold" title={autoNextPrompt.nextItem.title}>
                                {autoNextPrompt.nextItem.title}
                            </div>
                            {autoNextPrompt.nextItem.sectionTitle && (
                                <div className="auto-next-preview-section text-muted small" title={autoNextPrompt.nextItem.sectionTitle}>
                                    <i className="fas fa-folder-open me-1 opacity-75"></i>
                                    {autoNextPrompt.nextItem.sectionTitle}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Progress track */}
                    <div className="auto-next-progress-track mb-3">
                        <div
                            className="auto-next-progress-bar"
                            style={{
                                width: `${(autoNextPrompt.secondsRemaining / autoNextPrompt.totalSeconds) * 100}%`,
                                transition: 'width 1s linear'
                            }}
                        />
                    </div>

                    {/* Action Buttons */}
                    <div className="d-flex align-items-center justify-content-center gap-2 flex-wrap">
                        <button
                            type="button"
                            className="btn btn-light border px-3 py-2 fw-semibold auto-next-center-btn-stay"
                            onClick={cancelAutoNext}
                            title="Batalkan perpindahan otomatis dan tetap berada di materi saat ini"
                        >
                            <i className="fas fa-pause me-1"></i>
                            Tetap di Pelajaran Ini
                        </button>

                        <button
                            type="button"
                            className="btn btn-teal px-4 py-2 fw-bold text-white shadow-sm auto-next-center-btn-go"
                            onClick={() => confirmAutoNext()}
                            title="Langsung mulai materi selanjutnya sekarang"
                        >
                            <i className="fas fa-forward me-1"></i>
                            Lanjut Sekarang ({autoNextPrompt.secondsRemaining}s)
                        </button>
                    </div>
                </div>
            </div>
        );

        return createPortal(modalContent, portalTarget);
    };



    const startQuiz = () => {
        if (selectedQuiz?.isLoadingQuestions || !selectedQuiz?.questions) {
            Toast().fire({
                icon: 'info',
                title: 'Menyiapkan Soal Kuis...',
                text: 'Detail soal kuis sedang dimuat, mohon tunggu sebentar.'
            });
            return;
        }

        if (selectedQuiz?.quiz_type === 'pre_post_test') {
            const isPostTest = Boolean(selectedQuiz.has_pre_test || selectedQuiz.current_mode === 'post_test');
            if (isPostTest && !canTakePostTest) {
                Toast().fire({
                    icon: 'warning',
                    title: 'Post-test Terkunci',
                    text: postTestLockReason || 'Selesaikan seluruh materi kurikulum, kuis, dan gamifikasi terlebih dahulu untuk membuka Post-test.'
                });
                if (!allGamesCompleted) {
                    setActiveTab('gamification');
                    const gamificationTabBtn = document.querySelector('#gamification-tab');
                    if (gamificationTabBtn && window.bootstrap?.Tab) {
                        window.bootstrap.Tab.getOrCreateInstance(gamificationTabBtn).show();
                    }
                }
                return;
            }
        }

        // Check if there's resume data for this quiz (in case auto-resume didn't trigger)

        const resumeData = loadQuizProgress(selectedQuiz);



        if (resumeData && resumeData.timeRemaining > 0) {

            // Show resume dialog for manual quiz start

            showResumeDialog(selectedQuiz, resumeData);

        } else {

            // Start new quiz

            startNewQuiz(selectedQuiz);

        }

    };



    // Start a new quiz

    const startNewQuiz = (quiz) => {

        // Double check attempt limit on frontend (backend will also validate)

        if (!quiz?.can_attempt) {

            Toast().fire({

                icon: "error",

                title: "Batas percobaan harian tercapai (3/3). Silakan coba lagi besok."

            });

            return;

        }



        if (quiz && quiz.questions && quiz.questions.length > 0) {

            // Clear any existing timer

            if (quizTimerRef.current) {

                clearInterval(quizTimerRef.current);

                quizTimerRef.current = null;

            }



            setIsQuizActive(true);

            setQuizStartTime(Date.now());
            setIsMouseInQuizArea(true);
            setShowLeftQuizNotification(false);
            quizViolationsRef.current = 0;
            setQuizViolations(0);
            isSubmittingQuizRef.current = false;
            setTimeout(() => {
                inlineQuizContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }, 60);

            setCurrentQuestionIndex(0);

            setQuizAnswers({});
            setMarkedQuestions([]);
            markedQuestionsRef.current = [];

            const quizDurationMinutes = (quiz.duration_minutes !== null && quiz.duration_minutes !== undefined)
                ? Number(quiz.duration_minutes)
                : 15;
            const initialSeconds = quizDurationMinutes === 0 ? 0 : quizDurationMinutes * 60;
            setTimeRemaining(initialSeconds);

            setShowQuizResult(false);

            setIsTimeExpired(false);



            // Update ref for timer access

            currentQuizStateRef.current = {

                answers: {},

                questionIndex: 0,

                startTime: Date.now()

            };



            // Start timer after a brief delay

            setTimeout(() => {

                saveCounterRef.current = 0;

                quizTimerRef.current = setInterval(() => {

                    setTimeRemaining(prev => {

                        saveCounterRef.current++;



                        // Save progress every 10 seconds

                        if (saveCounterRef.current >= 10) {

                            const currentState = currentQuizStateRef.current;

                            saveQuizProgress(quiz, currentState.answers, currentState.questionIndex, prev - 1, currentState.startTime);

                            saveCounterRef.current = 0;

                        }



                        if (quizDurationMinutes === 0) {
                            return prev + 1; // Unlimited time: count upwards elapsed seconds
                        }

                        if (prev <= 1) {
                            clearInterval(quizTimerRef.current);
                            quizTimerRef.current = null;
                            setIsTimeExpired(true);



                            // Show time's up notification

                            Toast().fire({

                                icon: "warning",

                                title: "Waktu Habis!",

                                text: "Waktu kuis telah habis. Jawaban Anda akan dikirim secara otomatis.",

                                timer: 5174

                            });



                            // Auto-submit after a short delay to show the notification

                            setTimeout(() => {

                                autoSubmitQuiz();

                            }, 1500);



                            return 0;

                        }

                        return prev - 1;

                    });

                }, 1000);

            }, 500);

        } else {

            Toast().fire({

                icon: "error",

                title: "Pertanyaan kuis tidak tersedia. Silakan coba lagi."

            });

        }

    };



    // Resume an existing quiz

    const resumeQuiz = (quiz, resumeData) => {

        if (quiz && quiz.questions && quiz.questions.length > 0) {

            // Clear any existing timer

            if (quizTimerRef.current) {

                clearInterval(quizTimerRef.current);

                quizTimerRef.current = null;

            }



            setIsQuizActive(true);

            setQuizShow(true); // Fixed: was setShowQuizModal(true)

            setQuizStartTime(resumeData.startTime);

            setCurrentQuestionIndex(resumeData.currentQuestionIndex);

            setQuizAnswers(resumeData.answers);
            const restoredMarked = Array.isArray(resumeData.markedQuestions) ? resumeData.markedQuestions : [];
            setMarkedQuestions(restoredMarked);
            markedQuestionsRef.current = restoredMarked;

            const quizDurationMinutes = (quiz?.duration_minutes !== null && quiz?.duration_minutes !== undefined)
                ? Number(quiz.duration_minutes)
                : 15;

            setTimeRemaining(resumeData.timeRemaining);

            setShowQuizResult(false);

            setIsTimeExpired(false);



            // ✨ PHASE 11.168: Scroll to inline quiz container when quiz is resumed

            // ✨ PHASE 11.168a: Center quiz view vertically in viewport

            setTimeout(() => {

                if (inlineQuizContainerRef.current) {

                    inlineQuizContainerRef.current.scrollIntoView({ behavior: 'smooth', block: 'end' });

                }

            }, 100);



            // Update ref for timer access

            currentQuizStateRef.current = {

                answers: resumeData.answers,

                questionIndex: resumeData.currentQuestionIndex,

                startTime: resumeData.startTime

            };



            // Start timer with remaining time

            setTimeout(() => {

                let saveCounter = 0;

                quizTimerRef.current = setInterval(() => {

                    setTimeRemaining(prev => {

                        saveCounter++;



                        // Save progress every 10 seconds

                        if (saveCounter >= 10) {

                            const currentAnswers = quizAnswers;

                            const currentIndex = currentQuestionIndex;

                            const startTime = resumeData.startTime;

                            saveQuizProgress(quiz, currentAnswers, currentIndex, prev - 1, startTime);

                            saveCounter = 0;

                        }



                        if (quizDurationMinutes === 0) {
                            return prev + 1; // Unlimited time: count upwards elapsed seconds
                        }

                        if (prev <= 1) {
                            clearInterval(quizTimerRef.current);
                            quizTimerRef.current = null;
                            setIsTimeExpired(true);



                            // Show time's up notification

                            Toast().fire({

                                icon: "warning",

                                title: "Waktu Habis!",

                                text: "Waktu kuis telah habis. Jawaban Anda akan dikirim secara otomatis.",

                                timer: 5174

                            });



                            // Auto-submit after a short delay to show the notification

                            setTimeout(() => {

                                autoSubmitQuiz();

                            }, 1500);



                            return 0;

                        }

                        return prev - 1;

                    });

                }, 1000);

            }, 500);

        } else {

        }

    };



    const submitQuiz = async (forcedViolations = null) => {

        if (!selectedQuiz) return;
        const validForced = typeof forcedViolations === 'number' ? forcedViolations : null;
        if (isSubmittingQuizRef.current && validForced === null) return;
        isSubmittingQuizRef.current = true;

        try {

            // Clear timer first

            if (quizTimerRef.current) {

                clearInterval(quizTimerRef.current);

                quizTimerRef.current = null;

            }

            setIsQuizActive(false);
            setMarkedQuestions([]);
            markedQuestionsRef.current = [];

            const endTime = Date.now();

            const timeTaken = quizStartTime ? Math.floor((endTime - quizStartTime) / 1000) : 0;

            // Convert quizAnswers object to the format expected by backend
            const currentAnswers = currentQuizStateRef.current?.answers || quizAnswers;

            const formattedAnswers = Object.entries(currentAnswers).map(([questionId, choiceId]) => ({

                question_id: String(questionId),

                choice_id: choiceId != null ? String(choiceId) : ""

            }));

            const isPreTest = selectedQuiz.quiz_type === 'pre_post_test' && (!selectedQuiz.has_pre_test || selectedQuiz.current_mode === 'pre_test');

            const finalAttemptType = selectedQuiz.quiz_type === 'pre_post_test' ? (isPreTest ? 'pre_test' : 'post_test') : 'quiz';

            const violationsCount = validForced !== null
                ? validForced
                : (typeof quizViolationsRef.current === 'number' ? quizViolationsRef.current : 0);

            const submissionData = {
                quiz_id: selectedQuiz.quiz_id,
                answers: formattedAnswers,
                time_taken: timeTaken,
                attempt_type: finalAttemptType,
                tab_switch_violations: violationsCount
            };

            const response = await useAxios.post(`student/quiz-submit/${UserData()?.user_id}/`, submissionData);

            if (response.data) {

                setQuizResult(response.data);

                setShowQuizResult(true);

                // Clear quiz progress since quiz is completed
                clearQuizProgress(selectedQuiz);

                // Update the selected quiz with new attempt information
                if (selectedQuiz) {
                    setSelectedQuiz(prev => ({
                        ...(prev || selectedQuiz),
                        today_attempts: response.data.today_attempts,
                        attempts_count: (prev?.attempts_count ?? selectedQuiz?.attempts_count ?? 0) + 1,
                        can_attempt: response.data.can_attempt,
                        best_score: Math.max((prev?.best_score || selectedQuiz?.best_score || 0), response.data.score),
                        last_score: response.data.score,
                        points_earned: response.data.points_earned !== undefined ? response.data.points_earned : (prev?.points_earned || selectedQuiz?.points_earned),
                        best_points_earned: Math.max((prev?.best_points_earned || selectedQuiz?.best_points_earned || 0), (response.data.points_earned || 0)),
                        last_points_earned: response.data.points_earned !== undefined ? response.data.points_earned : response.data.score,
                        max_possible_points: response.data.max_possible_points || prev?.max_possible_points || selectedQuiz?.max_possible_points,
                        scoring_mode: response.data.scoring_mode || prev?.scoring_mode || selectedQuiz?.scoring_mode,
                        is_passed: response.data.passed || prev?.is_passed || selectedQuiz.is_passed,
                        last_is_passed: Boolean(response.data.passed),
                        has_pre_test: finalAttemptType === 'pre_test' ? true : (prev?.has_pre_test || selectedQuiz.has_pre_test),
                        pre_test_score: finalAttemptType === 'pre_test' ? response.data.score : (prev?.pre_test_score || selectedQuiz.pre_test_score),
                        pre_test_points_earned: finalAttemptType === 'pre_test' ? response.data.points_earned : (prev?.pre_test_points_earned || selectedQuiz.pre_test_points_earned),
                        has_post_test: finalAttemptType === 'post_test' ? true : (prev?.has_post_test || selectedQuiz.has_post_test),
                        post_test_score: finalAttemptType === 'post_test' ? response.data.score : (prev?.post_test_score || selectedQuiz.post_test_score),
                        post_test_points_earned: finalAttemptType === 'post_test' ? response.data.points_earned : (prev?.post_test_points_earned || selectedQuiz.post_test_points_earned),
                        current_mode: finalAttemptType === 'post_test' ? 'completed' : (finalAttemptType === 'pre_test' ? 'post_test' : prev?.current_mode || selectedQuiz.current_mode),
                    }));
                }

                // Immediately update quizzes list in state so post-test status is instantly reflected
                const updatedQuizzes = (quizzes || []).map(q => {
                    if (q.quiz_id === selectedQuiz?.quiz_id) {
                        return {
                            ...q,
                            today_attempts: response.data.today_attempts,
                            attempts_count: (q.attempts_count || 0) + 1,
                            can_attempt: response.data.can_attempt,
                            best_score: Math.max(q.best_score || 0, response.data.score),
                            last_score: response.data.score,
                            points_earned: response.data.points_earned !== undefined ? response.data.points_earned : q.points_earned,
                            best_points_earned: Math.max(q.best_points_earned || 0, response.data.points_earned || 0),
                            last_points_earned: response.data.points_earned !== undefined ? response.data.points_earned : response.data.score,
                            max_possible_points: response.data.max_possible_points || q.max_possible_points,
                            scoring_mode: response.data.scoring_mode || q.scoring_mode,
                            is_passed: response.data.passed || q.is_passed,
                            last_is_passed: Boolean(response.data.passed),
                            has_pre_test: finalAttemptType === 'pre_test' ? true : q.has_pre_test,
                            pre_test_score: finalAttemptType === 'pre_test' ? response.data.score : q.pre_test_score,
                            pre_test_points_earned: finalAttemptType === 'pre_test' ? response.data.points_earned : q.pre_test_points_earned,
                            has_post_test: finalAttemptType === 'post_test' ? true : q.has_post_test,
                            post_test_score: finalAttemptType === 'post_test' ? response.data.score : q.post_test_score,
                            post_test_points_earned: finalAttemptType === 'post_test' ? response.data.points_earned : q.post_test_points_earned,
                            current_mode: finalAttemptType === 'post_test' ? 'completed' : (finalAttemptType === 'pre_test' ? 'post_test' : q.current_mode),
                        };
                    }
                    return q;
                });
                setQuizzes(updatedQuizzes);

                // Immediately recalculate completion percentage with updated data to reach 100% instantly
                calculateCompletionPercentage(null, null, updatedQuizzes, course);

                // Refresh course data and quizzes from server immediately
                const currentCourseId = course?.course?.course_id || course?.course?.id || courseId || param.enrollment_id;
                if (currentCourseId) {
                    await fetchQuizzes(currentCourseId);
                }
                await fetchCourseDetail(true); // true = prevent loading state

                // ✨ Trigger Auto-Next sesuai tipe kuis yang selesai dikerjakan
                if (finalAttemptType === 'pre_test') {
                    // Pre-Test selesai -> Lanjut ke Pelajaran Pertama!
                    triggerAutoNextForPreTest();
                } else if (finalAttemptType === 'post_test') {
                    // Post-Test selesai -> Lanjut ke Sertifikat Kelulusan!
                    triggerAutoNextForPostTest();
                } else if (response.data.passed) {
                    // Kuis reguler kurikulum lulus -> Lanjut ke materi berikutnya!
                    if (selectedQuiz?.quiz_id) {
                        triggerAutoNextForQuiz(selectedQuiz.quiz_id);
                    }
                }

            }

        } catch (error) {
            console.error("Error submitting quiz:", error);

            Toast().fire({

                icon: "error",

                title: "Gagal mengirim kuis. Silakan coba lagi."

            });

            setIsQuizActive(false);
            setMarkedQuestions([]);
            markedQuestionsRef.current = [];

        } finally {
            isSubmittingQuizRef.current = false;
        }

    };



    // Auto-submit function for when time expires (less restrictive)

    const autoSubmitQuiz = async () => {

        if (!selectedQuiz) {

            return;

        }

        // For Pre-test and Post-test: score and lock ONLY occur when user clicks "Kirim Kuis"!
        if (selectedQuiz.quiz_type === 'pre_post_test') {
            setIsQuizActive(false);
            setMarkedQuestions([]);
            markedQuestionsRef.current = [];
            Toast().fire({
                icon: "warning",
                title: "Waktu Pengerjaan Selesai",
                text: "Waktu pengerjaan telah selesai. Anda dapat memeriksa jawaban dan mengklik 'Kirim Kuis' untuk menyelesaikan dan mengunci tes, atau mengulangi tes."
            });
            return;
        }

        try {

            // Clear timer first

            if (quizTimerRef.current) {

                clearInterval(quizTimerRef.current);

                quizTimerRef.current = null;

            }



            // Set quiz as inactive

            setIsQuizActive(false);
            setMarkedQuestions([]);
            markedQuestionsRef.current = [];

            const endTime = Date.now();

            const timeTaken = quizStartTime ? Math.floor((endTime - quizStartTime) / 1000) : 0;



            // Convert quizAnswers object to the format expected by backend

            const currentAnswers = currentQuizStateRef.current?.answers || quizAnswers;

            const formattedAnswers = Object.entries(currentAnswers).map(([questionId, choiceId]) => ({

                question_id: questionId,

                choice_id: choiceId.toString()

            }));



            const isPreTest = selectedQuiz.quiz_type === 'pre_post_test' && (!selectedQuiz.has_pre_test || selectedQuiz.current_mode === 'pre_test');

            const finalAttemptType = selectedQuiz.quiz_type === 'pre_post_test' ? (isPreTest ? 'pre_test' : 'post_test') : 'quiz';



            const violationsCount = typeof quizViolationsRef.current === 'number' ? quizViolationsRef.current : 0;
            const submissionData = {
                quiz_id: selectedQuiz.quiz_id,
                answers: formattedAnswers,
                time_taken: timeTaken,
                attempt_type: finalAttemptType,
                tab_switch_violations: violationsCount
            };



            const response = await useAxios.post(`student/quiz-submit/${UserData()?.user_id}/`, submissionData);



            if (response.data) {

                setQuizResult(response.data);

                setShowQuizResult(true);



                // Clear quiz progress since quiz is completed
                clearQuizProgress(selectedQuiz);

                // Update the selected quiz with new attempt information
                if (selectedQuiz) {
                    setSelectedQuiz(prev => ({
                        ...(prev || selectedQuiz),
                        today_attempts: response.data.today_attempts,
                        attempts_count: (prev?.attempts_count ?? selectedQuiz?.attempts_count ?? 0) + 1,
                        can_attempt: response.data.can_attempt,
                        best_score: Math.max((prev?.best_score || selectedQuiz?.best_score || 0), response.data.score),
                        last_score: response.data.score,
                        points_earned: response.data.points_earned !== undefined ? response.data.points_earned : (prev?.points_earned || selectedQuiz?.points_earned),
                        best_points_earned: Math.max((prev?.best_points_earned || selectedQuiz?.best_points_earned || 0), (response.data.points_earned || 0)),
                        last_points_earned: response.data.points_earned !== undefined ? response.data.points_earned : response.data.score,
                        max_possible_points: response.data.max_possible_points || prev?.max_possible_points || selectedQuiz?.max_possible_points,
                        scoring_mode: response.data.scoring_mode || prev?.scoring_mode || selectedQuiz?.scoring_mode,
                        is_passed: response.data.passed || prev?.is_passed || selectedQuiz.is_passed,
                        last_is_passed: Boolean(response.data.passed),
                        has_pre_test: finalAttemptType === 'pre_test' ? true : (prev?.has_pre_test || selectedQuiz.has_pre_test),
                        pre_test_score: finalAttemptType === 'pre_test' ? response.data.score : (prev?.pre_test_score || selectedQuiz.pre_test_score),
                        pre_test_points_earned: finalAttemptType === 'pre_test' ? response.data.points_earned : (prev?.pre_test_points_earned || selectedQuiz.pre_test_points_earned),
                        has_post_test: finalAttemptType === 'post_test' ? true : (prev?.has_post_test || selectedQuiz.has_post_test),
                        post_test_score: finalAttemptType === 'post_test' ? response.data.score : (prev?.post_test_score || selectedQuiz.post_test_score),
                        post_test_points_earned: finalAttemptType === 'post_test' ? response.data.points_earned : (prev?.post_test_points_earned || selectedQuiz.post_test_points_earned),
                        current_mode: finalAttemptType === 'post_test' ? 'completed' : (finalAttemptType === 'pre_test' ? 'post_test' : prev?.current_mode || selectedQuiz.current_mode),
                    }));
                }

                // Immediately update quizzes list in state so post-test status is instantly reflected
                const updatedQuizzes = (quizzes || []).map(q => {
                    if (q.quiz_id === selectedQuiz?.quiz_id) {
                        return {
                            ...q,
                            today_attempts: response.data.today_attempts,
                            attempts_count: (q.attempts_count || 0) + 1,
                            can_attempt: response.data.can_attempt,
                            best_score: Math.max(q.best_score || 0, response.data.score),
                            last_score: response.data.score,
                            points_earned: response.data.points_earned !== undefined ? response.data.points_earned : q.points_earned,
                            best_points_earned: Math.max(q.best_points_earned || 0, response.data.points_earned || 0),
                            last_points_earned: response.data.points_earned !== undefined ? response.data.points_earned : response.data.score,
                            max_possible_points: response.data.max_possible_points || q.max_possible_points,
                            scoring_mode: response.data.scoring_mode || q.scoring_mode,
                            is_passed: response.data.passed || q.is_passed,
                            last_is_passed: Boolean(response.data.passed),
                            has_pre_test: finalAttemptType === 'pre_test' ? true : q.has_pre_test,
                            pre_test_score: finalAttemptType === 'pre_test' ? response.data.score : q.pre_test_score,
                            pre_test_points_earned: finalAttemptType === 'pre_test' ? response.data.points_earned : q.pre_test_points_earned,
                            has_post_test: finalAttemptType === 'post_test' ? true : q.has_post_test,
                            post_test_score: finalAttemptType === 'post_test' ? response.data.score : q.post_test_score,
                            post_test_points_earned: finalAttemptType === 'post_test' ? response.data.points_earned : q.post_test_points_earned,
                            current_mode: finalAttemptType === 'post_test' ? 'completed' : (finalAttemptType === 'pre_test' ? 'post_test' : q.current_mode),
                        };
                    }
                    return q;
                });
                setQuizzes(updatedQuizzes);

                // Immediately recalculate completion percentage with updated data to reach 100% instantly
                calculateCompletionPercentage(null, null, updatedQuizzes, course);

                // Refresh course data and quizzes from server immediately
                const currentCourseId = course?.course?.course_id || course?.course?.id || courseId || param.enrollment_id;
                if (currentCourseId) {
                    await fetchQuizzes(currentCourseId);
                }
                await fetchCourseDetail(true); // true = prevent loading state

                // ✨ Trigger Auto-Next sesuai tipe kuis yang selesai dikerjakan
                if (finalAttemptType === 'pre_test') {
                    // Pre-Test selesai -> Lanjut ke Pelajaran Pertama!
                    triggerAutoNextForPreTest();
                } else if (finalAttemptType === 'post_test') {
                    // Post-Test selesai -> Lanjut ke Sertifikat Kelulusan!
                    triggerAutoNextForPostTest();
                } else if (response.data.passed) {
                    // Kuis reguler kurikulum lulus -> Lanjut ke materi berikutnya!
                    if (selectedQuiz?.quiz_id) {
                        triggerAutoNextForQuiz(selectedQuiz.quiz_id);
                    }
                }



                // Tampilkan pesan sukses untuk pengiriman otomatis

                Toast().fire({

                    icon: "info",

                    title: "Kuis Dikirim Secara Otomatis dengan Berhasil!",

                    text: "Jawaban Anda telah dikirim karena waktu telah habis.",

                    timer: 4000

                });

            }

        } catch (error) {

            Toast().fire({

                icon: "error",

                title: "Pengiriman otomatis gagal",

                text: "Gagal mengirim kuis secara otomatis. Silakan coba lagi secara manual."

            });

            setIsQuizActive(false);
            setMarkedQuestions([]);
            markedQuestionsRef.current = [];

        }

    };



    // Helper function to calculate comprehensive completion percentage including lessons, quizzes, pre-post test, and games
    const calculateCompletionPercentage = useCallback((customTotalLessons = null, customCompletedLessons = null, customQuizzesOrTotal = null, customCourseOrPassed = null) => {
        let currCourse = course;
        let currQuizzes = quizzes || [];
        let legacyTotalQuizzes = null;
        let legacyPassedQuizzes = null;

        if (Array.isArray(customQuizzesOrTotal)) {
            currQuizzes = customQuizzesOrTotal;
            if (customCourseOrPassed && typeof customCourseOrPassed === 'object' && !Array.isArray(customCourseOrPassed)) {
                currCourse = customCourseOrPassed;
            }
        } else if (typeof customQuizzesOrTotal === 'number') {
            legacyTotalQuizzes = customQuizzesOrTotal;
            if (typeof customCourseOrPassed === 'number') {
                legacyPassedQuizzes = customCourseOrPassed;
            }
        } else if (customCourseOrPassed && typeof customCourseOrPassed === 'object') {
            currCourse = customCourseOrPassed;
        }

        // 1. Lessons
        const lessonsFromCourse = currCourse?.curriculum?.reduce((total, section) => {
            const items = section.variant_items || section.items || [];
            const actualLessonItems = items.filter(it => it.item_type !== 'quiz' && it.item_type !== 'pre_test' && it.item_type !== 'post_test' && !it.quiz_id && !it.quiz);
            return total + actualLessonItems.length;
        }, 0) || (currCourse?.lectures?.length || 0);

        const totalLessons = (customTotalLessons !== null && customTotalLessons !== undefined && (customTotalLessons > 0 || lessonsFromCourse === 0))
            ? customTotalLessons
            : lessonsFromCourse;

        const completedFromCourse = new Set(currCourse?.completed_lesson?.map(cl => cl.variant_item?.variant_item_id)).size;
        const completedLessons = (customCompletedLessons !== null && customCompletedLessons !== undefined && (customCompletedLessons > 0 || totalLessons === 0))
            ? customCompletedLessons
            : completedFromCourse;

        // 2. Regular Quizzes (HANYA tipe 'quiz', JANGAN hitung pre_post_test)
        const regQuizzes = (currQuizzes || []).filter(q => q.quiz_type === 'quiz');
        const totalQuizzes = legacyTotalQuizzes !== null ? legacyTotalQuizzes : regQuizzes.length;
        const passedQuizzes = legacyPassedQuizzes !== null ? legacyPassedQuizzes : regQuizzes.filter(q => q.is_passed).length;

        // 3. Pre-Test & Post-Test
        const prePostQuizItem = (currQuizzes || []).find(q => q.quiz_type === 'pre_post_test') || null;
        const hasPrePost = Boolean(prePostQuizItem);
        const preTestTotal = hasPrePost ? 1 : 0;
        const preTestCompleted = (hasPrePost && (prePostQuizItem.has_pre_test || prePostQuizItem.current_mode === 'post_test' || prePostQuizItem.current_mode === 'completed')) ? 1 : 0;

        const postTestTotal = hasPrePost ? 1 : 0;
        const postTestCompleted = (hasPrePost && (prePostQuizItem.has_post_test || prePostQuizItem.current_mode === 'completed')) ? 1 : 0;

        // 4. Gamifikasi / Course Games
        const gamesList = currCourse?.course?.games || currCourse?.games || [];
        const totalGames = gamesList.length;
        const completedGames = gamesList.filter(g => Boolean(g.user_is_passed || (g.user_attempts_count || 0) > 0)).length;

        // Total akumulasi seluruh aktivitas kursus
        const totalItems = totalLessons + totalQuizzes + preTestTotal + postTestTotal + totalGames;
        const completedItems = completedLessons + passedQuizzes + preTestCompleted + postTestCompleted + completedGames;

        let percentageCompleted = 0;
        if (totalItems > 0) {
            percentageCompleted = Math.min(100, Math.max(0, (completedItems / totalItems) * 100));
        }

        // Jika backend secara definitif menandai progress 100%, atau semua item tuntas
        if (currCourse?.completion_percentage === 100 || (totalItems > 0 && completedItems >= totalItems)) {
            percentageCompleted = 100;
        }

        const roundedPct = Math.round(percentageCompleted);
        setCompletionPercentage(roundedPct);

        setCompletionStats({
            totalLessons,
            completedLessons,
            totalQuizzes,
            passedQuizzes,
            hasPreTest: hasPrePost,
            preTestCompleted: Boolean(preTestCompleted),
            hasPostTest: hasPrePost,
            postTestCompleted: Boolean(postTestCompleted),
            totalGames,
            completedGames,
            totalItems,
            completedItems
        });

        setIsProgressCardLoading(false);
        return roundedPct;
    }, [course, quizzes]);



    // ✨ PHASE 4.9+: Calculate total JP (Jam Pelatihan) from curriculum & course data (UU ASN No. 20/2023)
    const calculateTotalJP = (curriculum) => {
        return calculateCourseJP(course?.course || course || { curriculum });
    };



    // ✨ PHASE 7.24: Regular function - no memoization needed since we use refs for polling

    const fetchCourseDetail = async (preventLoadingState = false) => {

        if (!preventLoadingState) {

            setIsUpdatingCourse(true);

        }



        useAxios.get(`student/course-detail/${UserData()?.user_id}/${param.enrollment_id}/?include_qa=0`).then((res) => {

            setCourse(res.data);

            // Jika URL saat ini menggunakan slug atau ID selain enrollment_id resmi, selaraskan URL
            if (res.data?.enrollment_id && param.enrollment_id !== res.data.enrollment_id) {
                navigate(`/student/courses/${res.data.enrollment_id}/`, { replace: true });
            }

            if (Array.isArray(res.data.question_answer) && res.data.question_answer.length > 0) {
                setQuestions(res.data.question_answer);
            }

            setStudentReview(res.data.review);

            if (selectedGame && res.data?.course?.games) {
                const updatedSelectedGame = res.data.course.games.find(g => g.game_id === selectedGame.game_id);
                if (updatedSelectedGame) {
                    setSelectedGame(updatedSelectedGame);
                }
            }



            // ✨ PHASE 7.23+: Sync selectedConversation with fresh data when polling updates questions

            if (openedQuestionId && res.data.question_answer) {

                const updatedQuestion = res.data.question_answer.find(q => q.qa_id === openedQuestionId);

                if (updatedQuestion) {

                    setSelectedConversation(updatedQuestion);



                    // ✨ PHASE 7.23+: Update user's liked status based on fresh API data (user_liked field)

                    if (updatedQuestion.user_liked) {

                        setUserLikedQuestions(prev => new Set([...prev, updatedQuestion.qa_id]));

                    } else {

                        setUserLikedQuestions(prev => new Set([...prev].filter(id => id !== updatedQuestion.qa_id)));

                    }



                    // ✨ PHASE 7.23+: Update message likes if messages exist

                    if (updatedQuestion.messages && Array.isArray(updatedQuestion.messages)) {

                        const likedMessageIds = new Set();

                        updatedQuestion.messages.forEach(msg => {

                            if (msg.user_liked) {

                                likedMessageIds.add(msg.id);

                            }

                        });

                        setUserLikedMessages(likedMessageIds);

                    }

                }

            }



            // Calculate total lessons from curriculum more accurately (excluding quiz items)
            const totalLessons = res.data.curriculum?.reduce((total, section) => {
                const sectionItems = section.variant_items || section.items || [];
                const actualLessonItems = sectionItems.filter(it => it.item_type !== 'quiz' && !it.quiz_id && !it.quiz);
                return total + actualLessonItems.length;
            }, 0) || (res.data.lectures?.length || 0);



            // Count unique completed lessons (avoid duplicates)

            const completedLessonsSet = new Set();

            res.data.completed_lesson?.forEach(cl => {

                const itemId = cl.variant_item?.variant_item_id; // Use consistent variant_item_id

                if (itemId) {

                    completedLessonsSet.add(itemId.toString());

                }

            });

            const completedLessons = completedLessonsSet.size;



            // Store course ID for quiz operations
            const currentCourseId = res.data.course?.course_id || res.data.course?.id;
            setCourseId(currentCourseId);

            // Jika backend sudah menandai kelulusan tuntas (100%), set langsung
            if (res.data.completion_percentage === 100) {
                setCompletionPercentage(100);
            }

            // Fetch quizzes and calculate completion percentage after quizzes are loaded
            if (currentCourseId) {
                fetchQuizzes(currentCourseId, totalLessons, completedLessons);
            } else {
                // No quizzes, just calculate based on lessons
                setQuizzesLoaded(true);
                calculateCompletionPercentage(totalLessons, completedLessons, null, res.data);
            }
        }).catch((error) => {
            setQuizzesLoaded(true);
            setCertificateCheckCompleted(true);
            Toast().fire({

                icon: "error",

                title: "Gagal memuat detail kursus",

                text: "Silakan segarkan halaman untuk mencoba lagi.",

                timer: 4000

            });

        }).finally(() => {

            setIsUpdatingCourse(false);

        });

    };  // ✨ PHASE 7.24: Regular function version - refs will hold latest implementation

    const fetchForumQuestionsOnly = async (pageToLoad = 1, append = false) => {
        const targetCourseId = course?.course?.course_id || course?.course?.id || courseId;
        if (!targetCourseId) {
            if (fetchCourseDetailRef.current) {
                await fetchCourseDetailRef.current(true);
            }
            return;
        }
        try {
            if (append) {
                setIsLoadingMoreQA(true);
            }
            const query = append
                ? `page=${pageToLoad}&page_size=20`
                : `page=1&page_size=${Math.max(20, qaPage * 20)}`;
            const res = await useAxios.get(`student/question-answer-list-create/${targetCourseId}/?${query}`);
            const qaList = Array.isArray(res.data) ? res.data : (res.data?.results || []);
            setQaHasMore(Boolean(res.data?.next));
            if (append) {
                setQaPage(pageToLoad);
                setQuestions(prev => {
                    const existingIds = new Set(prev.map(q => q.qa_id));
                    const nextItems = qaList.filter(q => !existingIds.has(q.qa_id));
                    return [...prev, ...nextItems];
                });
            } else {
                setQuestions(qaList);
            }

            if (openedQuestionId) {
                const updatedQuestion = qaList.find(q => q.qa_id === openedQuestionId);
                if (updatedQuestion) {
                    setSelectedConversation(updatedQuestion);
                    if (updatedQuestion.user_liked) {
                        setUserLikedQuestions(prev => new Set([...prev, updatedQuestion.qa_id]));
                    } else {
                        setUserLikedQuestions(prev => new Set([...prev].filter(id => id !== updatedQuestion.qa_id)));
                    }
                    if (Array.isArray(updatedQuestion.messages)) {
                        const likedMessageIds = new Set();
                        updatedQuestion.messages.forEach(msg => {
                            if (msg.user_liked) {
                                likedMessageIds.add(msg.id);
                            }
                        });
                        setUserLikedMessages(likedMessageIds);
                    }
                }
            }
        } catch (error) {
            // Silently fail - polling is best-effort
        } finally {
            if (append) {
                setIsLoadingMoreQA(false);
            }
        }
    };



    // Quiz Resume Functions

    const saveQuizProgress = (quizData, answers, currentIndex, timeLeft, startTime, customMarked = null) => {

        // Validate inputs

        if (!quizData || !quizData.quiz_id || !UserData()?.user_id) {

            return;

        }



        if (timeLeft <= 0) {

            return;

        }



        const progressData = {

            quiz: quizData,

            answers: answers || {},

            markedQuestions: customMarked !== null ? customMarked : (markedQuestionsRef.current || []),

            currentQuestionIndex: currentIndex || 0,

            timeRemaining: timeLeft,

            startTime: startTime || Date.now(),

            courseId: courseId,

            userId: UserData().user_id,

            timestamp: Date.now(),

            version: "1.0" // For future compatibility

        };



        const progressKey = `quiz_progress_${UserData().user_id}_${quizData.quiz_id}`;



        try {

            localStorage.setItem(progressKey, JSON.stringify(progressData));

        } catch (error) {



            // If storage is full, try to clean up old quiz progress

            if (error.name === "QuotaExceededError") {

                cleanupOldQuizProgress();

                try {

                    localStorage.setItem(progressKey, JSON.stringify(progressData));

                } catch (retryError) {

                }

            }

        }

    };



    // Cleanup function for old quiz progress

    const cleanupOldQuizProgress = () => {

        const maxAge = 2 * 60 * 60 * 1000; // 2 hours

        const keys = Object.keys(localStorage);

        let cleanedCount = 0;



        keys.forEach(key => {

            if (key.startsWith("quiz_progress_")) {

                try {

                    const data = localStorage.getItem(key);

                    if (data) {

                        const parsed = JSON.parse(data);

                        if (Date.now() - parsed.timestamp > maxAge) {

                            localStorage.removeItem(key);

                            cleanedCount++;

                        }

                    }

                } catch (error) {

                    // Remove corrupted data

                    localStorage.removeItem(key);

                    cleanedCount++;

                }

            }

        });

    };



    const loadQuizProgress = (quizData) => {

        // Handle both quiz objects and quiz IDs

        const quizId = typeof quizData === "string" ? quizData : quizData?.quiz_id;

        if (!quizId) {

            return null;

        }



        const progressKey = `quiz_progress_${UserData()?.user_id}_${quizId}`;

        const savedProgress = localStorage.getItem(progressKey);



        if (savedProgress) {

            try {

                const progressData = JSON.parse(savedProgress);



                // Validate progress data structure

                const isValidData = progressData &&

                    typeof progressData.timeRemaining === "number" &&

                    typeof progressData.currentQuestionIndex === "number" &&

                    progressData.answers &&

                    progressData.quiz &&

                    progressData.startTime;



                if (!isValidData) {

                    localStorage.removeItem(progressKey);

                    return null;

                }



                // Check if progress is from the last 2 hours (quiz session timeout)

                const maxAge = 2 * 60 * 60 * 1000; // 2 hours in milliseconds



                if (Date.now() - progressData.timestamp <= maxAge && progressData.timeRemaining > 0) {

                    return progressData;

                } else {

                    localStorage.removeItem(progressKey);

                }

            } catch (error) {

                localStorage.removeItem(progressKey); // Clean up corrupted data

            }

        }



        return null;

    };



    // Helper function to check if a quiz has saved progress (for resume functionality)

    const hasQuizProgress = (quizData) => {

        const quizId = typeof quizData === "string" ? quizData : quizData?.quiz_id;

        if (!quizId) return false;



        const progressKey = `quiz_progress_${UserData()?.user_id}_${quizId}`;

        const savedProgress = localStorage.getItem(progressKey);



        if (savedProgress) {

            try {

                const progressData = JSON.parse(savedProgress);



                // Check if progress is valid and not expired (2 hours)

                const maxAge = 2 * 60 * 60 * 1000; // 2 hours in milliseconds

                const isValidData = progressData &&

                    typeof progressData.timeRemaining === "number" &&

                    typeof progressData.currentQuestionIndex === "number" &&

                    progressData.answers &&

                    progressData.quiz &&

                    progressData.startTime;



                const isNotExpired = Date.now() - progressData.timestamp <= maxAge;

                const hasTimeLeft = progressData.timeRemaining > 0;



                if (isValidData && isNotExpired && hasTimeLeft) {

                    return true;

                }

            } catch (error) {

            }

        }



        return false;

    };



    const clearQuizProgress = (quizData) => {

        // Handle both quiz objects and quiz IDs

        const quizId = typeof quizData === "string" ? quizData : quizData?.quiz_id;

        if (!quizId) return;



        const progressKey = `quiz_progress_${UserData()?.user_id}_${quizId}`;

        localStorage.removeItem(progressKey);

    };



    const checkForResumeableQuiz = (availableQuizzes = null) => {

        // Check if there's a resumeable quiz when component mounts

        if (!UserData()?.user_id) {

            return;

        }



        const quizzesToCheck = availableQuizzes || quizzes;



        if (!quizzesToCheck || quizzesToCheck.length === 0) {

            return;

        }



        // Check all stored quiz progress for this user

        Object.keys(localStorage).forEach(key => {

            if (key.startsWith(`quiz_progress_${UserData().user_id}_`)) {

                const savedProgress = localStorage.getItem(key);

                if (savedProgress) {

                    try {

                        const progressData = JSON.parse(savedProgress);

                        const maxAge = 2 * 60 * 60 * 1000; // 2 hours



                        if (Date.now() - progressData.timestamp <= maxAge) {

                            const matchingQuiz = quizzesToCheck.find(q => q.quiz_id === progressData.quiz.quiz_id);

                            if (matchingQuiz) {

                                progressData.quiz = matchingQuiz;

                                setQuizResumeData(progressData);



                                showResumeDialog(matchingQuiz, progressData);

                                return;

                            }

                        } else {

                            localStorage.removeItem(key);

                        }

                    } catch (error) {

                        localStorage.removeItem(key); // Clean up corrupted data

                    }

                }

            }

        });

    };



    const showResumeDialog = (quiz, resumeData) => {

        Swal.fire({

            title: "Lanjutkan Kuis?",

            html: `

                <div class="swal-resume-container">

                    <p class="swal-resume-title"><strong>Anda memiliki percobaan kuis yang belum selesai:</strong></p>

                    <div class="swal-resume-content">

                        <p class="swal-resume-item"><strong>📝 Kuis:</strong> ${quiz.title}</p>

                        <p class="swal-resume-item"><strong>⏰ Waktu Tersisa:</strong> ${Math.floor(resumeData.timeRemaining / 60)}:${(resumeData.timeRemaining % 60).toString().padStart(2, "0")}</p>

                        <p class="swal-resume-item"><strong>📊 Kemajuan:</strong> Pertanyaan ${resumeData.currentQuestionIndex + 1} dari ${quiz.questions.length}</p>

                        <p class="swal-resume-item"><strong>📅 Dimulai:</strong> ${new Date(resumeData.startTime).toLocaleString()}</p>

                        <p class="swal-resume-hint">💡 Kemajuan Anda telah disimpan secara otomatis</p>

                    </div>

                </div>

            `,

            showCancelButton: true,

            confirmButtonText: "🔄 Lanjutkan Kuis",

            cancelButtonText: "🆕 Mulai Kuis Baru",

            confirmButtonColor: "#28a745",

            cancelButtonColor: "#dc3545",

            width: "500px",

            customClass: {

                popup: "quiz-resume-dialog",

                title: "quiz-resume-title",

                htmlContainer: "quiz-resume-content"

            }

        }).then((result) => {

            if (result.isConfirmed) {

                // Resume the quiz

                setSelectedQuiz(quiz);

                resumeQuiz(quiz, resumeData);

            } else if (result.isDismissed) {

                // Clear old data and allow starting fresh

                clearQuizProgress(quiz);

                setSelectedQuiz(quiz);

                Toast().fire({

                    icon: "info",

                    title: "Kemajuan sebelumnya dihapus",

                    text: "Anda sekarang dapat memulai percobaan kuis yang baru."

                });

            }

        });

    };



    const fetchQuizzes = async (courseId, totalLessons = null, completedLessons = null) => {
        if (!courseId) {
            setQuizzesLoaded(true);
            return [];
        }

        const apiUrl = `student/quiz-list/${UserData()?.user_id}/${courseId}/`;

        try {
            const res = await useAxios.get(apiUrl);
            const quizList = Array.isArray(res.data) ? res.data : [];
            setQuizzes(quizList);
            setQuizzesLoaded(true);

            // Recalculate completion percentage using fresh quiz list from backend
            calculateCompletionPercentage(totalLessons, completedLessons, quizList, course);
            return quizList;
        } catch (error) {
            console.error("Error fetching quizzes:", error);
            setQuizzesLoaded(true);
            // Still calculate completion with lessons only if quiz fetch fails
            calculateCompletionPercentage(totalLessons, completedLessons, null, course);
            return [];
        }
    };



    // ✨ PHASE 11.202: Listen for lesson completion event from modal to refetch course data

    useEffect(() => {

        const handleLessonAnsweredCorrectly = async (event) => {

            const { variantItemId } = event.detail;

            console.log(`[CourseDetail] Event received: Lesson ${variantItemId} answered correctly - refetching course data`);

            console.log(`[PHASE 12.16] 🎯 Event triggered for lesson ID: ${variantItemId}`);



            // ✨ PHASE 44: CRITICAL FIX - Increased from 500ms to 1000ms

            // Backend wraps answer + completion in single transaction (transaction.atomic)

            // Database needs time to fully commit both records before we query

            // 500ms was insufficient on slower systems, causing race condition where

            // answer record not visible when serializer queries for it

            setTimeout(async () => {

                try {

                    console.log(`[PHASE 44] ⏳ Fetching course detail after 1000ms delay (answer + completion transaction committed)...`);

                    await fetchCourseDetail(true);  // true = prevent loading state

                    console.log('[CourseDetail] ✅ Course data refreshed after correct answer');

                    console.log(`[PHASE 44] 📊 Course data updated. Checking completed_lesson array...`);



                } catch (error) {

                    console.error('[CourseDetail] Error refetching course data:', error);

                }

            }, 1000);

        };



        window.addEventListener('lessonAnsweredCorrectly', handleLessonAnsweredCorrectly);



        return () => {

            window.removeEventListener('lessonAnsweredCorrectly', handleLessonAnsweredCorrectly);

        };

    }, []);



    useEffect(() => {

        fetchCourseDetail();

        fetchQAReports(); // ✨ PHASE 7.16: Load user's submitted Q&A reports



        // Debug helper - add a test function to window for testing resume functionality

        window.testQuizResume = (quizId) => {

            const testProgress = {

                quiz: { quiz_id: quizId, title: "Test Quiz", questions: [{ question_id: "123" }] },

                answers: { "123": "456" },

                currentQuestionIndex: 0,

                timeRemaining: 300,

                startTime: Date.now() - 60000,

                courseId: courseId,

                userId: UserData()?.user_id,

                timestamp: Date.now(),

                version: "1.0"

            };

            const key = `quiz_progress_${UserData()?.user_id}_${quizId}`;

            localStorage.setItem(key, JSON.stringify(testProgress));

            checkForResumeableQuiz(quizzes);

        };



        window.debugQuizResume = () => {

            quizzes.forEach(quiz => {

                const hasProgress = hasQuizProgress(quiz);

            });



            checkForResumeableQuiz(quizzes);

        };



        window.clearAllQuizProgress = () => {

            const keys = Object.keys(localStorage).filter(k => k.startsWith("quiz_progress_"));

            keys.forEach(key => localStorage.removeItem(key));

        };



        // checkForResumeableQuiz will be called after quizzes are loaded

    }, []);



    // Legacy auto-select replaced by intelligent 6-tier auto-focus hook



    // ✨ PHASE 7.16+: Refetch Q&A reports whenever questions load

    useEffect(() => {

        if (questions && questions.length > 0) {

            // Small delay to ensure data is ready

            setTimeout(() => {

                fetchQAReports();  // ✨ PHASE 7.24: fetchQAReports is now memoized

            }, 100);

        }

    }, [questions.length]);  // ✨ PHASE 7.24: fetchQAReports is regular function, not in dependencies



    // ✨ PHASE 7.16+: Set currentReportData when modal opens and reports are ready

    useEffect(() => {

        if (showQAReportModal && reportingQAId && qaReports) {

            let report = null;

            if (reportingQAType === 'question') {

                report = qaReports?.question_reports?.find(r => r.question__qa_id === reportingQAId);

            } else {

                report = qaReports?.message_reports?.find(r => r.message__qa_id === reportingQAId);

            }



            if (report) {

                setCurrentReportData(report);

            }

        }

    }, [showQAReportModal, reportingQAId, qaReports]);



    // ✨ PHASE 7.16+: Refetch Q&A reports when courseId becomes available

    useEffect(() => {

        if (courseId) {

            fetchQAReports();

        }

    }, [courseId]);



    // Cleanup timer on component unmount

    useEffect(() => {

        return () => {

            if (quizTimerRef.current) {

                clearInterval(quizTimerRef.current);

                quizTimerRef.current = null;

            }

        };

    }, []);



    // ✨ PHASE 4.233: Prevent page scroll when quiz is active

    useEffect(() => {
        if (isQuizActive) {
            // Tandai body bahwa kuis/pre-test/post-test sedang aktif & sembunyikan asisten AI
            document.body.classList.add('lms-quiz-active');
            window.dispatchEvent(new CustomEvent('lms-quiz-status-change', { detail: { isQuizActive: true } }));

            return () => {
                document.body.classList.remove('lms-quiz-active');
                window.dispatchEvent(new CustomEvent('lms-quiz-status-change', { detail: { isQuizActive: false } }));
                document.body.style.overflow = 'unset';
            };
        } else {
            document.body.classList.remove('lms-quiz-active');
            window.dispatchEvent(new CustomEvent('lms-quiz-status-change', { detail: { isQuizActive: false } }));
        }
    }, [isQuizActive]);



    // ✨ PHASE 4.103: Block LEFT/RIGHT arrow keys on the entire course page



    const handleColorChange = (color) => {

        // Validate color format

        const isValidColor = /^#([A-Fa-f0-9]{6}|[A-Fa-f0-9]{3})$/.test(color);

        const validColor = isValidColor ? color : "#f39c12";



        setCreateNote({

            ...createNote,

            color: validColor

        });

        setSelectedNoteColor(validColor);

    };



    // Helper function to generate color variations

    const getColorVariations = (color) => {

        // Fallback to default orange if color is invalid

        if (!color || typeof color !== "string") {

            color = "#f39c12";

        }



        const hexToRgb = (hex) => {

            // Clean the hex value

            hex = hex.replace("#", "");

            if (hex.length === 3) {

                hex = hex.split("").map(char => char + char).join("");

            }



            const result = /^([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);

            return result ? {

                r: parseInt(result[1], 16),

                g: parseInt(result[2], 16),

                b: parseInt(result[3], 16)

            } : null;

        };



        const rgb = hexToRgb(color);

        if (!rgb) {

            // Fallback color variations if parsing fails

            return {

                light: "rgba(243, 156, 18, 0.2)",

                hover: "rgba(243, 156, 18, 0.13)",

                shadow: "rgba(243, 156, 18, 0.3)"

            };

        }



        return {

            light: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.2)`,

            hover: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.13)`,

            shadow: `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.3)`

        };

    };



    const handleSubmitCreateNote = async (e) => {

        e.preventDefault();



        // Validate required fields

        if (!createNote.title?.trim()) {

            Toast().fire({

                icon: "error",

                title: "Silakan masukkan judul catatan",

            });

            return;

        }



        if (!createNote.note?.trim()) {

            Toast().fire({

                icon: "error",

                title: "Silakan masukkan konten catatan",

            });

            return;

        }



        const formdata = new FormData();

        formdata.append("user_id", UserData()?.user_id);

        formdata.append("enrollment_id", param.enrollment_id);

        formdata.append("title", createNote.title.trim());

        formdata.append("note", createNote.note.trim());

        formdata.append("color", createNote.color || "#f39c12");

        // ✨ PHASE 11.160: Include optional lesson context

        if (currentNoteVariantContext?.variant_id) {

            formdata.append("variant_id", currentNoteVariantContext.variant_id);

        }

        if (currentNoteVariantContext?.variant_item_id) {

            formdata.append("variant_item_id", currentNoteVariantContext.variant_item_id);

        }



        try {

            await useAxios.post(`student/course-note/${UserData()?.user_id}/${param.enrollment_id}/`, formdata).then((res) => {

                fetchCourseDetail();

                setCreateNote({ title: "", note: "", color: "#f39c12" });

                setSelectedNoteColor("#f39c12");

                setCurrentNoteVariantContext(null);  // ✨ PHASE 11.160: Reset lesson context

                handleNoteClose(); // Close modal after successful creation

                Toast().fire({

                    icon: "success",

                    title: "Catatan berhasil dibuat",

                });

            });

        } catch (error) {

            Toast().fire({

                icon: "error",

                title: "Gagal membuat catatan. Silakan coba lagi.",

            });

        }

    };



    const handleSubmitEditNote = (e, noteId) => {

        e.preventDefault();



        // Validate required fields

        if (!createNote.title?.trim()) {

            Toast().fire({

                icon: "error",

                title: "Silakan masukkan judul catatan",

            });

            return;

        }



        if (!createNote.note?.trim()) {

            Toast().fire({

                icon: "error",

                title: "Silakan masukkan konten catatan",

            });

            return;

        }



        const formdata = new FormData();

        formdata.append("user_id", UserData()?.user_id);

        formdata.append("enrollment_id", param.enrollment_id);

        formdata.append("title", createNote.title.trim());

        formdata.append("note", createNote.note.trim());

        formdata.append("color", createNote.color || "#f39c12");

        // ✨ PHASE 11.160: Include optional lesson context

        if (currentNoteVariantContext?.variant_id) {

            formdata.append("variant_id", currentNoteVariantContext.variant_id);

        }

        if (currentNoteVariantContext?.variant_item_id) {

            formdata.append("variant_item_id", currentNoteVariantContext.variant_item_id);

        }



        useAxios.patch(`student/course-note-detail/${UserData()?.user_id}/${param.enrollment_id}/${noteId}/`, formdata).then((res) => {

            fetchCourseDetail();

            handleNoteClose();

            Toast().fire({

                icon: "success",

                title: "Catatan berhasil diperbarui",

            });

        }).catch((error) => {

            Toast().fire({

                icon: "error",

                title: "Gagal memperbarui catatan. Silakan coba lagi.",

            });

        });

    };



    const handleDeleteNote = (noteId) => {

        useAxios.delete(`student/course-note-detail/${UserData()?.user_id}/${param.enrollment_id}/${noteId}/`).then((res) => {

            fetchCourseDetail();

            Toast().fire({

                icon: "success",

                title: "Catatan berhasil dihapus",

            });

        });

    };



    const handleMessageChange = (event) => {

        setCreateMessage({

            ...createMessage,

            [event.target.name]: event.target.value,

        });



        // ✨ PHASE 7.14: Auto-resize textarea on input

        if (questionTextareaRef.current && event.target.name === 'message') {

            const textarea = questionTextareaRef.current;

            textarea.style.height = 'auto';

            textarea.style.height = Math.min(textarea.scrollHeight, 400) + 'px';  // Max height 400px

        }

    };



    const handleSaveQuestion = async (e) => {

        e.preventDefault();

        const formdata = new FormData();



        formdata.append("course_id", course.course?.id);

        formdata.append("user_id", UserData()?.user_id);

        formdata.append("title", createMessage.title);

        formdata.append("message", createMessage.message);

        // ✨ PHASE 7.7: Send lesson context to backend for proper organization and filtering

        if (currentVariantContext?.variant_item_id) {

            formdata.append("variant_item_id", currentVariantContext.variant_item_id);

        }

        // ✨ Pilar 3: Send attached video timestamp if set

        if (attachedTimestamp !== null && attachedTimestamp !== undefined) {

            formdata.append("video_timestamp", attachedTimestamp);

        }

        if (questionAttachment) {

            formdata.append("file", questionAttachment);

            formdata.append("file_name", questionAttachment.name);

        }



        await useAxios.post(`student/question-answer-list-create/${course.course?.id}/`, formdata).then((res) => {

            fetchForumQuestionsOnly(1, false);
            fetchCourseDetail(true);

            setCreateMessage({

                title: "",

                message: "",

            });

            setQuestionAttachment(null);

            setIsCompressingQuestionAttachment(false);

            setAttachedTimestamp(null);

            setQuestionPreviewMode(false);

            handleQuestionClose();

            Toast().fire({

                icon: "success",

                title: "Pertanyaan berhasil dibuat",

            });

        });

    };



    const sendNewMessage = async (e, customAttachment = null, onClearAttachment = null) => {

        e.preventDefault();



        if (isSubmittingReply) return;



        if (!selectedConversation) {

            Toast().fire({

                icon: "error",

                title: "Silakan pilih percakapan terlebih dahulu",

            });

            return;

        }



        const trimmedMsg = (createMessage.message || "").trim();

        if (!trimmedMsg && !customAttachment) {

            Toast().fire({

                icon: "error",

                title: "Silakan masukkan pesan atau lampirkan gambar/file"

            });

            return;

        }



        const formdata = new FormData();

        formdata.append("course_id", course.course?.id);

        formdata.append("user_id", UserData()?.user_id);

        formdata.append("message", createMessage.message || "");

        formdata.append("qa_id", selectedConversation?.qa_id);

        if (customAttachment) {

            formdata.append("file", customAttachment);

            formdata.append("file_name", customAttachment.name);

        }



        try {

            setIsSubmittingReply(true);

            const response = await useAxios.post("student/question-answer-message-create/", formdata);

            if (onClearAttachment) {

                onClearAttachment();

            }



            // Update the selected conversation with new message data

            if (response.data.question) {

                setSelectedConversation(response.data.question);

                // ✨ Instantly update local questions state so count & cards reflect immediately

                setQuestions(prev => prev.map(q =>

                    q.qa_id === selectedConversation.qa_id ? response.data.question : q

                ));

                fetchCourseDetail(true);



                // ✨ Smoothly scroll to the newest reply

                setTimeout(() => {

                    const repliesContainer = document.querySelector('.forum-replies-list');

                    if (repliesContainer && repliesContainer.lastElementChild) {

                        repliesContainer.lastElementChild.scrollIntoView({ behavior: 'smooth', block: 'nearest' });

                    }

                }, 150);

            }



            // Clear the message input & reset preview

            setCreateMessage({

                title: "",

                message: "",

            });

            setReplyPreviewMode(false);



        } catch (error) {

            Toast().fire({

                icon: "error",

                title: "Gagal mengirim pesan"

            });

        } finally {

            setIsSubmittingReply(false);

        }

    };



    // ✨ PHASE 7.16+PHASE 7.24: Fetch Q&A Reports - Regular function (not memoized, refs will hold latest)

    const fetchQAReports = async () => {

        try {

            const userData = UserData();



            if (!userData?.id && !userData?.user_id) {

                return;

            }



            const userId = userData?.id || userData?.user_id;

            // ✨ Use courseId from state (populated by fetchCourseDetail), not URL params

            const crsId = courseId;

            if (!crsId || !userId) {
                return;
            }

            const res = await useAxios.get(`student/qa-reports/${crsId}/?user_id=${userId}`);

            const reports = res.data;



            // Ensure data structure is correct

            const normalizedReports = {

                question_reports: reports?.question_reports || [],

                message_reports: reports?.message_reports || []

            };



            setQaReports(normalizedReports);

        } catch (error) {

            // Q&A reports fetch error - silently fail

        }

    };  // ✨ PHASE 7.24: Regular function version - refs will hold latest implementation



    // ✨ PHASE 7.16+: Enhanced Q&A Report Modal Handlers - Check for existing report to show feedback

    const handleOpenQAReportModal = (question, type = 'question') => {

        setReportingQAId(question.qa_id);

        setReportingQAType(type);

        setShowQAReportModal(true);



        console.log("[handleOpenQAReportModal] Opening modal for:", { qaId: question.qa_id, type, qaReports });



        // ✨ PHASE 7.16+: Check if user already has a report for this item

        let existingReport = null;



        if (type === 'question') {

            console.log("[handleOpenQAReportModal] Searching question_reports for:", question.qa_id);

            console.log("[handleOpenQAReportModal] Available question reports:", qaReports?.question_reports);



            existingReport = qaReports?.question_reports?.find(r => {

                console.log(`[handleOpenQAReportModal] Comparing ${r.question__qa_id} === ${question.qa_id}: ${r.question__qa_id === question.qa_id}`);

                return r.question__qa_id === question.qa_id;

            });

        } else {

            console.log("[handleOpenQAReportModal] Searching message_reports for:", question.qa_id);

            console.log("[handleOpenQAReportModal] Available message reports:", qaReports?.message_reports);



            existingReport = qaReports?.message_reports?.find(r => {

                console.log(`[handleOpenQAReportModal] Comparing ${r.message__qa_id} === ${question.qa_id}: ${r.message__qa_id === question.qa_id}`);

                return r.message__qa_id === question.qa_id;

            });

        }



        console.log("[handleOpenQAReportModal] Found existing report:", existingReport);



        if (existingReport) {

            // Show existing report feedback

            setCurrentReportData(existingReport);

            setQaReportReason('');

            setQaReportDescription('');

            console.log("[handleOpenQAReportModal] Setting current report data:", existingReport);

        } else {

            // Show form for new report

            setCurrentReportData(null);

            setQaReportReason('');

            setQaReportDescription('');

            console.log("[handleOpenQAReportModal] No existing report, showing form");

        }

    };



    // ✨ PHASE 7.16: Helper function to check if a Q&A item has been reported by current user

    const isQAItemReported = (qaId) => {

        const question_reports = qaReports?.question_reports || [];

        const message_reports = qaReports?.message_reports || [];

        return question_reports.some(r => r.question__qa_id === qaId) ||

            message_reports.some(r => r.message__qa_id === qaId);

    };



    // ✨ PHASE 7.16+: Helper function to get report status for a Q&A item

    const getQAReportStatus = (qaId, type = 'question') => {

        if (type === 'question') {

            return qaReports?.question_reports?.find(r => r.question__qa_id === qaId);

        } else {

            return qaReports?.message_reports?.find(r => r.message__qa_id === qaId);

        }

    };



    const handleOpenQAMessageReportModal = (message) => {

        setReportingQAId(message.qa_id);

        setReportingQAType('message');

        setShowQAReportModal(true);



        // ✨ PHASE 7.16+: Check if user already has a report for this message

        const existingReport = qaReports.message_reports?.find(r => r.message__qa_id === message.qa_id);

        if (existingReport) {

            setCurrentReportData(existingReport);

            setQaReportReason('');

            setQaReportDescription('');

        } else {

            setCurrentReportData(null);

            setQaReportReason('');

            setQaReportDescription('');

        }

    };



    const handleCloseQAReportModal = () => {

        console.log("[handleCloseQAReportModal] Closing modal");



        // ✨ PHASE 7.16+: If report is reviewed (not pending), mark case as closed for this session

        if (currentReportData && currentReportData.status !== 'pending') {

            console.log("[handleCloseQAReportModal] Report is reviewed, marking case as closed");

            setClosedReports(prev => new Set([...prev, currentReportData.id]));

            console.log("[handleCloseQAReportModal] Case marked closed - user cannot edit or interact with it");

        }



        setShowQAReportModal(false);

        setReportingQAId(null);

        setReportingQAType('question');

        setQaReportReason('');

        setQaReportDescription('');

        setCurrentReportData(null);  // ✨ PHASE 7.16+: Clear current report data on close

        setEditingReportId(null);  // ✨ PHASE 7.16+: Clear editing state

        console.log("[handleCloseQAReportModal] Modal state cleared");

    };



    const handleEditQAReport = () => {

        console.log("[handleEditQAReport] Entering edit mode for Q&A report", currentReportData);

        // Load previous report data into form fields

        if (currentReportData) {

            setQaReportReason(currentReportData.reason || '');

            setQaReportDescription(currentReportData.description || '');

            setEditingReportId(currentReportData.id);  // ✨ PHASE 7.16+: Track the report ID being edited

            console.log("[handleEditQAReport] Form loaded with previous data, ready for re-submission");

        }

    };



    const handleSubmitQAReport = async () => {

        if (!qaReportReason.trim()) {

            Toast().fire({

                icon: "warning",

                title: "Silakan pilih alasan laporan",

            });

            return;

        }



        setReportingQA(true);



        try {

            const userData = UserData();

            if (!userData?.id && !userData?.user_id) {

                throw new Error("User ID not found");

            }



            // ✨ PHASE 7.16+: Use editingReportId for PUT requests, reportingQAId for POST requests

            const urlId = editingReportId || reportingQAId;

            const endpoint = reportingQAType === 'message'

                ? `student/question-answer-message-report/${urlId}/`

                : `student/question-answer-report/${urlId}/`;



            // ✨ PHASE 7.16+: Handle both new reports (POST) and edited reports (PUT)

            if (editingReportId) {

                // Update existing report and reset status to "pending"

                await useAxios.put(endpoint, {

                    user_id: userData?.user_id || userData?.id,

                    reason: qaReportReason,

                    description: qaReportDescription,

                    status: 'pending',  // Reset to pending review

                });

                console.log("[handleSubmitQAReport] Report updated with status reset to 'pending'");

            } else {

                // Create new report

                await useAxios.post(endpoint, {

                    user_id: userData?.user_id || userData?.id,

                    reason: qaReportReason,

                    description: qaReportDescription,

                });

                console.log("[handleSubmitQAReport] New report created");

            }



            Toast().fire({

                icon: "success",

                title: editingReportId ? "Laporan berhasil diperbarui!" : "Laporan berhasil dikirim!",

                text: editingReportId ? "Laporan Anda telah diperbarui dan menunggu tinjauan ulang." : "Admin akan meninjau laporan Anda dalam waktu singkat.",

            });



            // ✨ PHASE 7.16+: Close modal first, then refetch and reopen to show status

            console.log("[handleSubmitQAReport] Closing modal first");

            setShowQAReportModal(false);



            setTimeout(() => {

                console.log("[handleSubmitQAReport] Fetching fresh reports after 500ms");

                fetchQAReports();



                // Reopen modal with the new report status

                setTimeout(() => {

                    console.log("[handleSubmitQAReport] Reopening modal to show report status");

                    const qaIdValue = reportingQAId;

                    const typeValue = reportingQAType;



                    setReportingQAId(qaIdValue);

                    setReportingQAType(typeValue);

                    setShowQAReportModal(true);

                    setQaReportReason('');

                    setQaReportDescription('');

                    setEditingReportId(null);  // ✨ PHASE 7.16+: Clear editing state after successful submission



                    console.log("[handleSubmitQAReport] Modal reopened - should show report status");

                }, 600);

            }, 100);

        } catch (error) {

            console.error("Error submitting Q&A report:", error);

            if (error.response?.data?.error) {

                Toast().fire({

                    icon: "error",

                    title: error.response.data.error,

                });

            } else {

                Toast().fire({

                    icon: "error",

                    title: "Gagal mengirim laporan. Silakan coba lagi.",

                });

            }

        } finally {

            setReportingQA(false);

        }

    };



    // ✨ PHASE 7.16: Like question handler

    const handleLikeQuestion = async (question) => {

        try {

            const userId = UserData()?.user_id;

            const isCurrentlyLiked = userLikedQuestions.has(question.qa_id);



            // ✨ PHASE 7.23: Optimistically update UI before API response

            if (isCurrentlyLiked) {

                // Unliking

                setUserLikedQuestions(prev => new Set([...prev].filter(id => id !== question.qa_id)));



                // ✨ PHASE 7.24: Update underlying questions state to keep in sync

                setQuestions(prev => prev.map(q =>

                    q.qa_id === question.qa_id

                        ? { ...q, likes_count: Math.max(0, (q.likes_count || 0) - 1), user_liked: false }

                        : q

                ));



                setFilteredQuestions(prev => prev.map(q =>

                    q.qa_id === question.qa_id

                        ? { ...q, likes_count: Math.max(0, (q.likes_count || 0) - 1), user_liked: false }

                        : q

                ));

                // ✨ PHASE 7.24: Sync selectedConversation if viewing this question

                if (selectedConversation?.qa_id === question.qa_id) {

                    setSelectedConversation(prev => ({

                        ...prev,

                        likes_count: Math.max(0, (prev.likes_count || 0) - 1),

                        user_liked: false

                    }));

                }

            } else {

                // Liking

                setUserLikedQuestions(prev => new Set([...prev, question.qa_id]));



                // ✨ PHASE 7.24: Update underlying questions state to keep in sync

                setQuestions(prev => prev.map(q =>

                    q.qa_id === question.qa_id

                        ? { ...q, likes_count: (q.likes_count || 0) + 1, user_liked: true }

                        : q

                ));



                setFilteredQuestions(prev => prev.map(q =>

                    q.qa_id === question.qa_id

                        ? { ...q, likes_count: (q.likes_count || 0) + 1, user_liked: true }

                        : q

                ));

                // ✨ PHASE 7.24: Sync selectedConversation if viewing this question

                if (selectedConversation?.qa_id === question.qa_id) {

                    setSelectedConversation(prev => ({

                        ...prev,

                        likes_count: (prev.likes_count || 0) + 1,

                        user_liked: true

                    }));

                }

            }



            const response = await useAxios.post(`student/question-answer-like/${question.qa_id}/`, {

                user_id: userId,

                course_id: course.course?.id,

            });



            // Update with actual count from server

            if (response.data) {

                // ✨ PHASE 7.24: Update both questions states with server response

                setQuestions(prev => prev.map(q =>

                    q.qa_id === question.qa_id

                        ? { ...q, likes_count: response.data.likes_count || 0, user_liked: response.data.liked || false }

                        : q

                ));



                // Update in filteredQuestions list

                setFilteredQuestions(prev => prev.map(q =>

                    q.qa_id === question.qa_id

                        ? { ...q, likes_count: response.data.likes_count || 0, user_liked: response.data.liked || false }

                        : q

                ));



                // ✨ PHASE 7.23: Update user's liked status based on server response

                if (response.data.liked) {

                    setUserLikedQuestions(prev => new Set([...prev, question.qa_id]));

                } else {

                    setUserLikedQuestions(prev => new Set([...prev].filter(id => id !== question.qa_id)));

                }



                // ✨ PHASE 7.24: Also update selectedConversation if viewing this question - Use server response

                if (selectedConversation?.qa_id === question.qa_id) {

                    setSelectedConversation(prev => ({

                        ...prev,

                        likes_count: response.data.likes_count || 0,

                        user_liked: response.data.liked || false  // ✨ PHASE 7.24: Sync user_liked status

                    }));

                }



                Toast().fire({

                    icon: "success",

                    title: response.data.message || "Berhasil sukai pertanyaan"

                });

            }

        } catch (error) {

            // Revert optimistic updates on error

            setUserLikedQuestions(prev => {

                const isCurrentlyLiked = prev.has(question.qa_id);

                if (!isCurrentlyLiked) {

                    return new Set([...prev, question.qa_id]);

                } else {

                    return new Set([...prev].filter(id => id !== question.qa_id));

                }

            });



            Toast().fire({

                icon: "error",

                title: error.response?.data?.message || "Gagal sukai pertanyaan"

            });

        }

    };



    const handleLikeMessage = async (message) => {

        try {

            const userId = UserData()?.user_id;

            const isCurrentlyLiked = userLikedMessages.has(message.id);



            // ✨ PHASE 7.23: Optimistically update UI before API response

            if (isCurrentlyLiked) {

                // Unliking

                setUserLikedMessages(prev => new Set([...prev].filter(id => id !== message.id)));

                // ✨ PHASE 7.24: Sync message likes in selectedConversation immediately

                if (selectedConversation?.messages) {

                    setSelectedConversation(prev => ({

                        ...prev,

                        messages: prev.messages.map(m =>

                            m.id === message.id

                                ? { ...m, likes_count: Math.max(0, (m.likes_count || 0) - 1), user_liked: false }

                                : m

                        )

                    }));

                }

            } else {

                // Liking

                setUserLikedMessages(prev => new Set([...prev, message.id]));

                // ✨ PHASE 7.24: Sync message likes in selectedConversation immediately

                if (selectedConversation?.messages) {

                    setSelectedConversation(prev => ({

                        ...prev,

                        messages: prev.messages.map(m =>

                            m.id === message.id

                                ? { ...m, likes_count: (m.likes_count || 0) + 1, user_liked: true }

                                : m

                        )

                    }));

                }

            }



            const response = await useAxios.post(`student/question-answer-message-like/${selectedConversation.qa_id}/`, {

                user_id: userId,

                course_id: course.course?.id,

                message_id: message.id,

            });



            // Update message likes count in selectedConversation with server response

            if (response.data) {

                setSelectedConversation(prev => ({

                    ...prev,

                    messages: prev.messages.map(m =>

                        m.id === message.id

                            ? { ...m, likes_count: response.data.likes_count || 0, user_liked: response.data.liked || false }  // ✨ PHASE 7.24: Sync user_liked

                            : m

                    )

                }));



                // ✨ PHASE 7.23: Update user's liked status based on server response

                if (response.data.liked) {

                    setUserLikedMessages(prev => new Set([...prev, message.id]));

                } else {

                    setUserLikedMessages(prev => new Set([...prev].filter(id => id !== message.id)));

                }



                Toast().fire({

                    icon: "success",

                    title: response.data.message || "Berhasil sukai jawaban"

                });

            }

        } catch (error) {

            // Revert optimistic updates on error

            setUserLikedMessages(prev => {

                const isCurrentlyLiked = prev.has(message.id);

                if (!isCurrentlyLiked) {

                    return new Set([...prev, message.id]);

                } else {

                    return new Set([...prev].filter(id => id !== message.id));

                }

            });



            Toast().fire({

                icon: "error",

                title: error.response?.data?.message || "Gagal sukai jawaban"

            });

        }

    };



    // ✨ Pilar 1: Solusi Terverifikasi / Best Answer Toggle Handler

    const handleToggleSolution = async (message) => {

        if (!selectedConversation || !message) return;

        try {

            const currentUserId = UserData()?.user_id;

            const res = await useAxios.post(`student/question-answer-toggle-solution/${selectedConversation.qa_id}/`, {

                user_id: currentUserId,

                message_id: message.id || message.qam_id

            });



            const newIsSolution = res.data.is_solution;

            const newIsSolved = res.data.is_solved;



            Toast().fire({

                icon: "success",

                title: res.data.message || "Status solusi berhasil diperbarui",

                timer: 3000

            });



            // Update selectedConversation

            setSelectedConversation(prev => {

                if (!prev) return prev;

                return {

                    ...prev,

                    is_solved: newIsSolved,

                    messages: prev.messages?.map(m => {

                        if (m.id === message.id) {

                            return { ...m, is_solution: newIsSolution };

                        }

                        if (newIsSolution) {

                            return { ...m, is_solution: false };

                        }

                        return m;

                    })

                };

            });



            // Sync with questions state

            setQuestions(prev => prev.map(q => {

                if (q.qa_id === selectedConversation.qa_id) {

                    return {

                        ...q,

                        is_solved: newIsSolved,

                        messages: q.messages?.map(m => {

                            if (m.id === message.id) {

                                return { ...m, is_solution: newIsSolution };

                            }

                            if (newIsSolution) {

                                return { ...m, is_solution: false };

                            }

                            return m;

                        })

                    };

                }

                return q;

            }));



        } catch (error) {

            Toast().fire({

                icon: "error",

                title: error.response?.data?.error || "Gagal mengubah status solusi",

                timer: 4000

            });

        }

    };



    // ✨ Pilar 5: Check if current user is Course Instructor or Staff/Admin

    const isCourseInstructorOrStaff = useMemo(() => {

        const user = UserData();

        if (!user) return false;

        const isTeacher = course?.course?.teacher && (

            course.course.teacher.user_id === user.user_id ||

            course.course.teacher.id === user.teacher_id

        );

        const isStaff = Boolean(user.is_staff || user.is_superuser);

        return Boolean(isTeacher || isStaff);

    }, [course]);



    // ✨ Pilar 5: Sematkan / Batalkan Sematan Diskusi (Toggle Pin)

    const handleTogglePin = useCallback(async (qaId) => {

        const user = UserData();

        if (!user) {

            Toast().fire({ icon: 'warning', title: 'Silakan login terlebih dahulu' });

            return;

        }

        try {

            const res = await useAxios.post(`student/question-answer-toggle-pin/${qaId}/`, {

                user_id: user.user_id

            });



            Toast().fire({

                icon: 'success',

                title: res.data.message || 'Status sematan berhasil diperbarui',

                timer: 2000,

                showConfirmButton: false

            });



            const updatedIsPinned = res.data.is_pinned;



            // Sync with local questions state

            setQuestions(prev => prev.map(q => {

                if (q.qa_id === qaId) {

                    return { ...q, is_pinned: updatedIsPinned };

                }

                return q;

            }));



            // Sync with selectedConversation if open

            setSelectedConversation(prev => {

                if (prev && prev.qa_id === qaId) {

                    return { ...prev, is_pinned: updatedIsPinned };

                }

                return prev;

            });



            fetchCourseDetail();

        } catch (err) {

            Toast().fire({

                icon: 'error',

                title: err.response?.data?.error || 'Gagal mengubah status sematan'

            });

        }

    }, [fetchCourseDetail]);



    useEffect(() => {

        if (lastElementRef.current) {

            lastElementRef.current.scrollIntoView({ behavior: "smooth" });

        }

    }, [selectedConversation]);



    const handleSearchQuestion = (event) => {

        const query = event.target.value.toLowerCase();

    };



    const handleReviewChange = (event) => {

        setCreateReview({

            ...createReview,

            [event.target.name]: event.target.value,

        });

    };



    const handleEditReview = () => {

        // Populate the form with existing review data

        setCreateReview({

            rating: studentReview.rating,

            review: studentReview.review

        });

        setIsEditingReview(true);

    };



    const handleCancelEditReview = () => {

        // Reset form and exit edit mode

        setCreateReview({ rating: 1, review: "" });

        setIsEditingReview(false);

    };



    const handleCreateReviewSubmit = (e) => {

        e.preventDefault();



        // Validation

        if (!createReview.review.trim()) {

            Toast().fire({

                icon: "error",

                title: "Silakan tulis ulasan",

            });

            return;

        }



        if (!createReview.rating || createReview.rating < 1 || createReview.rating > 5) {

            Toast().fire({

                icon: "error",

                title: "Silakan pilih rating",

            });

            return;

        }



        const formdata = new FormData();

        formdata.append("course", course.course?.id);

        formdata.append("user", UserData()?.user_id);

        formdata.append("rating", createReview.rating);

        formdata.append("review", createReview.review);



        useAxios.post("student/rate-course/", formdata).then((res) => {

            fetchCourseDetail();

            // Reset form and edit state after successful submission

            setCreateReview({ rating: 1, review: "" });

            setIsEditingReview(false);

            Toast().fire({

                icon: "success",

                title: "Ulasan berhasil dibuat",

            });

        }).catch((error) => {

            // Check if it's a duplicate review error

            if (error.response?.data?.error?.includes("already reviewed")) {

                Toast().fire({

                    icon: "warning",

                    title: "Anda telah meninjau kursus ini",

                });

            } else {

                Toast().fire({

                    icon: "error",

                    title: "Gagal mengirim ulasan. Silakan coba lagi.",

                });

            }

        });

    };



    const handleUpdateReviewSubmit = (e) => {

        e.preventDefault();



        // Validation

        if (!createReview.review.trim()) {

            Toast().fire({

                icon: "error",

                title: "Silakan tulis ulasan",

            });

            return;

        }



        if (!createReview.rating || createReview.rating < 1 || createReview.rating > 5) {

            Toast().fire({

                icon: "error",

                title: "Silakan pilih rating",

            });

            return;

        }



        const formdata = new FormData();

        formdata.append("course", course.course?.id);

        formdata.append("user", UserData()?.user_id);

        formdata.append("rating", createReview.rating);

        formdata.append("review", createReview.review);



        useAxios.patch(`student/review-detail/${UserData()?.user_id}/${studentReview?.id}/`, formdata).then((res) => {

            fetchCourseDetail();

            // Reset form and exit edit mode

            setCreateReview({ rating: 1, review: "" });

            setIsEditingReview(false);

            Toast().fire({

                icon: "success",

                title: "Ulasan berhasil diperbarui",

            });

        }).catch((error) => {

            Toast().fire({

                icon: "error",

                title: "Gagal memperbarui ulasan. Silakan coba lagi.",

            });

        });

    };



    // Video player visibility calculation for two-column split layout

    const isVideoPlayerVisible = Boolean(

        variantItem &&

        activeTab !== 'certificate' &&

        activeTab !== 'review' &&

        !(activeTab === 'quiz' && (quizShow || isQuizActive))

    );



    // Switch active tab between certificate and review in side card & bootstrap tab

    const handleSwitchCertSideTab = (tabName) => {

        setActiveTab(tabName);

        const tabBtn = document.querySelector(`[data-bs-target="#${tabName}"]`);

        if (tabBtn && window.bootstrap?.Tab) {

            const bsTab = window.bootstrap.Tab.getOrCreateInstance(tabBtn);

            bsTab.show();

        }

    };



    const renderReviewContent = () => (

        <div className="review-section-content">

            {studentReview ? (

                !isEditingReview ? (

                    <div className="review-card-modern">

                        <div className="review-card-header d-flex justify-content-between align-items-center mb-2">

                            <div className="d-flex align-items-center gap-2">

                                <div className="review-header-badge">

                                    <i className="fas fa-star text-amber"></i>

                                    <span className="fw-bold">Ulasan Anda</span>

                                </div>

                                <span className="review-date-chip">

                                    <i className="fas fa-calendar-alt me-1"></i>

                                    {moment(studentReview.date).format("DD MMM YYYY")}

                                </span>

                            </div>

                            <button

                                className="btn btn-sm btn-outline-teal review-edit-btn"

                                onClick={handleEditReview}

                                title="Edit ulasan Anda"

                            >

                                <i className="fas fa-edit me-1"></i>

                                Edit

                            </button>

                        </div>



                        {/* Compact Rating Stars Row */}

                        <div className="review-rating-row mb-2">

                            <div className="star-rating-pill">

                                <div className="stars-group">

                                    {[...Array(5)].map((_, i) => (

                                        <i key={i} className={`fas fa-star ${i < studentReview.rating ? "star-filled" : "star-empty"}`}></i>

                                    ))}

                                </div>

                                <span className="rating-score-badge">{studentReview.rating}/5</span>

                                <span className="rating-label-text">

                                    {studentReview.rating === 5 ? "Sangat Memuaskan" : studentReview.rating === 4 ? "Memuaskan" : studentReview.rating === 3 ? "Cukup Baik" : "Perlu Peningkatan"}

                                </span>

                            </div>

                        </div>



                        {/* Review Text Quote Box */}

                        <div className="review-quote-box mb-2">

                            <i className="fas fa-quote-left quote-icon-left"></i>

                            <p className="review-text-content mb-0">{studentReview.review}</p>

                        </div>



                        {/* Instructor Reply Section */}

                        {studentReview.reply ? (

                            <div className="instructor-reply-card mt-2">

                                <div className="reply-header d-flex align-items-center justify-content-between mb-1">

                                    <div className="d-flex align-items-center gap-2">

                                        <div className="reply-avatar-box">

                                            <i className="fas fa-chalkboard-user"></i>

                                        </div>

                                        <div>

                                            <span className="reply-author-name">{course.course?.teacher?.full_name || "Instruktur Kursus"}</span>

                                            <span className="reply-author-badge">Instruktur</span>

                                        </div>

                                    </div>

                                </div>

                                <div className="reply-body">

                                    <p className="reply-text mb-0">{studentReview.reply}</p>

                                </div>

                            </div>

                        ) : (

                            <div className="no-reply-chip mt-2">

                                <i className="fas fa-hourglass-half text-amber me-1"></i>

                                <span>Menunggu tanggapan dari instruktur...</span>

                            </div>

                        )}

                    </div>

                ) : (

                    <div className="review-card-modern">

                        <div className="review-card-header d-flex justify-content-between align-items-center mb-2">

                            <h6 className="mb-0 review-form-title">

                                <i className="fas fa-edit text-teal-accent me-1"></i>Edit Ulasan Kursus

                            </h6>

                            <span className="badge-form-mode">Mode Edit</span>

                        </div>

                        <form onSubmit={handleUpdateReviewSubmit} className="review-form-compact">

                            <div className="form-group-compact mb-2">

                                <label className="compact-field-label">Rating Penilaian:</label>

                                <div className="star-rating-selector">

                                    {[1, 2, 3, 4, 5].map((star) => (

                                        <i

                                            key={star}

                                            className={`fas fa-star star-interactive ${star <= createReview.rating ? "star-active" : "star-inactive"}`}

                                            onClick={() => setCreateReview({ ...createReview, rating: star })}

                                            title={`Beri ${star} bintang`}

                                        ></i>

                                    ))}

                                    <span className="star-rating-hint ms-2">

                                        {createReview.rating ? `${createReview.rating}/5 Bintang` : "Pilih bintang"}

                                    </span>

                                </div>

                            </div>

                            <div className="form-group-compact mb-2">

                                <label className="compact-field-label">Ulasan Anda:</label>

                                <textarea

                                    name="review"

                                    value={createReview.review}

                                    onChange={handleReviewChange}

                                    className="form-control compact-review-textarea"

                                    rows="3"

                                    placeholder="Bagikan pemikiran Anda tentang kursus ini..."

                                ></textarea>

                            </div>

                            <div className="review-form-actions d-flex gap-2 justify-content-end">

                                <button

                                    type="button"

                                    className="btn btn-sm btn-secondary"

                                    onClick={handleCancelEditReview}

                                >

                                    <i className="fas fa-times me-1"></i>

                                    Batal

                                </button>

                                <button

                                    type="submit"

                                    className="btn btn-sm btn-teal"

                                    disabled={!createReview.review.trim() || !createReview.rating}

                                >

                                    <i className="fas fa-save me-1"></i>

                                    Perbarui Ulasan

                                </button>

                            </div>

                        </form>

                    </div>

                )

            ) : (

                <div className="review-card-modern">

                    <div className="review-card-header mb-2">

                        <h6 className="mb-0 review-form-title">

                            <i className="fas fa-star text-amber me-1"></i>Beri Penilaian Kursus

                        </h6>

                        <small className="text-muted d-block mt-1">Ulasan Anda membantu meningkatkan mutu materi pembelajaran LMSetjen DPD RI.</small>

                    </div>

                    <form onSubmit={handleCreateReviewSubmit} className="review-form-compact">

                        <div className="form-group-compact mb-2">

                            <label className="compact-field-label">Rating Penilaian:</label>

                            <div className="star-rating-selector">

                                {[1, 2, 3, 4, 5].map((star) => (

                                    <i

                                        key={star}

                                        className={`fas fa-star star-interactive ${star <= createReview.rating ? "star-active" : "star-inactive"}`}

                                        onClick={() => setCreateReview({ ...createReview, rating: star })}

                                        title={`Beri ${star} bintang`}

                                    ></i>

                                ))}

                                <span className="star-rating-hint ms-2">

                                    {createReview.rating ? `${createReview.rating}/5 Bintang` : "Klik untuk memilih bintang"}

                                </span>

                            </div>

                        </div>

                        <div className="form-group-compact mb-2">

                            <label className="compact-field-label">Ulasan & Kesan Pembelajaran:</label>

                            <textarea

                                name="review"

                                value={createReview.review}

                                onChange={handleReviewChange}

                                className="form-control compact-review-textarea"

                                rows="3"

                                placeholder="Bagikan pengalaman belajar Anda terhadap materi, metode, dan penyampaian..."

                            ></textarea>

                        </div>

                        <div className="review-form-actions d-flex justify-content-end">

                            <button

                                type="submit"

                                className="btn btn-sm btn-teal"

                                disabled={!createReview.review.trim() || !createReview.rating}

                            >

                                <i className="fas fa-paper-plane me-1"></i>

                                Kirim Ulasan

                            </button>

                        </div>

                    </form>

                </div>

            )}

            <div className="review-assurance-card mt-2">
                <div className="d-flex align-items-center gap-2" style={{ fontSize: "0.74rem", color: "#166534" }}>
                    <i className="fas fa-shield-alt text-success fs-6 flex-shrink-0"></i>
                    <span>
                        Ulasan Anda menjadi instrumen resmi evaluasi kepuasan peserta pada penjaminan mutu kurikulum Setjen DPD RI.
                    </span>
                </div>
            </div>

        </div>

    );



    return (

        <>

            <style>{`

                @keyframes pulse {

                    0% {

                        transform: scale(1);

                        box-shadow: 0 3px 10px rgba(23, 162, 184, 0.3);

                    }

                    50% {

                        transform: scale(1.05);

                        box-shadow: 0 5px 15px rgba(23, 162, 184, 0);

                    }

                    100% {

                        transform: scale(1);

                        box-shadow: 0 3px 10px rgba(23, 162, 184, 0.3);

                    }

                }

                .resume-quiz-badge {

                    animation: pulse 2s infinite;

                }

            `}</style>



            <BaseHeader />



            {/* Simple loading overlay */}

            {isUpdatingCourse && (

                <div className="loading-overlay">

                    <div className="spinner-border text-primary" role="status">

                        <span className="visually-hidden">Memuat...</span>

                    </div>

                </div>

            )}



            <section className="modern-student-course">

                <div className="container">

                    {/* Header Here */}

                    <Header defaultCollapsed={true} />



                    <div className="row mt-0">

                        {/* Sidebar Here */}

                        <Sidebar />



                        <div className={`col-lg-9 col-md-8 col-12 ${isSidebarCollapsed ? "sidebar-collapsed-adapted" : ""}`}>

                            {/* Course Progress Card - Compact & Executive Redesign */}

                            {isProgressCardLoading ? (

                                // Skeleton Loading State - Compact

                                <div className="course-progress-card-skeleton">

                                    <div className="progress-content">

                                        <div className="d-flex align-items-center justify-content-between mb-2">

                                            <div className="skeleton-item" style={{ width: '180px', height: '18px', borderRadius: '6px' }}></div>

                                            <div className="skeleton-item" style={{ width: '120px', height: '18px', borderRadius: '6px' }}></div>

                                        </div>

                                        <div className="row align-items-center mt-1">

                                            <div className="col-lg-9 col-md-8 pe-lg-2">

                                                <div className="skeleton-item skeleton-title mb-2" style={{ height: '24px', width: '70%' }}></div>

                                                <div className="d-flex align-items-center gap-2 flex-wrap">

                                                    <div className="skeleton-item skeleton-badge"></div>

                                                    <div className="skeleton-item skeleton-badge"></div>

                                                    <div className="skeleton-item skeleton-badge"></div>

                                                </div>

                                            </div>

                                            <div className="col-lg-3 col-md-4 text-center d-flex align-items-center justify-content-end ps-0">

                                                <div className="skeleton-item skeleton-circle" style={{ width: '76px', height: '76px' }}></div>

                                            </div>

                                        </div>

                                    </div>

                                </div>

                            ) : (

                                // Actual Progress Card - Ultra-Compact & Eye-Catching Executive Strip

                                <div className="course-progress-card course-progress-card-loaded">

                                    <div className="progress-content">

                                        {/* Top Breadcrumb & Institutional Pill */}

                                        <div className="course-hero-breadcrumb-strip mb-2 d-flex align-items-center justify-content-between flex-wrap gap-2">

                                            <div className="d-flex align-items-center gap-2 flex-wrap min-w-0">

                                                <Link to="/student/courses/" className="course-hero-back-link">

                                                    <i className="fas fa-arrow-left me-1"></i>

                                                    <span>Kursus Saya</span>

                                                </Link>

                                                <span className="course-hero-divider">/</span>

                                                <span className="course-hero-current">Ruang Pembelajaran</span>

                                                {course?.course?.category?.title && (

                                                    <span className="course-hero-category-chip">

                                                        <i className="fas fa-layer-group me-1"></i>

                                                        {course.course.category.title}

                                                    </span>

                                                )}

                                            </div>

                                            <div className="course-hero-dpd-chip d-none d-sm-inline-flex">

                                                <i className="fas fa-landmark me-1 text-amber"></i>

                                                <span>Setjen DPD RI • E-Learning LMS</span>

                                            </div>

                                        </div>



                                        {/* Main Content Row */}

                                        <div className="row align-items-center">

                                            <div className="col-lg-9 col-md-8 pe-lg-3">

                                                {/* Ambient blurred backdrop from course image */}
                                                {course?.course?.image && (
                                                    <div
                                                        className="course-hero-bg-ambient"
                                                        style={{ backgroundImage: `url(${course.course.image})` }}
                                                        aria-hidden="true"
                                                    />
                                                )}

                                                <div className="d-flex align-items-start gap-3 position-relative" style={{ zIndex: 2 }}>

                                                    {/* Course Thumbnail Image or Fallback Icon */}
                                                    {course?.course?.image ? (
                                                        <div className="course-hero-thumbnail-wrapper flex-shrink-0 d-none d-sm-block">
                                                            <img
                                                                src={course.course.image}
                                                                alt={course?.course?.title || "Sampul Kursus"}
                                                                className="course-hero-thumbnail-img"
                                                                onError={(e) => {
                                                                    e.target.style.display = 'none';
                                                                    if (e.target.nextSibling) e.target.nextSibling.style.display = 'flex';
                                                                }}
                                                            />
                                                            <div className="course-hero-icon" style={{ display: 'none' }}>
                                                                <i className="fas fa-book-reader"></i>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="course-hero-icon d-none d-sm-flex">
                                                            <i className="fas fa-book-reader"></i>
                                                        </div>
                                                    )}

                                                    <div className="min-w-0 flex-grow-1">

                                                        <h2 className="fw-bold mb-1 course-title-compact text-truncate-2">

                                                            {course?.course?.title}

                                                        </h2>



                                                        {/* Tags */}

                                                        {course?.course?.tags && Array.isArray(course.course.tags) && course.course.tags.length > 0 && (

                                                            <div className={`course-tags-container mb-1 ${showAllCourseTags ? 'is-expanded' : 'is-collapsed'}`} data-testid="course-tags-section">

                                                                <div className="course-tags-strip">

                                                                    {course.course.tags.map((tag) => (

                                                                        <span key={tag.id} className="course-detail-tag-badge">

                                                                            <i className="fas fa-bookmark me-1"></i>

                                                                            {tag.title}

                                                                        </span>

                                                                    ))}

                                                                </div>

                                                                {course.course.tags.length > 1 && (

                                                                    <button

                                                                        type="button"

                                                                        className="course-tags-toggle-btn"

                                                                        onClick={() => setShowAllCourseTags(prev => !prev)}

                                                                        title={showAllCourseTags ? "Sembunyikan tag lainnya" : "Tampilkan seluruh tag kursus"}

                                                                        aria-expanded={showAllCourseTags}

                                                                    >

                                                                        <i className={`fas ${showAllCourseTags ? 'fa-chevron-up' : 'fa-tags'}`}></i>

                                                                        <span>{showAllCourseTags ? 'Tutup' : `Semua (${course.course.tags.length})`}</span>

                                                                    </button>

                                                                )}

                                                            </div>

                                                        )}



                                                        {/* Compact Stats Badges */}

                                                        <div className="course-stats-strip d-flex align-items-center gap-2 flex-wrap mt-2">

                                                            <span className="course-stat-badge">

                                                                <i className="fas fa-play-circle text-teal-accent me-1"></i>

                                                                <strong>{completionStats.completedLessons}/{completionStats.totalLessons}</strong> Pelajaran

                                                            </span>

                                                            {completionStats.totalQuizzes > 0 && (

                                                                <span className="course-stat-badge">

                                                                    <i className="fas fa-brain text-success-bright me-1"></i>

                                                                    <strong>{completionStats.passedQuizzes}/{completionStats.totalQuizzes}</strong> Kuis

                                                                </span>

                                                            )}

                                                            {course?.curriculum && (

                                                                <span className="course-stat-badge">

                                                                    <i className="fas fa-clock text-amber-bright me-1"></i>

                                                                    <strong>{calculateTotalJP(course.curriculum)}</strong> JP

                                                                </span>

                                                            )}

                                                        </div>

                                                    </div>

                                                </div>

                                            </div>



                                            <div className="col-lg-3 col-md-4 text-center d-flex align-items-center justify-content-center justify-content-md-end mt-3 mt-md-0">

                                                <div className="course-progress-dial-wrapper d-flex align-items-center gap-3">

                                                    <div

                                                        className="progress-circle progress-circle-compact"

                                                        style={{ "--progress": completionPercentage || 0 }}

                                                        title={`Progres Belajar: ${completionPercentage || 0}%`}

                                                    >

                                                        <div className="progress-inner">

                                                            <div className="text-center">

                                                                <div className="progress-percent-num">{completionPercentage || 0}%</div>

                                                                <span className="progress-percent-label">Selesai</span>

                                                            </div>

                                                        </div>

                                                    </div>

                                                    {/* Quick Resume CTA Button */}

                                                    <button

                                                        className="btn btn-sm btn-quick-resume"

                                                        onClick={handleQuickResumeLearning}

                                                        title={completionPercentage === 100 ? "Tinjau Pelajaran" : "Lanjutkan Belajar"}

                                                    >

                                                        <i className={`fas ${completionPercentage === 100 ? "fa-redo" : "fa-play"} me-1`}></i>

                                                        <span>{completionPercentage === 100 ? "Review" : "Lanjut"}</span>

                                                    </button>

                                                </div>

                                            </div>

                                        </div>

                                    </div>

                                </div>

                            )}





                            {/* ✨ Unified 2-Column Responsive Layout: Left Main Column & Right Sidebar Column */}

                            <div className={`course-unified-layout-row ${activeTab === 'certificate' || activeTab === 'review' ? 'course-certificate-review-row' : ''} ${activeTab === 'quiz' ? 'course-quiz-layout-row' : 'course-player-curriculum-row'} ${isQuizActive && selectedQuiz && !showQuizResult ? 'quiz-active-taking-mode' : ''}`}>

                                {/* Left Main Column: Media Display + Modern Tabs (Exact Equal Width!) */}

                                <div className="course-main-left-column">

                                    {/* 1. Main Display Area: Certificate Display / Quiz Player / Video Player */}

                                    {(activeTab === 'certificate' || activeTab === 'review') && (
                                        <div className="certificate-display-column">

                                            {existingCertificate ? (

                                                <>

                                                    <div className="certificate-display-card">

                                                        <div className="certificate-display-header">

                                                            <div className="d-flex align-items-center gap-2">

                                                                <div className="cert-header-icon-badge">

                                                                    <i className="fas fa-award"></i>

                                                                </div>

                                                                <div>

                                                                    <span className="cert-preview-title">Sertifikat Kelulusan Resmi</span>

                                                                    <span className="cert-preview-subtitle">Sekretariat Jenderal Dewan Perwakilan Daerah RI</span>

                                                                </div>

                                                            </div>

                                                            {/* Page Switcher Tabs if template has 2 pages */}
                                                            {certTemplateConfig?.page_count === 2 && (
                                                                <div className="cert-page-selector-pills" role="tablist">
                                                                    <button
                                                                        type="button"
                                                                        className={`cert-page-pill-btn ${certActivePage === 1 ? 'active' : ''}`}
                                                                        onClick={() => setCertActivePage(1)}
                                                                        title="Tampilkan Halaman Depan: Sertifikat Kelulusan Utama"
                                                                    >
                                                                        <i className="fas fa-certificate me-1"></i>
                                                                        <span>Halaman 1: Sertifikat</span>
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className={`cert-page-pill-btn ${certActivePage === 2 ? 'active' : ''}`}
                                                                        onClick={() => setCertActivePage(2)}
                                                                        title="Tampilkan Halaman Belakang: Transkrip Materi Pokok & Beban Belajar JP"
                                                                    >
                                                                        <i className="fas fa-list-check me-1"></i>
                                                                        <span>Halaman 2: Transkrip JP</span>
                                                                    </button>
                                                                </div>
                                                            )}

                                                            <div className="d-flex align-items-center gap-2 flex-wrap">

                                                                <span className="badge-cert-verified">

                                                                    <i className="fas fa-check-circle me-1"></i>Resmi & Terverifikasi

                                                                </span>

                                                                {certTemplateConfig?.page_count === 2 && (
                                                                    <span className="badge bg-light text-muted border small d-none d-sm-inline">
                                                                        Hal. {certActivePage} dari 2
                                                                    </span>
                                                                )}

                                                                <button

                                                                    type="button"

                                                                    className="btn btn-xs btn-outline-teal d-inline-flex align-items-center gap-1"

                                                                    onClick={async () => {
                                                                        await fetchCertificateTemplateConfig();
                                                                        setCertRegenerateTrigger(prev => prev + 1);
                                                                    }}

                                                                    title="Render ulang sertifikat dengan standar desain dan resolusi Ultra-HD terbaru"

                                                                >

                                                                    <i className="fas fa-arrows-rotate"></i>

                                                                    <span>Perbarui Desain HD</span>

                                                                </button>

                                                                <button

                                                                    type="button"

                                                                    className="btn btn-xs btn-teal d-inline-flex align-items-center gap-1"

                                                                    onClick={handleDownloadCertFromDisplay}

                                                                    title="Unduh berkas sertifikat gambar resolusi tinggi atau PDF resmi"

                                                                >

                                                                    <i className="fas fa-download"></i>

                                                                    <span>Unduh HD</span>

                                                                </button>

                                                                <button

                                                                    type="button"

                                                                    className="btn btn-xs btn-outline-secondary d-inline-flex align-items-center justify-content-center"

                                                                    onClick={() => setIsCertFullscreen(true)}

                                                                    title="Buka sertifikat dalam tampilan layar penuh"

                                                                    style={{ width: '28px', height: '28px', padding: 0 }}

                                                                >

                                                                    <i className="fas fa-expand"></i>

                                                                </button>

                                                            </div>

                                                        </div>

                                                        <div className="certificate-image-wrapper cert-display-stage" ref={certDisplayStageRef}>

                                                            <div
                                                                className="cert-gallery-easel cert-dynamic-easel"
                                                                onClick={() => setIsCertFullscreen(true)}
                                                                style={{
                                                                    width: `${Math.round(1414 * certPreviewScale)}px`,
                                                                    height: `${Math.round(1000 * certPreviewScale)}px`,
                                                                    position: 'relative'
                                                                }}
                                                            >

                                                                <div
                                                                    className="cert-scale-transformer"
                                                                    style={{
                                                                        transform: `scale(${certPreviewScale})`,
                                                                        transformOrigin: "top left",
                                                                        width: "1414px",
                                                                        height: "1000px"
                                                                    }}
                                                                >
                                                                    <ModernCertificateDocument
                                                                        certificate={existingCertificate}
                                                                        course={course}
                                                                        userData={UserData()}
                                                                        templateConfig={certTemplateConfig}
                                                                        activePage={certActivePage}
                                                                    />
                                                                </div>

                                                                <div className="cert-hover-zoom-hint">

                                                                    <i className="fas fa-magnifying-glass-plus me-1"></i> Klik untuk memperbesar layar penuh

                                                                </div>

                                                            </div>

                                                        </div>

                                                        <div className="certificate-display-footer">

                                                            <div className="cert-footer-meta-item">

                                                                <span className="cert-meta-label">No. Sertifikat:</span>

                                                                <button

                                                                    type="button"

                                                                    className="cert-copy-id-btn"

                                                                    onClick={() => handleCopyCertId(existingCertificate.formatted_certificate_id || existingCertificate.certificate_id)}

                                                                    title="Klik untuk menyalin nomor sertifikat"

                                                                >

                                                                    <span className="font-monospace">{existingCertificate.formatted_certificate_id || existingCertificate.certificate_id}</span>

                                                                    <i className="fas fa-copy ms-1 text-muted"></i>

                                                                </button>

                                                            </div>

                                                            <div className="cert-footer-meta-item">

                                                                <span className="cert-meta-label">Beban Belajar:</span>

                                                                <span className="cert-meta-val">{calculateCourseJP(course?.course || course)} Jam Pelatihan (JP)</span>

                                                            </div>

                                                            <div className="cert-footer-meta-item">

                                                                <span className="cert-meta-label">Format Dokumen:</span>

                                                                <span className="badge bg-light text-dark border">
                                                                    {certTemplateConfig?.page_count === 2 ? '2 Halaman (Sertifikat & Transkrip)' : '1 Halaman (Sertifikat Utama)'}
                                                                </span>

                                                            </div>

                                                            <div className="cert-footer-meta-item">

                                                                <span className="cert-meta-label">Diterbitkan:</span>

                                                                <span className="cert-meta-val">{formatDate(existingCertificate?.date)}</span>

                                                            </div>

                                                            <div className="cert-footer-meta-item">

                                                                <span className="cert-meta-label">Status:</span>

                                                                <span className="text-success fw-bold">

                                                                    <i className="fas fa-shield-halved me-1"></i>Sah & Terdaftar

                                                                </span>

                                                            </div>

                                                        </div>

                                                    </div>

                                                    {/* Fullscreen Certificate Lightbox Modal */}

                                                    {isCertFullscreen && (

                                                        <div

                                                            className="cert-lightbox-backdrop"

                                                            onClick={() => setIsCertFullscreen(false)}

                                                        >

                                                            <div

                                                                className="cert-lightbox-container"

                                                                onClick={(e) => e.stopPropagation()}

                                                            >

                                                                <div className="cert-lightbox-header">

                                                                    <div className="d-flex align-items-center gap-2">

                                                                        <i className="fas fa-award text-amber fs-5"></i>

                                                                        <span className="text-dark fw-bold">
                                                                            {certTemplateConfig?.page_count === 2
                                                                                ? (certActivePage === 1 ? 'Sertifikat Kelulusan Resmi (Halaman 1 dari 2)' : 'Transkrip Materi & JP (Halaman 2 dari 2)')
                                                                                : 'Sertifikat Kelulusan Resmi Setjen DPD RI'}
                                                                        </span>

                                                                    </div>

                                                                    {certTemplateConfig?.page_count === 2 && (
                                                                        <div className="d-flex align-items-center gap-1.5 p-1 bg-light rounded-pill border">
                                                                            <button
                                                                                type="button"
                                                                                className={`btn btn-xs ${certActivePage === 1 ? 'btn-teal fw-bold text-white' : 'btn-outline-secondary border-0'}`}
                                                                                onClick={() => setCertActivePage(1)}
                                                                            >
                                                                                <i className="fas fa-certificate me-1"></i> Halaman 1
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                className={`btn btn-xs ${certActivePage === 2 ? 'btn-teal fw-bold text-white' : 'btn-outline-secondary border-0'}`}
                                                                                onClick={() => setCertActivePage(2)}
                                                                            >
                                                                                <i className="fas fa-list-check me-1"></i> Halaman 2 (Transkrip)
                                                                            </button>
                                                                        </div>
                                                                    )}

                                                                    <div className="d-flex align-items-center gap-2">

                                                                        <button

                                                                            type="button"

                                                                            className="btn btn-sm btn-teal d-inline-flex align-items-center gap-1"

                                                                            onClick={handleDownloadCertFromDisplay}

                                                                        >

                                                                            <i className="fas fa-download"></i>

                                                                            <span>Unduh HD</span>

                                                                        </button>

                                                                        <button

                                                                            type="button"

                                                                            className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center justify-content-center"

                                                                            onClick={() => setIsCertFullscreen(false)}

                                                                            style={{ width: '32px', height: '32px', padding: 0 }}

                                                                        >

                                                                            <i className="fas fa-times"></i>

                                                                        </button>

                                                                    </div>

                                                                </div>

                                                                <div className="cert-lightbox-body cert-lightbox-stage" ref={certLightboxStageRef}>

                                                                    <div
                                                                        className="cert-lightbox-easel"
                                                                        style={{
                                                                            width: `${Math.round(1414 * certLightboxScale)}px`,
                                                                            height: `${Math.round(1000 * certLightboxScale)}px`,
                                                                            position: 'relative'
                                                                        }}
                                                                    >
                                                                        <div
                                                                            className="cert-lightbox-scale-wrapper"
                                                                            style={{
                                                                                transform: `scale(${certLightboxScale})`,
                                                                                transformOrigin: "top left",
                                                                                width: "1414px",
                                                                                height: "1000px"
                                                                            }}
                                                                        >
                                                                            <ModernCertificateDocument
                                                                                certificate={existingCertificate}
                                                                                course={course}
                                                                                userData={UserData()}
                                                                                templateConfig={certTemplateConfig}
                                                                                activePage={certActivePage}
                                                                            />
                                                                        </div>
                                                                    </div>

                                                                </div>

                                                            </div>

                                                        </div>

                                                    )}

                                                    {/* Offscreen Staging Container for Ultra-HD Canvas & Multi-page PDF Downloads */}
                                                    <div
                                                        className="cert-render-offscreen-staging"
                                                        style={{
                                                            position: 'fixed',
                                                            left: '-9999px',
                                                            top: 0,
                                                            width: '1414px',
                                                            minHeight: '1000px',
                                                            zIndex: -9999,
                                                            pointerEvents: 'none',
                                                            background: '#ffffff'
                                                        }}
                                                        aria-hidden="true"
                                                    >
                                                        <ModernCertificateDocument
                                                            ref={certPage1StagingRef}
                                                            certificate={existingCertificate}
                                                            course={course}
                                                            userData={UserData()}
                                                            templateConfig={certTemplateConfig}
                                                            activePage={1}
                                                        />
                                                        {certTemplateConfig?.page_count === 2 && (
                                                            <ModernCertificateDocument
                                                                ref={certPage2StagingRef}
                                                                certificate={existingCertificate}
                                                                course={course}
                                                                userData={UserData()}
                                                                templateConfig={certTemplateConfig}
                                                                activePage={2}
                                                            />
                                                        )}
                                                    </div>

                                                </>

                                            ) : (

                                                <div className="certificate-standby-card">

                                                    <div className="cert-standby-content">

                                                        <div className="cert-standby-icon">

                                                            <i className="fas fa-award"></i>

                                                        </div>

                                                        <h5 className="cert-standby-title">Pratinjau Sertifikat Kursus</h5>

                                                        <p className="cert-standby-subtitle">

                                                            {completionPercentage === 100

                                                                ? "Selamat! Semua materi telah selesai 100%. Silakan klik tombol 'Buat Sertifikat' pada panel di sebelah kanan untuk menerbitkan sertifikat resmi Anda."

                                                                : "Selesaikan seluruh materi kurikulum kursus dan penuhi syarat kelulusan kuis untuk menerbitkan sertifikat resmi Anda."}

                                                        </p>

                                                        <div className="cert-standby-progress-chip">

                                                            <i className="fas fa-tasks me-1"></i>

                                                            <span>Progres Kurikulum: {completionPercentage || 0}%</span>

                                                        </div>

                                                    </div>

                                                </div>

                                            )}

                                        </div>
                                    )}

                                    {activeTab === 'quiz' && (() => {
                                        const isPreTest = selectedQuiz?.quiz_type === 'pre_post_test' && (!selectedQuiz?.has_pre_test || selectedQuiz?.current_mode === 'pre_test');
                                        const isPostTest = selectedQuiz?.quiz_type === 'pre_post_test' && (selectedQuiz?.has_pre_test || selectedQuiz?.current_mode === 'post_test');

                                        return (
                                            <>
                                                {/* ✨ Petunjuk & Keterangan Kuis (Gaya Keterangan Pelajaran) di Atas Quiz Player Column */}
                                                {selectedQuiz && (selectedQuiz.description || isPreTest || isPostTest) && (!isQuizActive || showQuizResult) && (
                                                    <div className={`lesson-brief-description-card mb-3 ${!isQuizDescriptionExpanded ? "is-collapsed" : ""}`}>
                                                        <div
                                                            className="lesson-brief-header"
                                                            onClick={toggleBriefDescription}
                                                            role="button"
                                                            tabIndex={0}
                                                            aria-expanded={isQuizDescriptionExpanded}
                                                        >
                                                            <div className="lesson-brief-title-area">
                                                                <div className="lesson-brief-icon-circle">
                                                                    <i className="fas fa-book-reader"></i>
                                                                </div>
                                                                <div className="lesson-brief-headings">
                                                                    <div className="d-flex align-items-center gap-2 flex-wrap">
                                                                        <span className="lesson-brief-badge">
                                                                            <i className="fas fa-info-circle me-1"></i>
                                                                            {isPreTest ? "Petunjuk Pre-Test" : isPostTest ? "Petunjuk Post-Test" : "Petunjuk & Keterangan Kuis"}
                                                                        </span>
                                                                        {selectedQuiz.title && (
                                                                            <span className="lesson-brief-item-title text-truncate" title={selectedQuiz.title}>
                                                                                {selectedQuiz.title}
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    <span className="lesson-brief-subtext">
                                                                        {isQuizDescriptionExpanded
                                                                            ? "Klik untuk menciutkan petunjuk pengerjaan ini"
                                                                            : "Klik untuk membaca petunjuk dan tata tertib kuis"}
                                                                    </span>
                                                                </div>
                                                            </div>
                                                            <button
                                                                type="button"
                                                                className="btn-toggle-lesson-brief"
                                                                onClick={(e) => {
                                                                    e.stopPropagation();
                                                                    toggleBriefDescription();
                                                                }}
                                                                aria-label={isQuizDescriptionExpanded ? "Sembunyikan petunjuk" : "Tampilkan petunjuk"}
                                                            >
                                                                <span className="toggle-text d-none d-sm-inline">
                                                                    {isQuizDescriptionExpanded ? "Sembunyikan" : "Tampilkan"}
                                                                </span>
                                                                <i className={`fas fa-chevron-${isQuizDescriptionExpanded ? 'up' : 'down'} toggle-icon`}></i>
                                                            </button>
                                                        </div>
                                                        {isQuizDescriptionExpanded && (
                                                            <div className="lesson-brief-body">
                                                                <div className="lesson-brief-content">
                                                                    {renderFormattedQuizDescription(
                                                                        selectedQuiz.description || (
                                                                            isPreTest
                                                                                ? "📌 Petunjuk Pre-test:\n• Pre-test diagnostik ini menguji pemahaman awal Anda sebelum memulai materi kursus.\n• Tidak ada batas nilai kelulusan minimal (murni evaluasi awal).\n• Setelah menyelesaikan pre-test, seluruh materi kurikulum akan terbuka otomatis."
                                                                                : "📌 Petunjuk Post-test:\n• Evaluasi akhir untuk mengukur peningkatan kompetensi Anda setelah menyelesaikan seluruh materi kurikulum.\n• Skor minimal kelulusan diperlukan untuk menerbitkan sertifikat resmi."
                                                                        )
                                                                    )}
                                                                </div>
                                                            </div>
                                                        )}
                                                    </div>
                                                )}

                                                <div
                                                    className={`quiz-player-column ${isQuizActive && selectedQuiz && !showQuizResult ? 'has-active-quiz' : ''}`}
                                                    onMouseEnter={() => {
                                                        if (isQuizActive) {
                                                            setIsMouseInQuizArea(true);
                                                            setShowLeftQuizNotification(false);
                                                            quizViolationsRef.current = 0;
                                                            setQuizViolations(0);
                                                            isSubmittingQuizRef.current = false;
                                                        }
                                                    }}
                                                    onMouseMove={() => {
                                                        if (isQuizActive && (!isMouseInQuizArea || showLeftQuizNotification)) {
                                                            setIsMouseInQuizArea(true);
                                                            setShowLeftQuizNotification(false);
                                                            quizViolationsRef.current = 0;
                                                            setQuizViolations(0);
                                                            isSubmittingQuizRef.current = false;
                                                        }
                                                    }}
                                                >

                                                    {/* Left Quiz Area Notification - Only render when pointer leaves quiz */}

                                                    {isQuizActive && !isMouseInQuizArea && showLeftQuizNotification && (

                                                        <div className="left-quiz-notification mb-2">

                                                            <i className="fas fa-exclamation-circle notification-icon me-2"></i>

                                                            <span><strong>Peringatan Integritas:</strong> Harap tetap fokus pada area kuis. Selesaikan dengan integritas diri.</span>

                                                        </div>

                                                    )}



                                                    {selectedQuiz ? (

                                                        <div
                                                            ref={inlineQuizContainerRef}
                                                            className={`inline-quiz-fullscreen ${isQuizFullscreen ? 'is-fullscreen' : ''} ${isQuizActive ? 'quiz-active' : ''} ${!isMouseInQuizArea && isQuizActive ? 'quiz-mouse-left' : ''}`}
                                                            onMouseEnter={() => {
                                                                if (isQuizActive) {
                                                                    setIsMouseInQuizArea(true);
                                                                    setShowLeftQuizNotification(false);
                                                                }
                                                            }}
                                                            onMouseMove={() => {
                                                                if (isQuizActive && (!isMouseInQuizArea || showLeftQuizNotification)) {
                                                                    setIsMouseInQuizArea(true);
                                                                    setShowLeftQuizNotification(false);
                                                                }
                                                            }}
                                                            onMouseLeave={() => {
                                                                if (isQuizActive) {
                                                                    setIsMouseInQuizArea(false);
                                                                    setShowLeftQuizNotification(true);
                                                                }
                                                            }}
                                                            onTouchStart={() => {
                                                                if (isQuizActive) {
                                                                    setIsMouseInQuizArea(true);
                                                                    setShowLeftQuizNotification(false);
                                                                }
                                                            }}
                                                        >
                                                            {/* Screen cover when pointer leaves quiz during active questions */}
                                                            {isQuizActive && !isMouseInQuizArea && !showQuizResult && (
                                                                <div className="quiz-integrity-unreadable-cover" aria-live="assertive">
                                                                    <div className="quiz-integrity-modal-box">
                                                                        <div className="integrity-icon-pulse-wrapper mb-3">
                                                                            <div className="integrity-pulse-ring"></div>
                                                                            <div className="integrity-shield-circle">
                                                                                <i className="fas fa-user-shield"></i>
                                                                            </div>
                                                                        </div>
                                                                        <h4 className="integrity-headline mb-2">Area Pengerjaan Tidak Aktif</h4>
                                                                        <p className="integrity-subtext mb-3">
                                                                            Kursor pointer Anda berada di luar area pengerjaan. Untuk menjaga kredibilitas dan integritas evaluasi, soal dan pilihan jawaban disamarkan serta tidak dapat dibaca.
                                                                        </p>
                                                                        <div className="integrity-status-pill">
                                                                            <i className="fas fa-mouse-pointer me-2"></i>
                                                                            Arahkan kembali kursor ke dalam area ini untuk melanjutkan
                                                                        </div>
                                                                    </div>
                                                                </div>
                                                            )}

                                                            {/* Quiz Start Screen */}

                                                            {!isQuizActive && !showQuizResult && selectedQuiz && (() => {

                                                                const isPreTest = selectedQuiz.quiz_type === 'pre_post_test' && (selectedQuiz.current_mode === 'pre_test' || (!selectedQuiz.current_mode && !selectedQuiz.has_pre_test));

                                                                const isPostTest = selectedQuiz.quiz_type === 'pre_post_test' && !isPreTest;



                                                                return (

                                                                    <div className="quiz-start-screen-inline">

                                                                        <div className="quiz-intro-header">

                                                                            <div className="quiz-intro-header-content">

                                                                                <div className={`quiz-intro-icon-box ${isPreTest ? 'pretest' : isPostTest ? 'posttest' : ''}`}>

                                                                                    <i className={`fas ${isPreTest ? 'fa-clipboard-check' : isPostTest ? 'fa-award' : 'fa-brain'}`}></i>

                                                                                </div>

                                                                                <div className="quiz-intro-title-wrapper">

                                                                                    <div className="d-flex align-items-center gap-2 flex-wrap mb-1">

                                                                                        <h4 className="quiz-intro-title mb-0">{selectedQuiz.title}</h4>

                                                                                        {isPreTest ? (

                                                                                            <span className="badge-quiz-mode pretest"><i className="fas fa-clipboard-check me-1"></i>Pre-test Diagnostik</span>

                                                                                        ) : isPostTest ? (

                                                                                            <span className="badge-quiz-mode posttest"><i className="fas fa-award me-1"></i>Post-test Evaluasi Akhir</span>

                                                                                        ) : (

                                                                                            <span className="badge-quiz-mode regular"><i className="fas fa-question-circle me-1"></i>Kuis Pembelajaran</span>

                                                                                        )}

                                                                                    </div>

                                                                                    <small className="quiz-intro-description">
                                                                                        {isPreTest
                                                                                            ? "Pre-test diagnostik ini menguji pemahaman awal Anda sebelum memulai materi kursus. Tidak ada syarat nilai kelulusan minimal."
                                                                                            : isPostTest
                                                                                                ? "Evaluasi akhir untuk mengukur peningkatan kompetensi Anda setelah menyelesaikan seluruh materi kurikulum dan kuis kursus."
                                                                                                : "Uji pemahaman Anda tentang materi kursus"}
                                                                                    </small>

                                                                                </div>

                                                                            </div>

                                                                            <div className="quiz-header-actions ms-auto ps-2">
                                                                                <button
                                                                                    type="button"
                                                                                    className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1 quiz-fullscreen-toggle-btn shadow-sm"
                                                                                    onClick={toggleQuizFullscreen}
                                                                                    title={isQuizFullscreen ? "Keluar Layar Penuh (ESC)" : "Layar Penuh"}
                                                                                >
                                                                                    <i className={`fas ${isQuizFullscreen ? "fa-compress" : "fa-expand"}`}></i>
                                                                                    <span className="d-none d-sm-inline">{isQuizFullscreen ? "Keluar Layar Penuh" : "Layar Penuh"}</span>
                                                                                </button>
                                                                            </div>

                                                                        </div>

                                                                        <div className="quiz-intro">

                                                                            <div className="quiz-info-cards">

                                                                                <div className="quiz-info-card">

                                                                                    <i className="fas fa-question-circle"></i>

                                                                                    <span className="info-number">{getQuizDisplayQuestionCount(selectedQuiz)}</span>

                                                                                    <span className="info-label">Pertanyaan</span>

                                                                                </div>

                                                                                <div className="quiz-info-card">

                                                                                    <i className="fas fa-clock"></i>

                                                                                    <span className="info-number">
                                                                                        {selectedQuiz.duration_minutes === 0 ? "∞" : (selectedQuiz.duration_minutes || selectedQuiz.total_questions || selectedQuiz.questions?.length || 15)}
                                                                                    </span>

                                                                                    <span className="info-label">{selectedQuiz.duration_minutes === 0 ? "Tanpa Batas" : "Menit"}</span>

                                                                                </div>

                                                                                <div className="quiz-info-card">
                                                                                    <i className={`fas ${isPreTest ? 'fa-check text-success' : 'fa-trophy text-amber'}`}></i>
                                                                                    <span className="info-number">
                                                                                        {isPreTest ? "Bebas" : (() => {
                                                                                            const qMax = getQuizMaxScore(selectedQuiz);
                                                                                            const pScore = selectedQuiz.passing_score !== undefined ? selectedQuiz.passing_score : 70;
                                                                                            return selectedQuiz?.scoring_mode === 'weighted' && qMax !== 100
                                                                                                ? `${formatScoreValue(pScore)}/${formatScoreValue(qMax)}`
                                                                                                : `${formatScoreValue(pScore)}/100`;
                                                                                        })()}
                                                                                    </span>
                                                                                    <span className="info-label">{isPreTest ? "Tanpa Batas Nilai" : "Skor Minimal Lulus"}</span>
                                                                                </div>

                                                                                {selectedQuiz.quiz_type === 'pre_post_test' ? (
                                                                                    <div className="quiz-info-card">
                                                                                        <i className="fas fa-shield-alt text-teal"></i>
                                                                                        <span className="info-number">1x</span>
                                                                                        <span className="info-label">Dikerjakan Sekali</span>
                                                                                    </div>
                                                                                ) : (
                                                                                    <div className="quiz-info-card">
                                                                                        <i className="fas fa-redo"></i>
                                                                                        <span className={`info-number ${selectedQuiz.today_attempts >= 3 ? "text-danger" : "text-warning"}`}>
                                                                                            {selectedQuiz.today_attempts || 0}/3
                                                                                        </span>
                                                                                        <span className="info-label">Percobaan Hari Ini</span>
                                                                                    </div>
                                                                                )}

                                                                            </div>

                                                                            {(() => {
                                                                                const qMax = getQuizMaxScore(selectedQuiz);
                                                                                if (isPreTest && selectedQuiz.has_pre_test) {
                                                                                    const preScoreFormatted = formatQuizScoreWithMax(
                                                                                        selectedQuiz.pre_test_score || 0,
                                                                                        qMax,
                                                                                        selectedQuiz.pre_test_points_earned,
                                                                                        selectedQuiz.scoring_mode
                                                                                    );
                                                                                    return (
                                                                                        <div className="alert alert-success d-flex align-items-center justify-content-between flex-wrap gap-2 py-2 px-3 mb-3 border-0 shadow-sm" style={{ background: '#ecfdf5', color: '#065f46', borderLeft: '4px solid #10b981' }}>
                                                                                            <div className="d-flex align-items-center gap-2">
                                                                                                <i className="fas fa-check-circle text-success fs-5"></i>
                                                                                                <div>
                                                                                                    <div className="fw-bold small">Pre-test Telah Diselesaikan</div>
                                                                                                    <div className="text-muted" style={{ fontSize: '12px' }}>Hasil diagnostik awal Anda telah tercatat.</div>
                                                                                                </div>
                                                                                            </div>
                                                                                            <div className="d-flex align-items-center gap-2">
                                                                                                <span className="badge bg-white text-success border border-success-subtle px-3 py-2 fw-bold" style={{ fontSize: '13px' }}>
                                                                                                    Skor Pre-test: {preScoreFormatted}
                                                                                                </span>
                                                                                            </div>
                                                                                        </div>
                                                                                    );
                                                                                }

                                                                                if (isPostTest && selectedQuiz.has_post_test) {
                                                                                    const postScoreVal = selectedQuiz.post_test_score || 0;
                                                                                    const postScoreFormatted = formatQuizScoreWithMax(
                                                                                        postScoreVal,
                                                                                        qMax,
                                                                                        selectedQuiz.post_test_points_earned,
                                                                                        selectedQuiz.scoring_mode
                                                                                    );
                                                                                    const predicateLabel = selectedQuiz.post_test_predicate || getScorePredicate(postScoreVal, qMax)?.label;
                                                                                    const isPostPassed = Boolean(selectedQuiz.is_passed);
                                                                                    return (
                                                                                        <div className={`alert ${isPostPassed ? 'alert-success' : 'alert-danger'} d-flex align-items-center justify-content-between flex-wrap gap-2 py-2 px-3 mb-3 border-0 shadow-sm`} style={{ background: isPostPassed ? '#ecfdf5' : '#fef2f2', color: isPostPassed ? '#065f46' : '#991b1b', borderLeft: `4px solid ${isPostPassed ? '#10b981' : '#ef4444'}` }}>
                                                                                            <div className="d-flex align-items-center gap-2">
                                                                                                <i className={`fas ${isPostPassed ? 'fa-award text-success' : 'fa-times-circle text-danger'} fs-5`}></i>
                                                                                                <div>
                                                                                                    <div className="fw-bold small">
                                                                                                        Post-test Telah Diselesaikan &bull; {isPostPassed ? 'Lulus' : 'Belum Lulus'}
                                                                                                    </div>
                                                                                                    {predicateLabel && (
                                                                                                        <div className="text-muted" style={{ fontSize: '12px' }}>Predikat: <strong>{predicateLabel}</strong></div>
                                                                                                    )}
                                                                                                </div>
                                                                                            </div>
                                                                                            <div className="d-flex align-items-center gap-2">
                                                                                                <span className={`badge bg-white ${isPostPassed ? 'text-success border-success-subtle' : 'text-danger border-danger-subtle'} border px-3 py-2 fw-bold`} style={{ fontSize: '13px' }}>
                                                                                                    Skor Post-test: {postScoreFormatted}
                                                                                                </span>
                                                                                            </div>
                                                                                        </div>
                                                                                    );
                                                                                }

                                                                                const hasRegularAttempt = selectedQuiz.quiz_type !== 'pre_post_test' && (
                                                                                    (selectedQuiz.attempts_count || 0) > 0 ||
                                                                                    (selectedQuiz.today_attempts || 0) > 0 ||
                                                                                    (selectedQuiz.best_score || 0) > 0 ||
                                                                                    (selectedQuiz.last_score !== null && selectedQuiz.last_score !== undefined) ||
                                                                                    Boolean(selectedQuiz.is_passed)
                                                                                );

                                                                                if (hasRegularAttempt) {
                                                                                    const bestScoreFormatted = formatQuizScoreWithMax(
                                                                                        selectedQuiz.best_score || 0,
                                                                                        qMax,
                                                                                        selectedQuiz.best_points_earned !== undefined ? selectedQuiz.best_points_earned : selectedQuiz.points_earned,
                                                                                        selectedQuiz.scoring_mode
                                                                                    );
                                                                                    const lastScoreVal = selectedQuiz.last_score !== null && selectedQuiz.last_score !== undefined
                                                                                        ? selectedQuiz.last_score
                                                                                        : (selectedQuiz.best_score || 0);
                                                                                    const lastScoreFormatted = formatQuizScoreWithMax(
                                                                                        lastScoreVal,
                                                                                        qMax,
                                                                                        selectedQuiz.last_points_earned !== undefined ? selectedQuiz.last_points_earned : selectedQuiz.points_earned,
                                                                                        selectedQuiz.scoring_mode
                                                                                    );
                                                                                    const isPassed = Boolean(selectedQuiz.is_passed);
                                                                                    return (
                                                                                        <div className={`alert ${isPassed ? 'alert-success' : 'alert-warning'} d-flex align-items-center justify-content-between flex-wrap gap-2 py-2 px-3 mb-3 border-0 shadow-sm`} style={{ background: isPassed ? '#ecfdf5' : '#fffbeb', color: isPassed ? '#065f46' : '#92400e', borderLeft: `4px solid ${isPassed ? '#10b981' : '#f59e0b'}` }}>
                                                                                            <div className="d-flex align-items-center gap-2">
                                                                                                <i className={`fas ${isPassed ? 'fa-check-circle text-success' : 'fa-history text-warning'} fs-5`}></i>
                                                                                                <div>
                                                                                                    <div className="fw-bold small">
                                                                                                        Riwayat Skor Kuis &bull; {isPassed ? 'Lulus' : 'Belum Lulus'}
                                                                                                    </div>
                                                                                                    <div className="text-muted" style={{ fontSize: '12px' }}>
                                                                                                        {isPassed ? 'Nilai kelulusan telah terpenuhi.' : 'Anda dapat mencoba kembali untuk meningkatkan skor.'}
                                                                                                    </div>
                                                                                                </div>
                                                                                            </div>
                                                                                            <div className="d-flex align-items-center gap-2 flex-wrap">
                                                                                                <span className={`badge bg-white ${isPassed ? 'text-success border-success-subtle' : 'text-dark border-warning-subtle'} border px-2 py-2 fw-bold`} style={{ fontSize: '12.5px' }}>
                                                                                                    <i className="fas fa-trophy me-1 text-warning"></i>Skor Terbaik: {bestScoreFormatted}
                                                                                                </span>
                                                                                                <span className="badge bg-white text-secondary border px-2 py-2 fw-semibold" style={{ fontSize: '12.5px' }}>
                                                                                                    <i className="fas fa-clock me-1 text-teal"></i>Skor Terakhir: {lastScoreFormatted}
                                                                                                </span>
                                                                                            </div>
                                                                                        </div>
                                                                                    );
                                                                                }

                                                                                return null;
                                                                            })()}

                                                                            {selectedQuiz.quiz_type !== 'pre_post_test' && selectedQuiz.today_attempts > 0 && (

                                                                                <div className={`quiz-attempt-warning ${selectedQuiz.can_attempt ? "warning" : "danger"}`}>

                                                                                    <i className={`fas ${selectedQuiz.can_attempt ? "fa-exclamation-triangle" : "fa-ban"} me-2`}></i>

                                                                                    {selectedQuiz.can_attempt

                                                                                        ? `Anda telah menggunakan ${selectedQuiz.today_attempts} dari 3 percobaan harian. ${3 - selectedQuiz.today_attempts} percobaan tersisa.`

                                                                                        : "Anda telah mencapai batas harian 3 percobaan. Silakan coba lagi besok."

                                                                                    }

                                                                                </div>

                                                                            )}



                                                                            <div className="quiz-rules">

                                                                                <h6>Aturan {isPreTest ? "Pre-test" : isPostTest ? "Post-test" : "Kuis"}:</h6>

                                                                                <ul>

                                                                                    <li>
                                                                                        {selectedQuiz.duration_minutes === 0
                                                                                            ? <span>Waktu pengerjaan: <strong>Tanpa batas waktu</strong></span>
                                                                                            : <span>Durasi pengerjaan: <strong>{selectedQuiz.duration_minutes || selectedQuiz.total_questions || 15} menit</strong></span>
                                                                                        }
                                                                                    </li>

                                                                                    {selectedQuiz.scoring_mode === 'weighted' && (
                                                                                        <li><strong>Mode Penilaian:</strong> Berbobot (tiap pilihan jawaban memiliki bobot poin tertentu, total skor maksimal: <strong>{formatScoreValue(getQuizMaxScore(selectedQuiz))}</strong>)</li>
                                                                                    )}

                                                                                    {isPreTest ? (

                                                                                        <>

                                                                                            <li><strong>Dikerjakan sekali saja.</strong> Skor dan hasil baru akan terhitung dan dikunci setelah Anda mengklik tombol <strong>Kirim Kuis</strong>.</li>

                                                                                            <li>Jika Anda belum mengklik Kirim Kuis, Anda masih dapat mengulang atau melanjutkan pengerjaan Pre-test.</li>

                                                                                            <li>Tidak ada batas nilai kelulusan minimal (murni diagnostik). Setelah Anda mengklik Kirim Kuis, seluruh materi kurikulum kursus akan langsung terbuka.</li>

                                                                                        </>

                                                                                    ) : isPostTest ? (

                                                                                        <>

                                                                                            <li><strong>Dikerjakan sekali saja.</strong> Skor dan hasil baru akan terhitung dan dikunci setelah Anda mengklik tombol <strong>Kirim Kuis</strong>.</li>

                                                                                            <li>Jika Anda belum mengklik Kirim Kuis, Anda masih dapat mengulang atau melanjutkan pengerjaan Post-test.</li>

                                                                                            <li>Penyelesaian Post-test merupakan syarat wajib untuk menerbitkan sertifikat resmi (Skor minimal kelulusan: <strong>{(() => {
                                                                                                const qMax = getQuizMaxScore(selectedQuiz);
                                                                                                const pScore = selectedQuiz.passing_score !== undefined ? selectedQuiz.passing_score : 70;
                                                                                                return selectedQuiz?.scoring_mode === 'weighted' && qMax !== 100 ? `${formatScoreValue(pScore)}/${formatScoreValue(qMax)}` : `${formatScoreValue(pScore)}/100`;
                                                                                            })()}</strong>).</li>
                                                                                        </>
                                                                                    ) : (
                                                                                        <>
                                                                                            <li>Anda memerlukan skor minimal <strong>{(() => {
                                                                                                const qMax = getQuizMaxScore(selectedQuiz);
                                                                                                const pScore = selectedQuiz.passing_score !== undefined ? selectedQuiz.passing_score : 70;
                                                                                                return selectedQuiz?.scoring_mode === 'weighted' && qMax !== 100 ? `${formatScoreValue(pScore)}/${formatScoreValue(qMax)}` : `${formatScoreValue(pScore)}/100`;
                                                                                            })()}</strong> untuk lulus kuis ini</li>

                                                                                            <li>Anda dapat mencoba kuis ini maksimal 3 kali per hari</li>

                                                                                        </>

                                                                                    )}

                                                                                    <li>Setelah dimulai, Anda tidak dapat menjeda tes</li>

                                                                                </ul>

                                                                            </div>



                                                                            <div className="quiz-start-actions flex-wrap align-items-center justify-content-end">

                                                                                <LessonNavigationButtons
                                                                                    curriculumNav={quizCurriculumNav}
                                                                                    isCurrentCompleted={Boolean(quizCurriculumNav?.isCurrentCompleted)}
                                                                                    compact={false}
                                                                                    renderMiddle={
                                                                                        <>
                                                                                            {selectedQuiz.quiz_type === 'pre_post_test' ? (
                                                                                                (isPreTest && selectedQuiz.has_pre_test) ? (
                                                                                                    <button className="btn btn-secondary btn-sm" disabled>
                                                                                                        <i className="fas fa-lock me-1"></i>
                                                                                                        Pre-test Sudah Selesai (Nilai: {formatQuizScoreWithMax(selectedQuiz.pre_test_score || 0, getQuizMaxScore(selectedQuiz), selectedQuiz.pre_test_points_earned, selectedQuiz.scoring_mode)})
                                                                                                    </button>
                                                                                                ) : (isPostTest && selectedQuiz.has_post_test) ? (
                                                                                                    <button className="btn btn-secondary btn-sm" disabled>
                                                                                                        <i className="fas fa-lock me-1"></i>
                                                                                                        Post-test Sudah Selesai (Nilai: {formatQuizScoreWithMax(selectedQuiz.post_test_score || 0, getQuizMaxScore(selectedQuiz), selectedQuiz.post_test_points_earned, selectedQuiz.scoring_mode)}{selectedQuiz.post_test_predicate ? ` - ${selectedQuiz.post_test_predicate}` : (selectedQuiz.post_test_score ? ` - ${getScorePredicate(selectedQuiz.post_test_score, getQuizMaxScore(selectedQuiz))?.label}` : '')})
                                                                                                    </button>
                                                                                                ) : (isPostTest && !canTakePostTest) ? (
                                                                                                    <div className="d-flex flex-column align-items-end gap-1">
                                                                                                        <div className="d-flex gap-2 flex-wrap justify-content-end">
                                                                                                            {!allGamesCompleted && hasCourseGames && (
                                                                                                                <button
                                                                                                                    type="button"
                                                                                                                    className="btn btn-primary btn-sm fw-bold"
                                                                                                                    onClick={() => {
                                                                                                                        setActiveTab('gamification');
                                                                                                                        const gamificationTabBtn = document.querySelector('#gamification-tab');
                                                                                                                        if (gamificationTabBtn && window.bootstrap?.Tab) {
                                                                                                                            window.bootstrap.Tab.getOrCreateInstance(gamificationTabBtn).show();
                                                                                                                        }
                                                                                                                    }}
                                                                                                                >
                                                                                                                    <i className="fas fa-gamepad me-1"></i>
                                                                                                                    Kerjakan Gamifikasi
                                                                                                                </button>
                                                                                                            )}
                                                                                                            <button className="btn btn-secondary btn-sm" disabled>
                                                                                                                <i className="fas fa-lock me-1"></i>
                                                                                                                Post-test Terkunci
                                                                                                            </button>
                                                                                                        </div>
                                                                                                        {postTestLockReason && (
                                                                                                            <small className="text-danger fw-semibold text-end mt-1" style={{ maxWidth: '360px', fontSize: '11px' }}>
                                                                                                                <i className="fas fa-exclamation-circle me-1"></i>
                                                                                                                {postTestLockReason}
                                                                                                            </small>
                                                                                                        )}
                                                                                                    </div>
                                                                                                ) : (
                                                                                                    <button className="btn btn-teal btn-sm" onClick={startQuiz}>
                                                                                                        <i className="fas fa-play me-1"></i>
                                                                                                        {isPreTest ? "Mulai Pre-test Sekarang" : "Mulai Post-test Sekarang"}
                                                                                                    </button>
                                                                                                )
                                                                                            ) : selectedQuiz.can_attempt ? (

                                                                                                <button className="btn btn-teal btn-sm" onClick={startQuiz}>

                                                                                                    <i className="fas fa-play me-1"></i>

                                                                                                    Mulai Kuis

                                                                                                </button>

                                                                                            ) : (

                                                                                                <button className="btn btn-secondary btn-sm" disabled>

                                                                                                    <i className="fas fa-ban me-1"></i>

                                                                                                    Batas Harian Tercapai

                                                                                                </button>

                                                                                            )}
                                                                                        </>
                                                                                    }
                                                                                />

                                                                            </div>

                                                                        </div>

                                                                    </div>

                                                                );

                                                            })()}



                                                            {/* Active Quiz Screen */}

                                                            {isQuizActive && selectedQuiz && (

                                                                <div className="quiz-active-screen-inline">

                                                                    {/* ✨ Progress Bar Waktu Pengerjaan (Merah Tipis) di Atas Progress Bar Soal */}
                                                                    {selectedQuiz.duration_minutes > 0 && (
                                                                        <div
                                                                            className="quiz-time-progress-bar"
                                                                            title={`Sisa Waktu: ${Math.floor(timeRemaining / 60)}:${(timeRemaining % 60).toString().padStart(2, "0")}`}
                                                                        >
                                                                            <div
                                                                                className="quiz-time-progress-fill"
                                                                                style={{
                                                                                    width: `${Math.max(0, Math.min(100, (timeRemaining / ((Number(selectedQuiz.duration_minutes) || 15) * 60)) * 100))}%`
                                                                                }}
                                                                            ></div>
                                                                        </div>
                                                                    )}

                                                                    <div className="quiz-question-progress-bar">

                                                                        <div

                                                                            className="quiz-question-progress-fill"

                                                                            style={{ width: `${((currentQuestionIndex + 1) / (selectedQuiz.questions?.length || 1)) * 100}%` }}

                                                                        ></div>

                                                                    </div>

                                                                    <div className="quiz-question-header">

                                                                        <div className="quiz-progress-info">

                                                                            <div className="question-counter">

                                                                                Pertanyaan {currentQuestionIndex + 1} dari {selectedQuiz.questions?.length || 0}

                                                                            </div>

                                                                            {selectedQuiz.scoring_mode === 'weighted' && (() => {
                                                                                const currentQ = selectedQuiz.questions?.[currentQuestionIndex];
                                                                                const choices = currentQ?.choices || [];
                                                                                const weights = choices.map(c => Number(c.point_weight || 0));
                                                                                const maxQWeight = weights.length > 0 ? Math.max(...weights) : 0;
                                                                                return maxQWeight > 0 ? (
                                                                                    <span className="badge bg-amber-subtle text-amber border border-amber-subtle px-2 py-0.5 rounded-pill small" style={{ fontSize: '11px' }}>
                                                                                        <i className="fas fa-star me-1"></i>Maks. {formatScoreValue(maxQWeight)} Poin
                                                                                    </span>
                                                                                ) : null;
                                                                            })()}

                                                                            <div className="quiz-timer">

                                                                                <i className={`fas ${selectedQuiz.duration_minutes === 0 ? "fa-infinity" : "fa-clock"} me-2`}></i>

                                                                                {selectedQuiz.duration_minutes === 0 ? "Tanpa Batas" : `${Math.floor(timeRemaining / 60)}:${(timeRemaining % 60).toString().padStart(2, "0")}`}

                                                                            </div>

                                                                        </div>

                                                                        <div className="quiz-header-actions ms-auto ps-2 d-flex align-items-center gap-2">
                                                                            <button
                                                                                type="button"
                                                                                className={`btn btn-sm ${showQuestionPalette ? 'btn-primary text-white' : 'btn-outline-primary'} d-flex align-items-center gap-1 shadow-sm quiz-palette-toggle-btn`}
                                                                                onClick={() => setShowQuestionPalette(prev => !prev)}
                                                                                title={showQuestionPalette ? "Sembunyikan Nomor Soal" : "Tampilkan Nomor Soal"}
                                                                            >
                                                                                <i className="fas fa-th-large"></i>
                                                                                <span className="d-none d-sm-inline">{showQuestionPalette ? "Tutup Nomor" : "Nomor Soal"}</span>
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1 quiz-fullscreen-toggle-btn shadow-sm"
                                                                                onClick={toggleQuizFullscreen}
                                                                                title={isQuizFullscreen ? "Keluar Layar Penuh (ESC)" : "Layar Penuh"}
                                                                            >
                                                                                <i className={`fas ${isQuizFullscreen ? "fa-compress" : "fa-expand"}`}></i>
                                                                                <span className="d-none d-sm-inline">{isQuizFullscreen ? "Keluar Layar Penuh" : "Layar Penuh"}</span>
                                                                            </button>
                                                                        </div>

                                                                    </div>



                                                                    {selectedQuiz.questions && selectedQuiz.questions[currentQuestionIndex] && (

                                                                        <div className="quiz-active-body">

                                                                            <div className="quiz-question-section">

                                                                                <div className="question-text">

                                                                                    {selectedQuiz.questions[currentQuestionIndex].question_text}

                                                                                </div>



                                                                                <div className="quiz-choices">

                                                                                    {selectedQuiz.questions[currentQuestionIndex].choices?.map((choice) => (

                                                                                        <div key={choice.choice_id} className="quiz-choice">

                                                                                            <label className="quiz-choice-label">

                                                                                                <input

                                                                                                    type="radio"

                                                                                                    name={`question_${selectedQuiz.questions[currentQuestionIndex].question_id}`}

                                                                                                    value={choice.choice_id}

                                                                                                    checked={quizAnswers[selectedQuiz.questions[currentQuestionIndex].question_id] == choice.choice_id}

                                                                                                    onChange={(e) => {

                                                                                                        const newAnswers = {

                                                                                                            ...quizAnswers,

                                                                                                            [selectedQuiz.questions[currentQuestionIndex].question_id]: choice.choice_id

                                                                                                        };

                                                                                                        setQuizAnswers(newAnswers);

                                                                                                        currentQuizStateRef.current.answers = newAnswers;

                                                                                                        if (isQuizActive && selectedQuiz) {

                                                                                                            saveQuizProgress(selectedQuiz, newAnswers, currentQuestionIndex, timeRemaining, quizStartTime);

                                                                                                        }

                                                                                                    }}

                                                                                                />

                                                                                                <span className="quiz-choice-text">{choice.choice_text}</span>

                                                                                                <span className="quiz-choice-indicator"></span>

                                                                                            </label>

                                                                                        </div>

                                                                                    ))}

                                                                                </div>



                                                                                <div className="quiz-navigation">

                                                                                    <button

                                                                                        className="btn btn-sm btn-outline-primary"

                                                                                        onClick={() => {

                                                                                            const newIndex = Math.max(0, currentQuestionIndex - 1);

                                                                                            setCurrentQuestionIndex(newIndex);

                                                                                            currentQuizStateRef.current.questionIndex = newIndex;

                                                                                            if (isQuizActive && selectedQuiz) {

                                                                                                saveQuizProgress(selectedQuiz, quizAnswers, newIndex, timeRemaining, quizStartTime);

                                                                                            }

                                                                                        }}

                                                                                        disabled={currentQuestionIndex === 0}

                                                                                    >

                                                                                        <i className="fas fa-arrow-left me-1"></i>

                                                                                        Sebelumnya

                                                                                    </button>



                                                                                    {/* Ragu-ragu / Tandai Soal Button */}

                                                                                    {(() => {

                                                                                        const currentQId = selectedQuiz.questions[currentQuestionIndex]?.question_id;

                                                                                        const isCurrentMarked = currentQId && markedQuestions.includes(currentQId);

                                                                                        return (

                                                                                            <button

                                                                                                type="button"

                                                                                                className={`btn btn-sm quiz-nav-btn quiz-mark-btn ${isCurrentMarked ? 'marked-active' : ''}`}

                                                                                                onClick={() => currentQId && toggleMarkQuestion(currentQId)}

                                                                                                title={isCurrentMarked ? "Hapus tanda ragu-ragu" : "Tandai soal ini sebagai ragu-ragu"}

                                                                                            >

                                                                                                <i className={`fas fa-flag ${isCurrentMarked ? 'text-white' : 'text-warning'} me-1`}></i>

                                                                                                <span>{isCurrentMarked ? "Ragu-ragu (Ditandai)" : "Ragu-ragu"}</span>

                                                                                            </button>

                                                                                        );

                                                                                    })()}



                                                                                    {currentQuestionIndex < (selectedQuiz.questions?.length || 0) - 1 ? (

                                                                                        <button

                                                                                            type="button"

                                                                                            className="btn btn-sm btn-primary quiz-nav-btn next-btn"

                                                                                            onClick={() => {

                                                                                                const newIndex = currentQuestionIndex + 1;

                                                                                                setCurrentQuestionIndex(newIndex);

                                                                                                currentQuizStateRef.current.questionIndex = newIndex;

                                                                                                if (isQuizActive && selectedQuiz) {

                                                                                                    saveQuizProgress(selectedQuiz, quizAnswers, newIndex, timeRemaining, quizStartTime);

                                                                                                }

                                                                                            }}

                                                                                        >

                                                                                            Berikutnya

                                                                                            <i className="fas fa-arrow-right ms-1"></i>

                                                                                        </button>

                                                                                    ) : (

                                                                                        <button

                                                                                            type="button"

                                                                                            className="btn btn-sm btn-success quiz-nav-btn submit-btn"

                                                                                            onClick={() => submitQuiz()}

                                                                                        >

                                                                                            <i className="fas fa-check me-1"></i>

                                                                                            Kirim Kuis

                                                                                        </button>

                                                                                    )}

                                                                                </div>

                                                                            </div>



                                                                            {/* Question Status Palette / Sidebar */}

                                                                            {showQuestionPalette && (

                                                                                <aside className="quiz-question-palette" aria-label="Navigasi Nomor Soal">

                                                                                    <div className="quiz-palette-header">

                                                                                        <h6 className="quiz-palette-title">

                                                                                            <i className="fas fa-th-large text-primary"></i>

                                                                                            <span>Nomor Soal</span>

                                                                                        </h6>

                                                                                        <span className="badge bg-light text-dark border">

                                                                                            {selectedQuiz.questions?.filter(q => quizAnswers[q.question_id] !== undefined && quizAnswers[q.question_id] !== null && quizAnswers[q.question_id] !== "").length} / {selectedQuiz.questions?.length || 0} Terjawab

                                                                                        </span>

                                                                                    </div>



                                                                                    <div className="quiz-palette-legend">

                                                                                        <div className="quiz-legend-item" title="Sudah dijawab">

                                                                                            <span className="quiz-legend-box answered"><i className="fas fa-check"></i></span>

                                                                                            <span>Sudah</span>

                                                                                        </div>

                                                                                        <div className="quiz-legend-item" title="Ragu-ragu">

                                                                                            <span className="quiz-legend-box marked"><i className="fas fa-flag"></i></span>

                                                                                            <span>Ragu</span>

                                                                                        </div>

                                                                                        <div className="quiz-legend-item" title="Belum dijawab">

                                                                                            <span className="quiz-legend-box unanswered"></span>

                                                                                            <span>Belum</span>

                                                                                        </div>

                                                                                    </div>



                                                                                    <div className="quiz-palette-grid">

                                                                                        {selectedQuiz.questions?.map((q, idx) => {

                                                                                            const isAnswered = quizAnswers[q.question_id] !== undefined && quizAnswers[q.question_id] !== null && quizAnswers[q.question_id] !== "";

                                                                                            const isMarked = markedQuestions.includes(q.question_id);

                                                                                            const isCurrent = currentQuestionIndex === idx;



                                                                                            let statusClass = "unanswered";

                                                                                            if (isMarked) {

                                                                                                statusClass = "marked";

                                                                                            } else if (isAnswered) {

                                                                                                statusClass = "answered";

                                                                                            }



                                                                                            return (

                                                                                                <button

                                                                                                    key={q.question_id || idx}

                                                                                                    type="button"

                                                                                                    className={`quiz-palette-box ${statusClass} ${isCurrent ? 'current' : ''}`}

                                                                                                    onClick={() => {

                                                                                                        setCurrentQuestionIndex(idx);

                                                                                                        currentQuizStateRef.current.questionIndex = idx;

                                                                                                        if (isQuizActive && selectedQuiz) {

                                                                                                            saveQuizProgress(selectedQuiz, quizAnswers, idx, timeRemaining, quizStartTime);

                                                                                                        }

                                                                                                    }}

                                                                                                    title={`Soal ${idx + 1}: ${isMarked ? 'Ragu-ragu' : isAnswered ? 'Sudah Dijawab' : 'Belum Dijawab'}${isCurrent ? ' (Sedang Dikerjakan)' : ''}`}

                                                                                                    aria-label={`Pindah ke soal ${idx + 1}`}

                                                                                                >

                                                                                                    <span className="quiz-palette-box-num">{idx + 1}</span>

                                                                                                    {isMarked ? (

                                                                                                        <i className="fas fa-flag quiz-palette-box-icon"></i>

                                                                                                    ) : isAnswered ? (

                                                                                                        <i className="fas fa-check quiz-palette-box-icon"></i>

                                                                                                    ) : null}

                                                                                                </button>

                                                                                            );

                                                                                        })}

                                                                                    </div>



                                                                                    <div className="quiz-palette-footer text-center">

                                                                                        <small className="text-muted">

                                                                                            Klik nomor untuk berpindah soal

                                                                                        </small>

                                                                                    </div>

                                                                                </aside>

                                                                            )}

                                                                        </div>

                                                                    )}

                                                                </div>

                                                            )}



                                                            {/* Quiz Result Screen */}

                                                            {showQuizResult && quizResult && (() => {

                                                                const isPreTest = selectedQuiz?.quiz_type === 'pre_post_test' && (!selectedQuiz?.has_pre_test || selectedQuiz?.current_mode === 'pre_test' || quizResult?.is_pre_test);

                                                                const isPostTest = selectedQuiz?.quiz_type === 'pre_post_test' && (selectedQuiz?.has_pre_test || selectedQuiz?.current_mode === 'post_test' || quizResult?.is_post_test);



                                                                return (

                                                                    <div className="quiz-result-screen-inline">

                                                                        <div className="quiz-result-header-top d-flex align-items-center justify-content-between flex-wrap gap-2">

                                                                            <div className="quiz-result-header-content d-flex align-items-center gap-2">

                                                                                <div className={`quiz-result-icon-box ${isPreTest || quizResult.passed ? "success" : "failure"}`}>

                                                                                    <i className={`fas ${isPreTest ? "fa-clipboard-check" : quizResult.passed ? "fa-trophy" : "fa-times-circle"}`}></i>

                                                                                </div>

                                                                                <div className="quiz-result-title-wrapper">

                                                                                    <h4 className="quiz-result-title">{selectedQuiz?.title}</h4>

                                                                                    <small className="quiz-result-description">

                                                                                        {isPreTest

                                                                                            ? "Pre-test selesai! Pemahaman awal Anda telah tercatat dan kurikulum kursus kini telah terbuka."

                                                                                            : isPostTest

                                                                                                ? "Post-test selesai! Evaluasi akhir Anda telah tercatat dan syarat sertifikat telah terpenuhi."

                                                                                                : (quizResult.passed ? "Selamat! Anda telah berhasil lulus kuis ini!" : "Teruslah berlatih untuk hasil yang lebih baik")}

                                                                                    </small>

                                                                                </div>

                                                                            </div>

                                                                            <div className="quiz-header-actions ms-auto ps-2">
                                                                                <button
                                                                                    type="button"
                                                                                    className="btn btn-sm btn-outline-secondary d-flex align-items-center gap-1 quiz-fullscreen-toggle-btn shadow-sm"
                                                                                    onClick={toggleQuizFullscreen}
                                                                                    title={isQuizFullscreen ? "Keluar Layar Penuh (ESC)" : "Layar Penuh"}
                                                                                >
                                                                                    <i className={`fas ${isQuizFullscreen ? "fa-compress" : "fa-expand"}`}></i>
                                                                                    <span className="d-none d-sm-inline">{isQuizFullscreen ? "Keluar Layar Penuh" : "Layar Penuh"}</span>
                                                                                </button>
                                                                            </div>

                                                                        </div>



                                                                        <div className="quiz-result">

                                                                            <div className="quiz-result-status">

                                                                                <h5 className={`quiz-result-status-title ${isPreTest || quizResult.passed ? "text-success" : "text-danger"}`}>

                                                                                    {isPreTest ? "✅ Pre-test Berhasil Diselesaikan!" : isPostTest ? "🎉 Post-test Berhasil Diselesaikan!" : quizResult.passed ? "🎉 Selamat! Kuis Lulus" : "❌ Kuis Belum Lulus"}

                                                                                </h5>

                                                                                <p className="quiz-result-status-message">

                                                                                    {isPreTest

                                                                                        ? "Hasil diagnostik pemahaman awal Anda berhasil disimpan. Anda kini dapat mulai mempelajari materi pada kurikulum."

                                                                                        : isPostTest

                                                                                            ? "Rangkaian evaluasi akhir Anda telah tuntas. Anda kini dapat menerbitkan sertifikat resmi kursus ini."

                                                                                            : quizResult.passed

                                                                                                ? "Anda telah berhasil lulus kuis ini dengan baik!"

                                                                                                : `Anda membutuhkan skor minimal ${(() => {
                                                                                                    const qMax = getQuizMaxScore(selectedQuiz);
                                                                                                    const pScore = selectedQuiz.passing_score !== undefined ? selectedQuiz.passing_score : 70;
                                                                                                    return selectedQuiz?.scoring_mode === 'weighted' && qMax !== 100 ? `${formatScoreValue(pScore)}/${formatScoreValue(qMax)}` : `${formatScoreValue(pScore)}/100`;
                                                                                                })()} atau lebih untuk lulus kuis ini. Silakan review materi dan coba lagi!`}
                                                                                </p>
                                                                            </div>

                                                                            <div className="quiz-result-stats-cards">
                                                                                <div className="result-stat-card">
                                                                                    <i className="fas fa-award text-amber"></i>
                                                                                    <span className="stat-label">Skor Akhir</span>
                                                                                    <span className={`stat-number ${isPreTest || quizResult.passed ? "text-success" : "text-danger"}`}>
                                                                                        {formatQuizScoreWithMax(
                                                                                            quizResult.score,
                                                                                            quizResult.max_possible_points || getQuizMaxScore(selectedQuiz),
                                                                                            quizResult.points_earned,
                                                                                            selectedQuiz.scoring_mode
                                                                                        )}
                                                                                    </span>
                                                                                </div>

                                                                                {selectedQuiz.scoring_mode === 'weighted' && (quizResult.points_earned !== undefined || quizResult.score !== undefined) ? (
                                                                                    <div className="result-stat-card">
                                                                                        <i className="fas fa-star text-amber"></i>
                                                                                        <span className="stat-label">Total Poin</span>
                                                                                        <span className="stat-number">
                                                                                            {formatQuizScoreWithMax(
                                                                                                quizResult.score,
                                                                                                quizResult.max_possible_points || getQuizMaxScore(selectedQuiz),
                                                                                                quizResult.points_earned,
                                                                                                selectedQuiz.scoring_mode
                                                                                            )}
                                                                                        </span>
                                                                                    </div>
                                                                                ) : (
                                                                                    <div className="result-stat-card">
                                                                                        <i className="fas fa-check-circle"></i>
                                                                                        <span className="stat-label">Benar</span>
                                                                                        <span className="stat-number">
                                                                                            {quizResult.correct_answers}/{quizResult.total_questions}
                                                                                        </span>
                                                                                    </div>
                                                                                )}

                                                                                <div className="result-stat-card">

                                                                                    <i className="fas fa-hourglass-end"></i>

                                                                                    <span className="stat-label">Waktu</span>

                                                                                    <span className="stat-number">

                                                                                        {(() => {

                                                                                            const timeTaken = quizResult.time_taken || 0;

                                                                                            const minutes = Math.floor(timeTaken / 60);

                                                                                            const seconds = timeTaken % 60;

                                                                                            return `${minutes}:${seconds.toString().padStart(2, "0")}`;

                                                                                        })()}

                                                                                    </span>

                                                                                </div>

                                                                                <div className="result-stat-card">

                                                                                    <i className="fas fa-redo"></i>

                                                                                    <span className="stat-label">Sisa</span>

                                                                                    <span className={`stat-number ${quizResult.attempts_left === 0 ? "text-danger" : "text-warning"}`}>

                                                                                        {quizResult.attempts_left || 0}

                                                                                    </span>

                                                                                </div>

                                                                            </div>

                                                                            {/* Lencana Predikat Kelulusan (Post-Test / Evaluasi Kuis) */}
                                                                            {!isPreTest && (() => {
                                                                                const pred = getScorePredicate(quizResult.score, quizResult.max_possible_points || getQuizMaxScore(selectedQuiz));
                                                                                if (!pred) return null;
                                                                                return (
                                                                                    <div className={`quiz-predicate-feedback-card p-3 my-2 rounded-3 border ${pred.badgeClass} shadow-xs`}>
                                                                                        <div className="d-flex align-items-center justify-content-between flex-wrap gap-2">
                                                                                            <div className="d-flex align-items-center gap-2.5">
                                                                                                <div className="predicate-avatar-icon">
                                                                                                    <i className={`fas ${pred.icon}`}></i>
                                                                                                </div>
                                                                                                <div>
                                                                                                    <div className="d-flex align-items-center gap-2 flex-wrap mb-1">
                                                                                                        <span className="text-uppercase fw-bold text-muted small" style={{ letterSpacing: '0.5px', fontSize: '11px' }}>
                                                                                                            Umpan Balik Predikat
                                                                                                        </span>
                                                                                                        <span className={`badge rounded-pill fw-bold px-2.5 py-1 ${pred.pillClass}`} style={{ fontSize: '11px' }}>
                                                                                                            Predikat {pred.label}
                                                                                                        </span>
                                                                                                    </div>
                                                                                                    <p className="predicate-desc mb-0 small text-slate-700" style={{ lineHeight: '1.4' }}>
                                                                                                        {pred.desc}
                                                                                                    </p>
                                                                                                </div>
                                                                                            </div>
                                                                                            <div className="predicate-score-pill text-center px-3 py-1.5 rounded-2 border bg-white shadow-2xs">
                                                                                                <small className="text-muted d-block" style={{ fontSize: '10px', fontWeight: 600 }}>SKOR AKHIR</small>
                                                                                                <strong className="fs-6 fw-bold text-slate-800">
                                                                                                    {formatQuizScoreWithMax(
                                                                                                        quizResult.score,
                                                                                                        quizResult.max_possible_points || getQuizMaxScore(selectedQuiz),
                                                                                                        quizResult.points_earned,
                                                                                                        selectedQuiz.scoring_mode
                                                                                                    )}
                                                                                                </strong>
                                                                                            </div>
                                                                                        </div>
                                                                                    </div>
                                                                                );
                                                                            })()}

                                                                            {/* Transparansi Evaluasi Pre-Test vs Post-Test (Learning Gain) */}
                                                                            {quizResult.learning_comparison && (
                                                                                <div className="quiz-learning-gain-card p-3 my-2 rounded-3 border bg-white shadow-xs">
                                                                                    <div className="d-flex align-items-center justify-content-between mb-2 flex-wrap gap-2">
                                                                                        <span className="fw-bold text-slate-800 small text-uppercase">
                                                                                            <i className="fas fa-chart-line text-teal me-1"></i> Evaluasi Efektivitas Pembelajaran
                                                                                        </span>
                                                                                        <span className="badge bg-teal-subtle text-teal border border-teal-subtle px-2 py-1 fw-semibold">
                                                                                            {quizResult.learning_comparison.normalized_gain > 0
                                                                                                ? `Kompetensi Meningkat (+${quizResult.learning_comparison.normalized_gain}% Normalized Gain)`
                                                                                                : 'Hasil Evaluasi Tercatat'}
                                                                                        </span>
                                                                                    </div>
                                                                                    <div className="row g-2 align-items-center text-center">
                                                                                        <div className="col-4">
                                                                                            <div className="p-2 rounded bg-light border">
                                                                                                <small className="text-muted d-block" style={{ fontSize: '11px' }}>Skor Pre-Test</small>
                                                                                                <strong className="fs-6 text-slate-700">{quizResult.learning_comparison.pre_score}</strong>
                                                                                            </div>
                                                                                        </div>
                                                                                        <div className="col-4">
                                                                                            <div className="p-2 rounded bg-teal-subtle border border-teal-subtle">
                                                                                                <small className="text-teal d-block fw-semibold" style={{ fontSize: '11px' }}>Lonjakan Nilai</small>
                                                                                                <strong className="fs-6 text-teal">
                                                                                                    {quizResult.learning_comparison.improvement >= 0 ? '+' : ''}{quizResult.learning_comparison.improvement} Poin
                                                                                                </strong>
                                                                                            </div>
                                                                                        </div>
                                                                                        <div className="col-4">
                                                                                            <div className="p-2 rounded bg-light border">
                                                                                                <small className="text-muted d-block" style={{ fontSize: '11px' }}>Skor Post-Test</small>
                                                                                                <strong className="fs-6 text-slate-700">{quizResult.learning_comparison.post_score}</strong>
                                                                                            </div>
                                                                                        </div>
                                                                                    </div>
                                                                                </div>
                                                                            )}

                                                                            {/* Lencana Transparansi Integritas Anti-Cheat */}
                                                                            {quizResult.integrity && (
                                                                                quizResult.integrity.is_valid ? (
                                                                                    <div className="quiz-integrity-transparency-card valid p-2 my-2 rounded-3 border border-success-subtle bg-success-subtle text-dark">
                                                                                        <div className="d-flex align-items-center gap-2">
                                                                                            <div className="p-1 rounded-circle bg-success text-white d-flex align-items-center justify-content-center flex-shrink-0" style={{ width: '28px', height: '28px' }}>
                                                                                                <i className="fas fa-shield-halved" style={{ fontSize: '13px' }}></i>
                                                                                            </div>
                                                                                            <div className="flex-grow-1 min-w-0">
                                                                                                <div className="d-flex align-items-center justify-content-between flex-wrap gap-1">
                                                                                                    <span className="fw-bold text-success small">Ujian Terverifikasi Bebas Kecurangan (Valid)</span>
                                                                                                    <span className="badge bg-success text-white" style={{ fontSize: '10px' }}>Integritas Sah</span>
                                                                                                </div>
                                                                                                <small className="text-muted d-block" style={{ fontSize: '11px', lineHeight: '1.4' }}>
                                                                                                    Dikerjakan secara tertib dengan durasi waktu wajar dan tanpa anomali perpindahan layar ({quizResult.integrity.tab_switch_violations || 0} pelanggaran tab).
                                                                                                </small>
                                                                                            </div>
                                                                                        </div>
                                                                                    </div>
                                                                                ) : (
                                                                                    <div className="quiz-integrity-transparency-card pending p-2 my-2 rounded-3 border border-warning-subtle bg-warning-subtle text-dark">
                                                                                        <div className="d-flex align-items-start gap-2">
                                                                                            <div className="p-1 rounded-circle bg-warning text-dark d-flex align-items-center justify-content-center flex-shrink-0" style={{ width: '28px', height: '28px' }}>
                                                                                                <i className="fas fa-triangle-exclamation" style={{ fontSize: '13px' }}></i>
                                                                                            </div>
                                                                                            <div className="flex-grow-1 min-w-0">
                                                                                                <div className="d-flex align-items-center justify-content-between flex-wrap gap-1">
                                                                                                    <span className="fw-bold text-warning-emphasis small">Menunggu Peninjauan Instruktur</span>
                                                                                                    <span className="badge bg-warning text-dark border border-warning" style={{ fontSize: '10px' }}>Pace Cepat</span>
                                                                                                </div>
                                                                                                <small className="text-secondary d-block mt-0" style={{ fontSize: '11px', lineHeight: '1.4' }}>
                                                                                                    Durasi pengerjaan Anda terdeteksi sangat singkat. Nilai berhasil disimpan, namun penerbitan sertifikat digital ditahan sementara menunggu pengesahan instruktur.
                                                                                                </small>
                                                                                            </div>
                                                                                        </div>
                                                                                    </div>
                                                                                )
                                                                            )}

                                                                            <div className="quiz-result-summary">

                                                                                <i className={`fas ${isPreTest || quizResult.passed ? "fa-lightbulb text-amber" : "fa-info-circle text-teal-accent"} me-2`}></i>

                                                                                <p className="summary-text">

                                                                                    {isPreTest

                                                                                        ? "Akses materi pembelajaran telah dibuka. Silakan lanjutkan ke Kurikulum Kursus untuk mulai belajar."

                                                                                        : isPostTest

                                                                                            ? "Evaluasi pembelajaran lengkap! Silakan buka Tab Sertifikat untuk memeriksa status penerbitan sertifikat resmi."

                                                                                            : quizResult.passed

                                                                                                ? "Nilai sempurna! Lanjutkan dengan kuis berikutnya atau review materi."

                                                                                                : `Anda mendapat skor ${formatQuizScoreWithMax(
                                                                                                    quizResult.score,
                                                                                                    quizResult.max_possible_points || getQuizMaxScore(selectedQuiz),
                                                                                                    quizResult.points_earned,
                                                                                                    selectedQuiz.scoring_mode
                                                                                                )}. Coba lagi untuk mencapai skor lulus minimal ${(() => {
                                                                                                    const qMax = getQuizMaxScore(selectedQuiz);
                                                                                                    const pScore = selectedQuiz.passing_score !== undefined ? selectedQuiz.passing_score : 70;
                                                                                                    return selectedQuiz?.scoring_mode === 'weighted' && qMax !== 100 ? `${formatScoreValue(pScore)}/${formatScoreValue(qMax)}` : `${formatScoreValue(pScore)}/100`;
                                                                                                })()}.`}

                                                                                </p>

                                                                            </div>



                                                                            <div className="quiz-result-actions flex-wrap align-items-center justify-content-end">

                                                                                <LessonNavigationButtons
                                                                                    curriculumNav={quizCurriculumNav}
                                                                                    isCurrentCompleted={Boolean(quizCurriculumNav?.isCurrentCompleted)}
                                                                                    compact={false}
                                                                                    renderMiddle={
                                                                                        <>
                                                                                            {isPreTest ? (

                                                                                                <button

                                                                                                    className="btn btn-sm btn-teal"

                                                                                                    onClick={() => {

                                                                                                        handleQuizClose();

                                                                                                        setActiveTab('lectures');

                                                                                                    }}

                                                                                                >

                                                                                                    <i className="fas fa-play me-1"></i>

                                                                                                    Mulai Pelajari Materi Kursus

                                                                                                </button>

                                                                                            ) : isPostTest ? (
                                                                                                quizCurriculumNav?.hasNext && quizCurriculumNav?.nextItem && !quizCurriculumNav.nextItem.isCertificate && !quizCurriculumNav.nextItem.isKirkpatrickEvaluation ? (
                                                                                                    <button
                                                                                                        className="btn btn-sm btn-teal"
                                                                                                        onClick={() => {
                                                                                                            handleQuizClose();
                                                                                                            if (quizCurriculumNav.onNext) {
                                                                                                                quizCurriculumNav.onNext();
                                                                                                            } else {
                                                                                                                handleNavigateCurriculumItem(quizCurriculumNav.nextItem);
                                                                                                            }
                                                                                                        }}
                                                                                                    >
                                                                                                        <i className="fas fa-play me-1"></i>
                                                                                                        Lanjutkan ke Materi Berikutnya
                                                                                                    </button>
                                                                                                ) : !hasCompletedEvaluation ? (
                                                                                                    <button
                                                                                                        className="btn btn-sm btn-primary"
                                                                                                        onClick={() => {
                                                                                                            handleQuizClose();
                                                                                                            setActiveTab('certificate');
                                                                                                            setAutoOpenEvaluationModal(true);
                                                                                                        }}
                                                                                                    >
                                                                                                        <i className="fas fa-clipboard-list me-1"></i>
                                                                                                        Isi Evaluasi Pelatihan (Kirkpatrick Level 1)
                                                                                                    </button>
                                                                                                ) : (
                                                                                                    <button
                                                                                                        className="btn btn-sm btn-teal"
                                                                                                        onClick={() => {
                                                                                                            handleQuizClose();
                                                                                                            setActiveTab('certificate');
                                                                                                        }}
                                                                                                    >
                                                                                                        <i className="fas fa-award me-1"></i>
                                                                                                        Lihat & Terbitkan Sertifikat
                                                                                                    </button>
                                                                                                )
                                                                                            ) : (

                                                                                                <>

                                                                                                    <button

                                                                                                        className="btn btn-sm btn-secondary"

                                                                                                        onClick={handleQuizClose}

                                                                                                    >

                                                                                                        <i className="fas fa-arrow-left me-1"></i>

                                                                                                        Tutup

                                                                                                    </button>

                                                                                                    {quizResult.attempts_left !== undefined && quizResult.attempts_left > 0 && !quizResult.passed && (

                                                                                                        <button

                                                                                                            className="btn btn-sm btn-primary"

                                                                                                            onClick={() => {

                                                                                                                handleQuizShow(selectedQuiz);

                                                                                                            }}

                                                                                                        >

                                                                                                            <i className="fas fa-redo me-1"></i>

                                                                                                            Coba Lagi

                                                                                                        </button>

                                                                                                    )}

                                                                                                </>

                                                                                            )}
                                                                                        </>
                                                                                    }
                                                                                />

                                                                            </div>

                                                                        </div>

                                                                    </div>

                                                                );

                                                            })()}

                                                        </div>

                                                    ) : (

                                                        <div className="quiz-player-standby">

                                                            <div className="quiz-standby-content">

                                                                <div className="quiz-standby-icon">

                                                                    <i className="fas fa-brain"></i>

                                                                </div>

                                                                <h5 className="quiz-standby-title">Evaluasi & Kuis Kursus</h5>

                                                                <p className="quiz-standby-subtitle">

                                                                    Pilih kuis dari daftar di sebelah kanan untuk menguji pemahaman materi kursus Anda.

                                                                    Setiap kuis memerlukan skor kelulusan minimal 70 untuk memenuhi syarat penerbitan sertifikat resmi.

                                                                </p>

                                                                <div className="quiz-standby-stats-strip">

                                                                    <span className="quiz-standby-chip">

                                                                        <i className="fas fa-check-circle text-teal-accent me-1"></i>

                                                                        {completionStats.passedQuizzes} dari {quizzes?.length || 0} Kuis Lulus

                                                                    </span>

                                                                    <span className="quiz-standby-chip">

                                                                        <i className="fas fa-redo text-amber me-1"></i>

                                                                        Maks. 3x Percobaan / Hari

                                                                    </span>

                                                                    <span className="quiz-standby-chip">

                                                                        <i className="fas fa-trophy text-amber me-1"></i>

                                                                        Passing Grade: 70

                                                                    </span>

                                                                </div>

                                                                <div className="d-flex align-items-center justify-content-center gap-2 mt-2 flex-wrap">

                                                                    {quizzes && quizzes.length > 0 && (

                                                                        <button

                                                                            type="button"

                                                                            className="btn btn-sm btn-teal"

                                                                            onClick={() => {

                                                                                const nextQuiz = quizzes.find(q => !q.is_passed) || quizzes[0];

                                                                                if (nextQuiz) handleQuizShow(nextQuiz);

                                                                            }}

                                                                        >

                                                                            <i className="fas fa-play me-1"></i>

                                                                            {quizzes.some(q => !q.is_passed) ? "Mulai Kuis Berikutnya" : "Buka Kuis"}

                                                                        </button>

                                                                    )}

                                                                    <button

                                                                        type="button"

                                                                        className="btn btn-sm btn-outline-secondary"

                                                                        onClick={handleReturnToLessons}

                                                                    >

                                                                        <i className="fas fa-arrow-left me-1"></i>Kembali ke Materi Pelajaran

                                                                    </button>

                                                                </div>

                                                            </div>

                                                        </div>

                                                    )}

                                                </div>
                                            </>
                                        );
                                    })()}

                                    {activeTab === 'gamification' && (
                                        <div className="game-player-column">
                                            <GamePlayer
                                                course={course}
                                                activeGame={selectedGame}
                                                onSelectGame={handleSelectGame}
                                                onCloseGame={handleCloseGame}
                                                onGameCompleted={handleGameCompleted}
                                                pretestRequired={pretestRequired}
                                                hasCompletedPretest={hasCompletedPretest}
                                                onStartPretest={handleStartPretest}
                                                curriculumNav={gameCurriculumNav}
                                            />
                                        </div>
                                    )}

                                    {activeTab !== 'certificate' && activeTab !== 'review' && activeTab !== 'quiz' && activeTab !== 'gamification' && (
                                        <>
                                            {/* ✨ Deskripsi Ringkas Materi Pelajaran (Collapsible / Default Expanded) */}
                                            {variantItem && variantItem.description && variantItem.description.trim() !== '' && (
                                                <div
                                                    ref={lessonDescriptionRef}
                                                    className={`lesson-brief-description-card ${isLessonDescriptionExpanded ? 'is-expanded' : 'is-collapsed'}`}
                                                >
                                                    <div
                                                        className="lesson-brief-header"
                                                        onClick={toggleBriefDescription}
                                                        onKeyDown={(e) => {
                                                            if (e.key === 'Enter' || e.key === ' ') {
                                                                e.preventDefault();
                                                                toggleBriefDescription();
                                                            }
                                                        }}
                                                        role="button"
                                                        tabIndex={0}
                                                        aria-expanded={isLessonDescriptionExpanded}
                                                    >
                                                        <div className="lesson-brief-title-area">
                                                            <div className="lesson-brief-icon-circle">
                                                                <i className="fas fa-book-open"></i>
                                                            </div>
                                                            <div className="lesson-brief-headings">
                                                                <div className="d-flex align-items-center gap-2 flex-wrap">
                                                                    <span className="lesson-brief-badge">
                                                                        <i className="fas fa-info-circle me-1"></i>Keterangan Pelajaran
                                                                    </span>
                                                                    {variantItem.title && (
                                                                        <span className="lesson-brief-item-title text-truncate" title={variantItem.title}>
                                                                            {variantItem.title}
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <span className="lesson-brief-subtext">
                                                                    {isLessonDescriptionExpanded
                                                                        ? "Klik untuk menciutkan keterangan materi ini"
                                                                        : "Klik untuk membaca keterangan ringkas materi pelajaran ini"}
                                                                </span>
                                                            </div>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            className="btn-toggle-lesson-brief"
                                                            onClick={(e) => {
                                                                e.stopPropagation();
                                                                toggleBriefDescription();
                                                            }}
                                                            aria-label={isLessonDescriptionExpanded ? "Sembunyikan keterangan" : "Tampilkan keterangan"}
                                                        >
                                                            <span className="toggle-text d-none d-sm-inline">
                                                                {isLessonDescriptionExpanded ? "Sembunyikan" : "Tampilkan"}
                                                            </span>
                                                            <i className={`fas fa-chevron-${isLessonDescriptionExpanded ? 'up' : 'down'} toggle-icon`}></i>
                                                        </button>
                                                    </div>
                                                    {isLessonDescriptionExpanded && (
                                                        <div className="lesson-brief-body">
                                                            <div className="lesson-brief-content">
                                                                {renderFormattedQuizDescription(variantItem.description)}
                                                            </div>
                                                        </div>
                                                    )}
                                                </div>
                                            )}

                                            <div

                                                ref={videoPlayerContainerRef}

                                                className="course-player-column"

                                            >

                                                {/* ✨ Player Utama: Menampilkan Materi Aktif Sesuai Alur Sekuensial Pembelajaran */}
                                                <div style={{ display: variantItem ? 'block' : 'none', width: '100%', height: '100%' }}>

                                                    {variantItem?.item_type === 'open_assignment' || variantItem?.file_type === 'open_assignment' ? (
                                                        <OpenAssignmentPlayer
                                                            key={variantItem?.variant_item_id || variantItem?.id}
                                                            variantItem={variantItem}
                                                            courseTitle={course?.course?.title}
                                                            onSubmitted={fetchCourseDetail}
                                                            curriculumNav={currentCurriculumNav}
                                                        />
                                                    ) : variantItem?.file_type === 'scorm' || variantItem?.file_type === 'h5p' || variantItem?.learning_module_info ? (

                                                        <ScormPlayer

                                                            key={variantItem?.variant_item_id || variantItem?.id}

                                                            variantItem={variantItem}

                                                            variantContext={currentVariantContext}

                                                            courseId={course?.course?.id}

                                                            course={course}

                                                            onClose={handleVideoPlayerClose}

                                                            handleMarkLessonAsCompleted={handleMarkLessonAsCompletedCallback}

                                                            onScoreUpdate={handleScormScoreUpdate}

                                                            fetchCourseDetail={fetchCourseDetail}

                                                            curriculumNav={currentCurriculumNav}

                                                        />

                                                    ) : (

                                                        <VideoPlayer

                                                            key={variantItem?.variant_item_id || variantItem?.id}

                                                            ref={videoPlayerRef}

                                                            variantItem={variantItem}

                                                            courseId={course?.course?.id}

                                                            course={course}

                                                            onClose={handleVideoPlayerClose}

                                                            handleMarkLessonAsCompleted={handleMarkLessonAsCompletedCallback}

                                                            autoplay={autoplayVideo}

                                                            onPlayingChange={setIsVideoPlaying}

                                                            onProgress={handleVideoProgress}

                                                            seekPosition={seekPosition}

                                                            curriculumNav={currentCurriculumNav}

                                                        />

                                                    )}

                                                </div>

                                                {!variantItem && (

                                                    <div className="course-player-standby">

                                                        <div className="standby-content">

                                                            <div className="standby-icon-circle">

                                                                <i className="fas fa-play"></i>

                                                            </div>

                                                            <h5 className="standby-title">Pilih Materi Pembelajaran</h5>

                                                            <p className="standby-subtitle">

                                                                Silakan pilih salah satu materi pada Kurikulum Kursus di sebelah kanan untuk memulai pemutaran.

                                                            </p>

                                                        </div>

                                                    </div>

                                                )}

                                            </div>
                                        </>
                                    )}

                                    {/* 2. Modern Tabs: Sejajar dan Tepat Berada di Bawah certificate-display-column & course-player-column */}
                                    <div className="modern-tabs">

                                        {/* Tab Navigation */}

                                        <ul className="nav nav-tabs nav-tabs-modern" id="courseTab" role="tablist">

                                            <li className="nav-item" role="presentation">

                                                <button className="nav-link active" id="notes-tab" data-bs-toggle="tab" data-bs-target="#notes" type="button" role="tab">

                                                    <i className="fas fa-sticky-note me-1"></i>

                                                    <span>Catatan</span>

                                                    {course?.note?.length > 0 && (

                                                        <span className="tab-pill-counter">{course.note.length}</span>

                                                    )}

                                                </button>

                                            </li>

                                            <li className="nav-item" role="presentation">

                                                <button className="nav-link" id="discussions-tab" data-bs-toggle="tab" data-bs-target="#discussions" type="button" role="tab">

                                                    <i className="fas fa-comments me-1"></i>

                                                    <span>Diskusi</span>

                                                    {questions?.length > 0 && (

                                                        <span className="tab-pill-counter">{questions.length}</span>

                                                    )}

                                                </button>

                                            </li>

                                            <li className="nav-item" role="presentation">
                                                <button className="nav-link" id="gamification-tab" data-bs-toggle="tab" data-bs-target="#gamification" type="button" role="tab">
                                                    <i className="fas fa-gamepad me-1"></i>
                                                    <span>Gamifikasi</span>
                                                    {(course?.course?.games?.length > 0 || course?.games?.length > 0) && (
                                                        <span className="tab-pill-counter">{course?.course?.games?.length || course?.games?.length}</span>
                                                    )}
                                                </button>
                                            </li>

                                            <li className="nav-item" role="presentation">

                                                <button className="nav-link" id="certificate-tab" data-bs-toggle="tab" data-bs-target="#certificate" type="button" role="tab">

                                                    <i className="fas fa-certificate me-1"></i>

                                                    <span>Sertifikat</span>

                                                    {existingCertificate ? (

                                                        <span className="tab-pill-counter counter-success"><i className="fas fa-check"></i></span>

                                                    ) : completionPercentage === 100 ? (

                                                        <span className="tab-pill-counter counter-ready"><i className="fas fa-award"></i></span>

                                                    ) : null}

                                                </button>

                                            </li>

                                            <li className="nav-item" role="presentation">

                                                <button className="nav-link" id="leaderboard-tab" data-bs-toggle="tab" data-bs-target="#leaderboard" type="button" role="tab">

                                                    <i className="fas fa-trophy me-1 text-amber"></i>

                                                    <span>Peringkat</span>

                                                    <span className="tab-pill-counter counter-leaderboard" title="Papan Peringkat Peserta">

                                                        <i className="fas fa-star" style={{ fontSize: "0.65rem" }}></i>

                                                    </span>

                                                </button>

                                            </li>



                                        </ul>



                                        {/* Tab Content */}

                                        <div className="tab-content tab-content-modern" id="courseTabContent">

                                            {/* Notes Tab (Modularized in NotesTab.jsx) */}



                                            <NotesTab



                                                course={course}



                                                handleNoteShow={handleNoteShow}



                                                noteFilters={noteFilters}



                                                setNoteFilters={setNoteFilters}



                                                filteredNotes={filteredNotes}



                                                openNotes={openNotes}



                                                setOpenNotes={setOpenNotes}



                                                getColorVariations={getColorVariations}



                                                handleDeleteNote={handleDeleteNote}



                                            />

                                            {/* Discussions Tab (Modularized in DiscussionTab.jsx) */}

                                            <DiscussionTab

                                                course={course}

                                                openedQuestionId={openedQuestionId}

                                                selectedConversation={selectedConversation}

                                                handleConversationClose={handleConversationClose}

                                                handleConversationShow={handleConversationShow}

                                                handleQuestionShow={handleQuestionShow}

                                                qaStats={qaStats}

                                                discussionFilters={discussionFilters}

                                                setDiscussionFilters={setDiscussionFilters}

                                                filteredQuestions={filteredQuestions}

                                                handleToggleSolution={handleToggleSolution}

                                                handleTogglePin={handleTogglePin}

                                                handleLikeQuestion={handleLikeQuestion}

                                                handleLikeMessage={handleLikeMessage}

                                                userLikedQuestions={userLikedQuestions}

                                                userLikedMessages={userLikedMessages}

                                                isQAItemReported={isQAItemReported}

                                                getQAReportStatus={getQAReportStatus}

                                                handleOpenQAReportModal={handleOpenQAReportModal}

                                                createMessage={createMessage}

                                                setCreateMessage={setCreateMessage}

                                                handleMessageChange={handleMessageChange}

                                                sendNewMessage={sendNewMessage}

                                                isSubmittingReply={isSubmittingReply}

                                                activeVariantItem={variantItem}

                                                replyTextareaRef={replyTextareaRef}

                                                replyPreviewMode={replyPreviewMode}

                                                setReplyPreviewMode={setReplyPreviewMode}

                                                getCurrentVideoTime={getCurrentVideoTime}

                                                handleJumpToVideoTimestamp={handleJumpToVideoTimestamp}

                                                isCourseInstructorOrStaff={isCourseInstructorOrStaff}

                                            />
                                            {activeTab === 'discussions' && !openedQuestionId && qaHasMore && (
                                                <div className="text-center my-3">
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-primary btn-sm px-4"
                                                        disabled={isLoadingMoreQA}
                                                        onClick={() => fetchForumQuestionsOnly(qaPage + 1, true)}
                                                    >
                                                        {isLoadingMoreQA ? 'Memuat...' : 'Muat Lebih Banyak Diskusi'}
                                                    </button>
                                                </div>
                                            )}






                                            {/* Gamification Tab */}
                                            <GamificationTab
                                                course={course}
                                                pretestRequired={pretestRequired}
                                                hasCompletedPretest={hasCompletedPretest}
                                                onStartPretest={handleStartPretest}
                                                onGameCompleted={handleGameCompleted}
                                                selectedGame={selectedGame}
                                                onSelectGame={handleSelectGame}
                                                onGamesLoaded={setSyncedCourseGames}
                                                refreshKey={gamificationRefreshKey}
                                            />

                                            {/* Certificate Tab */}

                                            <div className="tab-pane fade" id="certificate" role="tabpanel">

                                                <div className="cert-active-notice-card">

                                                    <div className="d-flex align-items-center justify-content-between flex-wrap gap-2">

                                                        <div className="d-flex align-items-center gap-3">

                                                            <div className="notice-icon-box">

                                                                <i className="fas fa-award"></i>

                                                            </div>

                                                            <div>

                                                                <h6 className="mb-0">Panel Sertifikat Aktif di Atas</h6>

                                                                <small className="text-muted">Pratinjau sertifikat resmi dan informasi kelulusan ditampilkan pada panel 2-kolom di atas.</small>

                                                            </div>

                                                        </div>

                                                        <button

                                                            type="button"

                                                            className="btn btn-sm btn-outline-teal"

                                                            onClick={() => {

                                                                document.querySelector('.course-certificate-review-row')?.scrollIntoView({ behavior: 'smooth', block: 'start' });

                                                            }}

                                                        >

                                                            <i className="fas fa-arrow-up me-1"></i>Ke Pratinjau Sertifikat

                                                        </button>

                                                    </div>

                                                </div>

                                            </div>

                                            {/* Leaderboard Tab */}
                                            <div className="tab-pane fade" id="leaderboard" role="tabpanel">
                                                <LeaderboardTab
                                                    courseId={course?.course?.course_id || course?.course_id || null}
                                                    enrollmentId={param.enrollment_id}
                                                    activeTab={activeTab}
                                                />
                                            </div>





                                        </div>

                                    </div>

                                </div>

                                {/* Right Sidebar Column: Certificate Sidebar / Quiz Sidebar / Curriculum */}

                                <div className="course-sidebar-right-column">

                                    {(activeTab === 'certificate' || activeTab === 'review') && (
                                        <div className="certificate-sidebar-column">

                                            <div className="certificate-side-card">

                                                {/* Header Pills for Switching between Sertifikat & Ulasan */}

                                                <div className="cert-side-nav-pills">

                                                    <button

                                                        type="button"

                                                        className={`cert-pill-btn ${activeTab === 'certificate' ? 'active' : ''}`}

                                                        onClick={() => handleSwitchCertSideTab('certificate')}

                                                    >

                                                        <i className="fas fa-certificate me-1"></i>

                                                        <span>Sertifikat</span>

                                                        {existingCertificate ? (

                                                            <span className="cert-pill-badge badge-success"><i className="fas fa-check"></i></span>

                                                        ) : completionPercentage === 100 ? (

                                                            <span className="cert-pill-badge badge-ready"><i className="fas fa-award"></i></span>

                                                        ) : null}

                                                    </button>

                                                    <button

                                                        type="button"

                                                        className={`cert-pill-btn ${activeTab === 'review' ? 'active' : ''}`}

                                                        onClick={() => handleSwitchCertSideTab('review')}

                                                    >

                                                        <i className="fas fa-star me-1"></i>

                                                        <span>Ulasan Kursus</span>

                                                        {(studentReview?.id || studentReview?.rating) && (

                                                            <span className="cert-pill-badge badge-info"><i className="fas fa-check"></i></span>

                                                        )}

                                                    </button>

                                                </div>



                                                {/* Content Area */}

                                                <div className="cert-side-body">

                                                    {activeTab === 'certificate' ? (

                                                        <div className="cert-side-pane">

                                                            <CertificateTab

                                                                course={course}

                                                                enrollmentId={param.enrollment_id}

                                                                completionPercentage={completionPercentage}

                                                                onCertificateGenerated={(cert) => {
                                                                    setExistingCertificate(cert);
                                                                    setCertImageVersion(Date.now());
                                                                }}

                                                                isInline={true}

                                                                onStartPosttest={handleStartPosttest}
                                                                canTakePostTest={canTakePostTest}
                                                                postTestLockReason={postTestLockReason}
                                                                allGamesCompleted={allGamesCompleted}
                                                                hasGames={hasCourseGames}
                                                                regenerateTrigger={certRegenerateTrigger}
                                                                onTemplateConfigLoaded={setCertTemplateConfig}
                                                                autoOpenEvaluation={autoOpenEvaluationModal}
                                                                onEvaluationModalOpened={() => setAutoOpenEvaluationModal(false)}
                                                                onEvaluationSubmitted={() => {
                                                                    setEvaluationSubmittedLocal(true);
                                                                    fetchCourseDetail(true);
                                                                }}
                                                            />

                                                        </div>

                                                    ) : (

                                                        <div className="cert-side-pane">

                                                            {renderReviewContent()}

                                                        </div>

                                                    )}

                                                </div>

                                            </div>

                                        </div>
                                    )}

                                    {activeTab !== 'certificate' && activeTab !== 'review' && (
                                        <div className="course-curriculum-column">

                                            <div className="curriculum-side-card">

                                                <LecturesTab

                                                    course={course}

                                                    enrollmentId={param.enrollment_id}

                                                    fetchCourseDetail={fetchCourseDetail}

                                                    completionPercentage={completionPercentage}

                                                    variantItem={variantItem}

                                                    setVariantItem={handlePlayLessonWithAutoplay}
                                                    onShowPlayer={ensurePlayerVisible}  // ✨ PHASE 4.103: Use autoplay handler

                                                    isVideoPlaying={isVideoPlaying}  // ✨ PHASE 4.105: Pass video playing state

                                                    toggleVideoPlayPause={toggleVideoPlayPause}  // ✨ PHASE 4.105: Pass toggle function

                                                    onProgressUpdate={handleProgressUpdateCallback}  // ✨ PHASE 4.132: Use memoized callback

                                                    onLessonCompletion={handleLessonCompletionRegistration}  // ✨ PHASE 4.143+: Use memoized callback

                                                    hasCompletedPretest={hasCompletedPretest}

                                                    pretestRequired={pretestRequired}

                                                    onStartPretest={handleStartPretest}

                                                    prePostQuiz={prePostQuiz}

                                                    canTakePostTest={canTakePostTest}

                                                    postTestLockReason={postTestLockReason}

                                                    hasCompletedPosttest={hasCompletedPosttest}

                                                    quizzes={quizzes}

                                                    selectedQuiz={selectedQuiz}

                                                    onSelectQuiz={handleQuizShow}

                                                    selectedGame={selectedGame}

                                                    activeTab={activeTab}

                                                />

                                            </div>

                                        </div>
                                    )}

                                </div>

                            </div>

                        </div>

                    </div>

                </div>

            </section>





            {/* Add Note Modal (Modularized in NoteModal.jsx) */}





            <NoteModal





                show={noteShow}





                onHide={handleNoteClose}





                selectedNote={selectedNote}





                selectedNoteColor={selectedNoteColor}





                createNote={createNote}





                handleNoteChange={handleNoteChange}





                handleColorChange={handleColorChange}





                currentNoteVariantContext={currentNoteVariantContext}





                setCurrentNoteVariantContext={setCurrentNoteVariantContext}





                course={course}





                getColorVariations={getColorVariations}





                handleSubmitCreateNote={handleSubmitCreateNote}





                handleSubmitEditNote={handleSubmitEditNote}





            />



            {/* ✨ PHASE 11.164 REFACTOR: Multiple floating note cards with extracted component - fixes React hooks violation */}

            <FloatingNoteCardsContainer

                openNotes={openNotes}

                setOpenNotes={setOpenNotes}

                param={param}

                fetchCourseDetail={fetchCourseDetail}

            />



            {/* Create Question Modal (Modularized in CreateQuestionModal.jsx) */}

            <CreateQuestionModal

                show={addQuestionShow}

                onHide={handleQuestionClose}

                onSubmit={handleSaveQuestion}

                createMessage={createMessage}

                setCreateMessage={setCreateMessage}

                handleMessageChange={handleMessageChange}

                currentVariantContext={currentVariantContext}

                setCurrentVariantContext={setCurrentVariantContext}

                course={course}

                attachedTimestamp={attachedTimestamp}

                setAttachedTimestamp={setAttachedTimestamp}

                getCurrentVideoTime={getCurrentVideoTime}

                questionTextareaRef={questionTextareaRef}

                questionPreviewMode={questionPreviewMode}

                setQuestionPreviewMode={setQuestionPreviewMode}

                handleJumpToVideoTimestamp={handleJumpToVideoTimestamp}

                questionAttachment={questionAttachment}

                setQuestionAttachment={setQuestionAttachment}

                isCompressingAttachment={isCompressingQuestionAttachment}

                setIsCompressingAttachment={setIsCompressingQuestionAttachment}

            />



            {/* ✨ PHASE 7.10: Conversation Modal - HIDDEN (now using inline forum view in Diskusi tab) */}

            {/* Modal removed and replaced with inline forum container */}



            {/* Q&A Report Modal (Modularized in QAReportModal.jsx) */}

            <QAReportModal

                show={showQAReportModal}

                onClose={handleCloseQAReportModal}

                reportingQA={reportingQA}

                reportingQAType={reportingQAType}

                currentReportData={currentReportData}

                editingReportId={editingReportId}

                closedReports={closedReports}

                qaReportReason={qaReportReason}

                setQaReportReason={setQaReportReason}

                qaReportDescription={qaReportDescription}

                setQaReportDescription={setQaReportDescription}

                handleSubmitQAReport={handleSubmitQAReport}

                handleEditQAReport={handleEditQAReport}

            />



            {/* ✨ Centered Auto-Next Countdown Modal (Fullscreen Compatible via Portal) */}
            {renderAutoNextCard()}

            {/* Video Resume Dialog */}

            <Footer />

        </>

    );

}



export default CourseDetail;



