import React, { useState, useEffect, useMemo } from "react";
import { createPortal } from "react-dom";
import Swal from "sweetalert2";
import useAxios from "../../../utils/useAxios";
import InternalDpdMonitoringPanel, {
    INTERNAL_GROUP_OPTIONS,
    getParticipantProgressStatus,
    computeInternalMonitoringStats,
    buildWhatsAppSingleUrl,
    buildWhatsAppGroupText,
} from "../../../components/CourseDetail/InternalDpdMonitoringPanel";
import Toast from "../../plugin/Toast";
import { getMediaUrl, DEFAULT_IMAGE_URL } from "../../../utils/constants";
import logoSetjenDPD from "../../../assets/logo/logo-setjen-dpd.png";
import KirkpatrickAnalyticsView from "../../../components/CourseDetail/KirkpatrickAnalyticsView";
import KirkpatrickLevel2AnalyticsView from "../../../components/CourseDetail/KirkpatrickLevel2AnalyticsView";
import OpenAssignmentResponsesPanel from "./OpenAssignmentResponsesPanel";
import { useAvatarPreview } from "../../../components/Common/AvatarPreviewContext";
import UserAvatar from "../../../components/Common/UserAvatar";
import "./InstructorCourseLeaderboard.css";

function InstructorCourseLeaderboard({ courseId, courseTitle }) {
    const { getAvatarPreviewProps } = useAvatarPreview();
    const [leaderboardData, setLeaderboardData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [activeFilter, setActiveFilter] = useState("overall"); // overall | gain | speed | games | integrity | evaluation
    const [evalSubTab, setEvalSubTab] = useState("level1"); // level1 | level2 | reviews
    const [participantTypeFilter, setParticipantTypeFilter] = useState("ALL"); // ALL | INTERNAL | ASN | UMUM
    const [progressStatusFilter, setProgressStatusFilter] = useState("ALL"); // ALL | completed | in_progress | not_started
    const [internalGroupBy, setInternalGroupBy] = useState("unit_organisasi"); // pangkat_golongan | unit_langsung | unit_organisasi | jabatan | jenjang_jabatan
    const [selectedGroupValue, setSelectedGroupValue] = useState(null);
    const [searchQuery, setSearchQuery] = useState("");
    const [currentPage, setCurrentPage] = useState(1);
    const [pageSize, setPageSize] = useState(25); // 25 | 50 | 100 | "ALL"
    const [verifyingUserId, setVerifyingUserId] = useState(null);
    const [downloadingExcel, setDownloadingExcel] = useState(false);
    const [sendingNudge, setSendingNudge] = useState(false);
    const [showPrintModal, setShowPrintModal] = useState(false);

    const handleVerifyIntegrity = async (userId, action, studentName = 'Peserta') => {
        let actionTitle = 'Konfirmasi Tindakan Integritas';
        let actionHtml = '';
        let confirmBtnText = 'Ya, Lanjutkan';
        let confirmBtnColor = '#0f766e';
        let iconType = 'question';
        let iconColor = '#0f766e';

        if (action === 'approve') {
            actionTitle = `Sahkan Kelulusan ${studentName}?`;
            actionHtml = `
                <div class="text-start mt-2">
                    <p class="text-muted mb-2">Tindakan ini akan mengesahkan integritas hasil belajar & ujian peserta <strong>${studentName}</strong> serta mengizinkan penerbitan <strong>sertifikat digital</strong>.</p>
                    <div class="alert alert-info py-2 px-3 small mb-0" style="background-color: #f0fdfa; border-color: #ccfbf1; color: #0f766e;">
                        <i class="fas fa-info-circle me-1"></i> Peserta akan otomatis menerima notifikasi resmi bahwa kelulusannya telah disahkan oleh Instruktur.
                    </div>
                </div>
            `;
            confirmBtnText = '<i class="fas fa-check-circle me-1"></i> Ya, Sahkan';
            confirmBtnColor = '#0f766e';
            iconType = 'question';
            iconColor = '#0f766e';
        } else if (action === 'reject') {
            actionTitle = `Tolak Hasil Ujian ${studentName}?`;
            actionHtml = `
                <div class="text-start mt-2">
                    <p class="text-muted mb-2">Tindakan ini akan <strong>membatalkan kelulusan</strong> dan menahan sertifikat peserta karena indikasi ketidaksesuaian integritas ujian.</p>
                </div>
            `;
            confirmBtnText = '<i class="fas fa-ban me-1"></i> Ya, Tolak';
            confirmBtnColor = '#dc2626';
            iconType = 'warning';
            iconColor = '#ef4444';
        } else {
            actionTitle = `Reset Post-Test ${studentName}?`;
            actionHtml = `
                <div class="text-start mt-2">
                    <p class="text-muted mb-2">Tindakan ini akan <strong>menghapus riwayat Post-Test</strong> peserta terkait dan memberikan kesempatan untuk melakukan ujian ulang.</p>
                    <div class="alert alert-warning py-2 px-3 small mb-0">
                        <i class="fas fa-exclamation-triangle me-1"></i> Skor Post-Test sebelumnya akan direset dan peserta dapat mengerjakan kembali Post-Test.
                    </div>
                </div>
            `;
            confirmBtnText = '<i class="fas fa-redo me-1"></i> Ya, Reset Ujian';
            confirmBtnColor = '#d97706';
            iconType = 'warning';
            iconColor = '#f59e0b';
        }

        const result = await Swal.fire({
            title: actionTitle,
            html: actionHtml,
            icon: iconType,
            iconColor: iconColor,
            showCancelButton: true,
            confirmButtonText: confirmBtnText,
            cancelButtonText: '<i class="fas fa-times me-1"></i> Batal',
            confirmButtonColor: confirmBtnColor,
            cancelButtonColor: '#64748b',
            reverseButtons: true,
            focusCancel: true
        });

        if (!result.isConfirmed) {
            return;
        }

        try {
            setVerifyingUserId(userId);
            const res = await useAxios.post('teacher/verify-student-integrity/', {
                course_id: courseId,
                user_id: userId,
                action: action
            });
            if (res.data.success) {
                // Dispatch event to refresh notification bell across tabs/navbar
                window.dispatchEvent(new CustomEvent('notificationUpdated'));
                Toast().fire({
                    icon: "success",
                    title: "Status Integritas & Notifikasi Terkirim",
                    text: `${res.data.message} Notifikasi otomatis telah dikirimkan ke peserta.`
                });
                fetchLeaderboard(true);
            }
        } catch (err) {
            console.error("Error verifying integrity:", err);
            Toast().fire({
                icon: "error",
                title: "Gagal memperbarui integritas",
                text: err.response?.data?.error || "Terjadi kesalahan saat memproses permintaan."
            });
        } finally {
            setVerifyingUserId(null);
        }
    };

    const fetchLeaderboard = async (isManual = false) => {
        if (!courseId) return;

        if (isManual) setRefreshing(true);
        else setLoading(true);

        try {
            const res = await useAxios.get(`student/course-leaderboard/${courseId}/?mode=evaluation`);
            setLeaderboardData(res.data);
            if (isManual) {
                Toast().fire({
                    icon: "success",
                    title: "Data analitik & peringkat berhasil diperbarui"
                });
            }
        } catch (err) {
            console.error("Error loading instructor course leaderboard:", err);
            Toast().fire({
                icon: "error",
                title: "Gagal memuat data peringkat",
                text: "Terjadi kesalahan saat menghubungi server."
            });
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    };

    useEffect(() => {
        if (courseId) {
            fetchLeaderboard();
        }
    }, [courseId]);

    // Lock body & html scroll when print modal is open to ensure full overlay coverage
    useEffect(() => {
        if (showPrintModal) {
            document.body.style.overflow = "hidden";
            document.documentElement.style.overflow = "hidden";
        } else {
            document.body.style.overflow = "";
            document.documentElement.style.overflow = "";
        }
        return () => {
            document.body.style.overflow = "";
            document.documentElement.style.overflow = "";
        };
    }, [showPrintModal]);

    // KPI Metrics calculation
    const classAnalytics = useMemo(() => {
        if (!leaderboardData?.leaderboard) {
            return {
                totalStudents: 0,
                completedStudents: 0,
                completionRate: 0,
                avgPreScore: 0,
                avgPostScore: 0,
                avgGain: 0,
                avgQuizScore: 0,
                integrityHealth: 100,
                flaggedCount: 0
            };
        }

        const list = leaderboardData.leaderboard.filter(
            (s) => s.completion_stats?.is_enrolled !== false
        );
        const totalStudents = list.length;
        if (totalStudents === 0) {
            return {
                totalStudents: 0,
                completedStudents: 0,
                completionRate: 0,
                avgPreScore: 0,
                avgPostScore: 0,
                avgGain: 0,
                avgQuizScore: 0,
                integrityHealth: 100,
                flaggedCount: 0
            };
        }

        const completedStudents = list.filter(s => s.completion_stats.is_completed).length;
        const completionRate = Math.round((completedStudents / totalStudents) * 100);

        // Pre-test & Post-test averages
        const studentsWithPre = list.filter(s => s.learning_stats.has_pre && s.learning_stats.pre_score !== null);
        const avgPreScore = studentsWithPre.length > 0
            ? Math.round(studentsWithPre.reduce((acc, s) => acc + s.learning_stats.pre_score, 0) / studentsWithPre.length)
            : 0;

        const studentsWithPost = list.filter(s => s.learning_stats.has_post && s.learning_stats.post_score !== null);
        const avgPostScore = studentsWithPost.length > 0
            ? Math.round(studentsWithPost.reduce((acc, s) => acc + s.learning_stats.post_score, 0) / studentsWithPost.length)
            : 0;

        const avgGain = studentsWithPost.length > 0 ? (avgPostScore - avgPreScore) : 0;

        // Quiz score average
        const avgQuizScore = Math.round(list.reduce((acc, s) => acc + (s.quiz_stats.avg_score || 0), 0) / totalStudents);

        // Integrity stats
        const flaggedCount = list.filter(s => s.completion_stats.duration_seconds && s.completion_stats.duration_seconds < 180).length;
        const integrityHealth = totalStudents > 0 ? Math.max(0, Math.round(((totalStudents - flaggedCount) / totalStudents) * 100)) : 100;

        return {
            totalStudents,
            completedStudents,
            completionRate,
            avgPreScore,
            avgPostScore,
            avgGain,
            avgQuizScore,
            integrityHealth,
            flaggedCount
        };
    }, [leaderboardData]);

    const evaluationData = leaderboardData?.evaluation;

    const participantTypeCounts = useMemo(() => {
        const list = leaderboardData?.leaderboard || [];
        const enrolledOnly = list.filter((s) => s.completion_stats?.is_enrolled !== false);
        const counts = {
            ALL: enrolledOnly.length,
            INTERNAL: 0,
            ASN: 0,
            UMUM: 0,
        };
        list.forEach((s) => {
            const t = (s.employee_info?.user_type || "UMUM").toUpperCase();
            if (t === "INTERNAL") {
                counts.INTERNAL += 1; // seluruh pegawai aktif Internal DPD RI
            } else if (s.completion_stats?.is_enrolled !== false && counts[t] !== undefined) {
                counts[t] += 1;
            }
        });
        return counts;
    }, [leaderboardData]);

    const progressStatusCounts = useMemo(() => {
        const list = leaderboardData?.leaderboard || [];
        const base = participantTypeFilter === "INTERNAL"
            ? list.filter((s) => (s.employee_info?.user_type || "UMUM").toUpperCase() === "INTERNAL")
            : participantTypeFilter === "ALL"
            ? list
            : list.filter(
                (s) =>
                    s.completion_stats?.is_enrolled !== false &&
                    (s.employee_info?.user_type || "UMUM").toUpperCase() === participantTypeFilter
            );

        const counts = { ALL: 0, completed: 0, in_progress: 0, not_started: 0, not_enrolled: 0 };
        base.forEach((s) => {
            const st = getParticipantProgressStatus(s);
            counts[st] += 1;
            if (participantTypeFilter === "INTERNAL" || st !== "not_enrolled") {
                counts.ALL += 1;
            }
        });
        return counts;
    }, [leaderboardData, participantTypeFilter]);

    const internalMonitoringStats = useMemo(
        () => computeInternalMonitoringStats(leaderboardData?.leaderboard || [], internalGroupBy),
        [leaderboardData, internalGroupBy]
    );

    // Filter & Sort student list
    const processedList = useMemo(() => {
        if (!leaderboardData?.leaderboard) return [];

        let list = [...leaderboardData.leaderboard];

        if (activeFilter === "gain") {
            // Paling berkembang (lonjakan Pre -> Post terbesar)
            list.sort((a, b) => {
                const aG = a.learning_stats.improvement ?? -999;
                const bG = b.learning_stats.improvement ?? -999;
                return bG - aG;
            });
        } else if (activeFilter === "speed") {
            // Tercepat tuntas
            list.sort((a, b) => {
                const aComp = a.completion_stats.is_completed ? 0 : 1;
                const bComp = b.completion_stats.is_completed ? 0 : 1;
                if (aComp !== bComp) return aComp - bComp;
                const aDur = a.completion_stats.duration_seconds ?? 99999999;
                const bDur = b.completion_stats.duration_seconds ?? 99999999;
                return aDur - bDur;
            });
        } else if (activeFilter === "games") {
            // Skor gamifikasi
            list.sort((a, b) => (b.gamification_stats.points || 0) - (a.gamification_stats.points || 0));
        } else if (activeFilter === "integrity") {
            // Urutkan yang perlu verifikasi/anomali ke atas
            list.sort((a, b) => {
                const aFlag = (a.completion_stats.duration_seconds && a.completion_stats.duration_seconds < 180) ? 1 : 0;
                const bFlag = (b.completion_stats.duration_seconds && b.completion_stats.duration_seconds < 180) ? 1 : 0;
                return bFlag - aFlag;
            });
        }

        if (participantTypeFilter !== "ALL") {
            list = list.filter(
                (s) => (s.employee_info?.user_type || "UMUM").toUpperCase() === participantTypeFilter
            );
        } else if (progressStatusFilter !== "not_enrolled") {
            list = list.filter((s) => s.completion_stats?.is_enrolled !== false);
        }

        if (progressStatusFilter !== "ALL") {
            list = list.filter((s) => getParticipantProgressStatus(s) === progressStatusFilter);
        }

        if (participantTypeFilter === "INTERNAL" && selectedGroupValue !== null) {
            list = list.filter((s) => {
                const rawVal = s.employee_info?.[internalGroupBy];
                const normalized = rawVal && String(rawVal).trim() !== "" && String(rawVal).trim() !== "-"
                    ? String(rawVal).trim()
                    : "Belum Diisi";
                return normalized === selectedGroupValue;
            });
        }

        const q = searchQuery.trim().toLowerCase();
        if (q) {
            list = list.filter((s) => {
                const emp = s.employee_info || {};
                const haystack = [
                    s.full_name,
                    s.username,
                    emp.nip,
                    emp.unit_langsung,
                    emp.unit_organisasi,
                    emp.jabatan,
                    emp.jenjang_jabatan,
                    emp.pangkat_golongan,
                ]
                    .filter(Boolean)
                    .join(" ")
                    .toLowerCase();
                return haystack.includes(q);
            });
        }

        return list;
    }, [
        leaderboardData,
        activeFilter,
        participantTypeFilter,
        progressStatusFilter,
        internalGroupBy,
        selectedGroupValue,
        searchQuery,
    ]);

    useEffect(() => {
        setCurrentPage(1);
    }, [
        activeFilter,
        participantTypeFilter,
        progressStatusFilter,
        internalGroupBy,
        selectedGroupValue,
        searchQuery,
        pageSize,
    ]);

    const totalPages = useMemo(() => {
        if (pageSize === "ALL") return 1;
        return Math.max(1, Math.ceil(processedList.length / Number(pageSize)));
    }, [processedList.length, pageSize]);

    const safeCurrentPage = Math.min(currentPage, totalPages);

    const paginatedList = useMemo(() => {
        if (pageSize === "ALL") return processedList;
        const size = Number(pageSize);
        const start = (safeCurrentPage - 1) * size;
        return processedList.slice(start, start + size);
    }, [processedList, safeCurrentPage, pageSize]);

    const handleCopyWhatsAppList = async () => {
        const recipients = processedList.filter(
            (s) => getParticipantProgressStatus(s) !== "completed"
        );
        if (recipients.length === 0) {
            Toast().fire({ icon: "info", title: "Semua peserta pada filter saat ini sudah selesai" });
            return;
        }
        const text = buildWhatsAppGroupText(
            recipients,
            courseTitle || leaderboardData?.course?.title || "Pelatihan",
            selectedGroupValue || ""
        );
        try {
            await navigator.clipboard.writeText(text);
            Toast().fire({
                icon: "success",
                title: "Pesan WhatsApp Disalin",
                text: `${recipients.length} nama pegawai siap ditempelkan ke WhatsApp Group/koordinator.`,
            });
        } catch {
            Toast().fire({ icon: "error", title: "Gagal menyalin ke clipboard" });
        }
    };

    const handleSendNudge = async () => {
        const recipients = processedList.filter(
            (s) => getParticipantProgressStatus(s) !== "completed"
        );
        if (recipients.length === 0) {
            Toast().fire({
                icon: "info",
                title: "Semua peserta pada filter saat ini sudah menyelesaikan kursus",
            });
            return;
        }

        const result = await Swal.fire({
            title: "Kirim Pengingat Belajar?",
            html: `
                <div class="text-start small">
                    <p class="text-muted mb-2">
                        Notifikasi pengingat akan dikirim ke <strong>${recipients.length}</strong> peserta/pegawai yang belum memperoleh sertifikat pada filter saat ini.
                        <br/><span class="text-info"><i class="fas fa-shield-alt me-1"></i>Peserta yang baru diingatkan dalam 24 jam terakhir akan dilewati otomatis.</span>
                    </p>
                    <label class="form-label fw-semibold mb-1">Catatan Tambahan (Opsional):</label>
                    <textarea id="nudge-custom-msg" class="form-control form-control-sm" rows="2" placeholder="Contoh: Mohon segera diselesaikan sebelum akhir bulan..."></textarea>
                </div>
            `,
            icon: "question",
            showCancelButton: true,
            confirmButtonText: `<i class="fas fa-bell me-1"></i> Kirim (${recipients.length})`,
            cancelButtonText: "Batal",
            confirmButtonColor: "#0f766e",
            reverseButtons: true,
            preConfirm: () => {
                const el = document.getElementById("nudge-custom-msg");
                return el ? el.value : "";
            },
        });

        if (!result.isConfirmed) return;

        try {
            setSendingNudge(true);
            const res = await useAxios.post(`teacher/course/${courseId}/send-nudge/`, {
                user_ids: recipients.map((r) => r.user_id),
                custom_message: result.value || "",
            });
            Toast().fire({
                icon: "success",
                title: "Pengingat Terkirim",
                text: res.data?.message || "Notifikasi pengingat berhasil dikirim.",
            });
        } catch (err) {
            console.error("Error sending nudge:", err);
            Toast().fire({
                icon: "error",
                title: "Gagal mengirim pengingat",
                text: err.response?.data?.error || "Terjadi kesalahan saat mengirim pengingat.",
            });
        } finally {
            setSendingNudge(false);
        }
    };

    // Export to Excel (.xlsx) function via backend endpoint
    const exportExcel = async () => {
        if (!courseId) return;
        if (!leaderboardData?.leaderboard || leaderboardData.leaderboard.length === 0) {
            Toast().fire({ icon: "warning", title: "Tidak ada data peserta untuk diekspor" });
            return;
        }

        try {
            setDownloadingExcel(true);
            Toast().fire({
                icon: "info",
                title: "Menyiapkan berkas Excel...",
                timer: 2000
            });

            const params = new URLSearchParams();
            if (participantTypeFilter !== "ALL") params.set("user_type", participantTypeFilter);
            if (progressStatusFilter !== "ALL") params.set("progress_status", progressStatusFilter);
            if (participantTypeFilter === "INTERNAL") {
                params.set("group_by", internalGroupBy);
                if (selectedGroupValue !== null) params.set("group_value", selectedGroupValue);
            }
            if (searchQuery.trim()) params.set("search", searchQuery.trim());

            const queryStr = params.toString();
            const response = await useAxios.get(
                `teacher/course/${courseId}/export-recap/${queryStr ? `?${queryStr}` : ""}`,
                { responseType: 'blob' }
            );

            let filename = `Rekapitulasi_Pelatihan_${courseTitle ? courseTitle.replace(/[^a-zA-Z0-9]/g, "_") : "Kursus"}.xlsx`;
            const contentDisposition = response.headers?.['content-disposition'];
            if (contentDisposition) {
                const match = contentDisposition.match(/filename="?([^";]+)"?/);
                if (match && match[1]) {
                    filename = match[1];
                }
            }

            const blob = new Blob([response.data], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            });
            const url = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.setAttribute('download', filename);
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            window.URL.revokeObjectURL(url);

            Toast().fire({
                icon: "success",
                title: "Berkas Excel Berhasil Diunduh",
                text: filename
            });
        } catch (err) {
            console.error("Error downloading excel report, falling back to CSV:", err);
            Toast().fire({
                icon: "warning",
                title: "Mengunduh via mode cadangan (CSV)...",
                timer: 2000
            });
            exportCSV();
        } finally {
            setDownloadingExcel(false);
        }
    };

    // Export to CSV function (follows active filters)
    const exportCSV = () => {
        if (!processedList || processedList.length === 0) {
            Toast().fire({ icon: "warning", title: "Tidak ada data sesuai filter untuk diekspor" });
            return;
        }

        const headers = [
            "No",
            "Peringkat",
            "NIP",
            "Nama Peserta",
            "Tipe Peserta",
            "Pangkat / Golongan",
            "Unit Langsung",
            "Unit Organisasi",
            "Jabatan",
            "Jenjang Jabatan",
            "Total Kursus XP",
            "Pre-Test Score (%)",
            "Post-Test Score (%)",
            "Peningkatan Nilai",
            "N-Gain Hake (%)",
            "Status Efektivitas",
            "Rata-rata Kuis (%)",
            "Kuis Lulus",
            "Gamifikasi XP",
            "Progres (%)",
            "Durasi Ketuntasan",
            "Status Ketuntasan",
            "Status Integritas",
            "No. Sertifikat"
        ];

        const rows = processedList.map((s, idx) => {
            const isSuspicious = s.completion_stats.duration_seconds && s.completion_stats.duration_seconds < 180;
            const emp = s.employee_info || {};
            const pStatus = getParticipantProgressStatus(s);
            const pStatusLabel = pStatus === "completed"
                ? "Selesai (Sertifikat)"
                : pStatus === "in_progress"
                ? "Sedang Progress"
                : pStatus === "not_started"
                ? "Terdaftar, Belum Mulai"
                : "Belum Mendaftar";
            return [
                idx + 1,
                s.rank || idx + 1,
                `"${emp.nip || "-"}"`,
                `"${s.full_name}"`,
                `"${emp.user_type_label || "-"}"`,
                `"${emp.pangkat_golongan || emp.golongan || "-"}"`,
                `"${emp.unit_langsung || emp.unit_kerja || "-"}"`,
                `"${emp.unit_organisasi || "-"}"`,
                `"${emp.jabatan || "-"}"`,
                `"${emp.jenjang_jabatan || "-"}"`,
                s.total_points,
                s.learning_stats.pre_score !== null ? s.learning_stats.pre_score : "-",
                s.learning_stats.post_score !== null ? s.learning_stats.post_score : "-",
                `"+${s.learning_stats.improvement}"`,
                s.learning_stats.normalized_gain !== undefined ? `${s.learning_stats.normalized_gain}%` : "-",
                `"${s.learning_stats.status}"`,
                s.quiz_stats.avg_score,
                `"${s.quiz_stats.passed_quizzes}/${s.quiz_stats.total_quizzes}"`,
                s.gamification_stats.points,
                `${Math.round(s.completion_stats?.completion_percentage ?? 0)}%`,
                `"${s.completion_stats.duration_human}"`,
                `"${pStatusLabel}"`,
                isSuspicious ? "Perlu Verifikasi" : "Valid",
                `"${s.integrity_check?.certificate_id || "-"}"`
            ];
        });

        const csvContent = "\uFEFF" + [headers.join(","), ...rows.map(r => r.join(","))].join("\n");
        const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.setAttribute("href", url);
        link.setAttribute("download", `Rekapitulasi_Nilai_${courseTitle ? courseTitle.replace(/[^a-zA-Z0-9]/g, "_") : "Kursus"}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    if (loading) {
        return (
            <div className="text-center py-5">
                <div className="spinner-border text-teal mb-3" role="status">
                    <span className="visually-hidden">Memuat analitik evaluasi kursus...</span>
                </div>
                <h6 className="text-muted">Menganalisis performa kelas, efektivitas belajar, dan evaluasi kepuasan peserta...</h6>
            </div>
        );
    }

    return (
        <div className="icl-container">
            {/* 1. Classroom Analytics Hero Header */}
            <div className="icl-analytics-hero">
                <div className="d-flex justify-content-between align-items-start flex-wrap gap-2">
                    <div>
                        <h4 className="icl-hero-title">
                            <i className="fas fa-chart-line text-warning"></i>
                            Peringkat, Efektivitas Belajar & Evaluasi Peserta Kursus
                        </h4>
                        <p className="icl-hero-desc">
                            Pantau perolehan skor peserta, evaluasi lonjakan kompetensi (Pre-Test ke Post-Test), ulasan kepuasan peserta, serta monitor keabsahan ujian melalui sistem deteksi anti-cheat.
                        </p>
                    </div>
                    <button
                        type="button"
                        className="btn btn-sm btn-light border fw-semibold d-inline-flex align-items-center gap-1 py-1 px-2"
                        style={{ fontSize: "0.78rem" }}
                        onClick={() => fetchLeaderboard(true)}
                        disabled={refreshing}
                    >
                        <i className={`fas fa-sync-alt ${refreshing ? "fa-spin" : ""}`}></i>
                        {refreshing ? "Memperbarui..." : "Segarkan"}
                    </button>
                </div>

                {/* KPI Metrics Strip */}
                <div className="icl-kpi-grid">
                    <div className="icl-kpi-card">
                        <div className="icl-kpi-icon icon-gold">
                            <i className="fas fa-users"></i>
                        </div>
                        <div>
                            <div className="icl-kpi-val">{classAnalytics.totalStudents}</div>
                            <div className="icl-kpi-label">Total Peserta Terdaftar</div>
                        </div>
                    </div>

                    <div className="icl-kpi-card">
                        <div className="icl-kpi-icon icon-teal">
                            <i className="fas fa-graduation-cap"></i>
                        </div>
                        <div>
                            <div className="icl-kpi-val">{classAnalytics.completionRate}%</div>
                            <div className="icl-kpi-label">Ketuntasan Kelas ({classAnalytics.completedStudents} Lulus)</div>
                        </div>
                    </div>

                    <div className="icl-kpi-card">
                        <div className="icl-kpi-icon icon-emerald">
                            <i className="fas fa-arrow-trend-up"></i>
                        </div>
                        <div>
                            <div className="icl-kpi-val">+{classAnalytics.avgGain} Poin</div>
                            <div className="icl-kpi-label">Rerata Kenaikan Pre &rarr; Post</div>
                        </div>
                    </div>

                    <div className="icl-kpi-card" onClick={() => setActiveFilter("evaluation")} style={{ cursor: "pointer" }} title="Klik untuk melihat ulasan peserta">
                        <div className="icl-kpi-icon" style={{ background: "#fef3c7", color: "#d97706" }}>
                            <i className="fas fa-star"></i>
                        </div>
                        <div>
                            <div className="icl-kpi-val">{evaluationData?.average_rating?.toFixed(1) || "0.0"} / 5.0</div>
                            <div className="icl-kpi-label">Rating Kepuasan ({evaluationData?.total_reviews || 0} Ulasan)</div>
                        </div>
                    </div>

                    <div className="icl-kpi-card">
                        <div className="icl-kpi-icon icon-shield">
                            <i className="fas fa-shield-alt"></i>
                        </div>
                        <div>
                            <div className="icl-kpi-val">{classAnalytics.integrityHealth}%</div>
                            <div className="icl-kpi-label">Kesehatan Integritas Ujian</div>
                        </div>
                    </div>
                </div>
            </div>

            {/* 2. Top 3 Podium Juara Kelas (Only on overall view) */}
            {activeFilter !== "evaluation" && leaderboardData?.podium && leaderboardData.podium.length > 0 && (
                <div className="icl-podium-card">
                    <div className="icl-podium-title">
                        <i className="fas fa-award text-warning"></i>
                        3 Peserta Berprestasi Tertinggi Kursus Ini
                    </div>
                    <div className="icl-podium-flex">
                        {/* Juara 2 */}
                        {leaderboardData.podium[1] && (
                            <div className="icl-podium-item rank-2">
                                <img
                                    src={leaderboardData.podium[1].avatar ? getMediaUrl(leaderboardData.podium[1].avatar) : DEFAULT_IMAGE_URL}
                                    alt={leaderboardData.podium[1].full_name}
                                    className="avatar"
                                    onError={(e) => { e.target.src = DEFAULT_IMAGE_URL; }}
                                    {...getAvatarPreviewProps({
                                        imageUrl: leaderboardData.podium[1].avatar ? getMediaUrl(leaderboardData.podium[1].avatar) : null,
                                        name: leaderboardData.podium[1].full_name,
                                        role: leaderboardData.podium[1].global_stats?.level_name || "Peserta",
                                    })}
                                />
                                <div className="icl-podium-name" title={leaderboardData.podium[1].full_name}>
                                    {leaderboardData.podium[1].full_name}
                                </div>
                                <div className="icl-podium-xp">{leaderboardData.podium[1].total_points} XP</div>
                                <div className="icl-podium-bar">2</div>
                            </div>
                        )}

                        {/* Juara 1 */}
                        {leaderboardData.podium[0] && (
                            <div className="icl-podium-item rank-1">
                                <img
                                    src={leaderboardData.podium[0].avatar ? getMediaUrl(leaderboardData.podium[0].avatar) : DEFAULT_IMAGE_URL}
                                    alt={leaderboardData.podium[0].full_name}
                                    className="avatar"
                                    onError={(e) => { e.target.src = DEFAULT_IMAGE_URL; }}
                                    {...getAvatarPreviewProps({
                                        imageUrl: leaderboardData.podium[0].avatar ? getMediaUrl(leaderboardData.podium[0].avatar) : null,
                                        name: leaderboardData.podium[0].full_name,
                                        role: leaderboardData.podium[0].global_stats?.level_name || "Peserta",
                                    })}
                                />
                                <div className="icl-podium-name" title={leaderboardData.podium[0].full_name}>
                                    {leaderboardData.podium[0].full_name}
                                </div>
                                <div className="icl-podium-xp">{leaderboardData.podium[0].total_points} XP</div>
                                <div className="icl-podium-bar">1</div>
                            </div>
                        )}

                        {/* Juara 3 */}
                        {leaderboardData.podium[2] && (
                            <div className="icl-podium-item rank-3">
                                <img
                                    src={leaderboardData.podium[2].avatar ? getMediaUrl(leaderboardData.podium[2].avatar) : DEFAULT_IMAGE_URL}
                                    alt={leaderboardData.podium[2].full_name}
                                    className="avatar"
                                    onError={(e) => { e.target.src = DEFAULT_IMAGE_URL; }}
                                    {...getAvatarPreviewProps({
                                        imageUrl: leaderboardData.podium[2].avatar ? getMediaUrl(leaderboardData.podium[2].avatar) : null,
                                        name: leaderboardData.podium[2].full_name,
                                        role: leaderboardData.podium[2].global_stats?.level_name || "Peserta",
                                    })}
                                />
                                <div className="icl-podium-name" title={leaderboardData.podium[2].full_name}>
                                    {leaderboardData.podium[2].full_name}
                                </div>
                                <div className="icl-podium-xp">{leaderboardData.podium[2].total_points} XP</div>
                                <div className="icl-podium-bar">3</div>
                            </div>
                        )}
                    </div>
                </div>
            )}

            {/* 3. Action Row: Filter & Export Button */}
            <div className="icl-action-row">
                <div className="d-flex flex-wrap gap-2 align-items-center">
                    <button
                        type="button"
                        className={`icl-nav-btn ${activeFilter === "overall" ? "active" : ""}`}
                        onClick={() => setActiveFilter("overall")}
                    >
                        <i className="fas fa-trophy me-1"></i> Semua Peserta (Total XP)
                    </button>
                    <button
                        type="button"
                        className={`icl-nav-btn ${activeFilter === "gain" ? "active" : ""}`}
                        onClick={() => setActiveFilter("gain")}
                    >
                        <i className="fas fa-chart-line me-1"></i> Paling Berkembang (Pre &rarr; Post)
                    </button>
                    <button
                        type="button"
                        className={`icl-nav-btn ${activeFilter === "evaluation" ? "active" : ""}`}
                        onClick={() => setActiveFilter("evaluation")}
                    >
                        <i className="fas fa-poll-h me-1 text-warning"></i> Evaluasi Diklat (Kirkpatrick 1 & 2)
                    </button>
                    <button
                        type="button"
                        className={`icl-nav-btn ${activeFilter === "speed" ? "active" : ""}`}
                        onClick={() => setActiveFilter("speed")}
                    >
                        <i className="fas fa-bolt me-1"></i> Tercepat Tuntas
                    </button>
                    <button
                        type="button"
                        className={`icl-nav-btn ${activeFilter === "games" ? "active" : ""}`}
                        onClick={() => setActiveFilter("games")}
                    >
                        <i className="fas fa-gamepad me-1"></i> Gamifikasi
                    </button>
                    <button
                        type="button"
                        className={`icl-nav-btn ${activeFilter === "integrity" ? "active" : ""}`}
                        onClick={() => setActiveFilter("integrity")}
                    >
                        <i className="fas fa-shield-alt me-1 text-danger"></i> Pantauan Integritas
                    </button>
                    <button
                        type="button"
                        className={`icl-nav-btn ${activeFilter === "open_assignments" ? "active" : ""}`}
                        onClick={() => setActiveFilter("open_assignments")}
                    >
                        <i className="fas fa-file-signature me-1 text-primary"></i> Tugas Isian
                    </button>
                </div>

                <div className="ms-auto d-flex align-items-center gap-2">
                    <button
                        id="btn-trigger-excel"
                        type="button"
                        className="icl-export-btn icl-btn-excel"
                        onClick={exportExcel}
                        disabled={downloadingExcel}
                        title="Unduh rekapitulasi nilai dan integritas peserta ke file Excel (.xlsx)"
                    >
                        <i className={`fas ${downloadingExcel ? "fa-spinner fa-spin" : "fa-file-excel"} me-1`}></i>
                        <span>{downloadingExcel ? "Mengunduh..." : "Ekspor Excel"}</span>
                    </button>
                    <button
                        id="btn-trigger-pdf"
                        type="button"
                        className="icl-export-btn icl-btn-pdf"
                        onClick={() => setShowPrintModal(true)}
                        title="Cetak atau simpan laporan rekapitulasi pelatihan ke format PDF"
                    >
                        <i className="fas fa-file-pdf me-1"></i>
                        <span>Cetak / PDF</span>
                    </button>
                </div>
            </div>

            {/* 4. Tab Content: Open Assignments, Evaluation & Reviews OR Student Table */}
            {activeFilter === "open_assignments" ? (
                <OpenAssignmentResponsesPanel courseId={courseId} />
            ) : activeFilter === "evaluation" ? (
                <div className="icl-eval-section">
                    {/* Sub-tab Switcher: Kirkpatrick Level 1, Level 2, Ulasan Publik */}
                    <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 mb-4 p-2 bg-light rounded border">
                        <div className="d-flex flex-wrap gap-2">
                            <button
                                type="button"
                                className={`btn btn-sm ${evalSubTab === "level1" ? "btn-primary shadow-sm fw-bold" : "btn-outline-secondary border-0 text-dark"}`}
                                onClick={() => setEvalSubTab("level1")}
                            >
                                <i className="fas fa-poll-h me-1"></i> Level 1: Reaksi & Kepuasan
                            </button>
                            <button
                                type="button"
                                className={`btn btn-sm ${evalSubTab === "level2" ? "btn-success shadow-sm fw-bold" : "btn-outline-secondary border-0 text-dark"}`}
                                onClick={() => setEvalSubTab("level2")}
                            >
                                <i className="fas fa-brain me-1"></i> Level 2: Hasil Belajar & N-Gain
                            </button>
                            <button
                                type="button"
                                className={`btn btn-sm ${evalSubTab === "reviews" ? "btn-warning text-dark shadow-sm fw-bold" : "btn-outline-secondary border-0 text-dark"}`}
                                onClick={() => setEvalSubTab("reviews")}
                            >
                                <i className="fas fa-star me-1"></i> Rating & Ulasan ({evaluationData?.total_reviews || 0})
                            </button>
                        </div>
                        <span className="text-muted small">
                            <i className="fas fa-shield-alt me-1 text-success"></i> Standar Evaluasi Bagian Pengembangan SDM DPD RI
                        </span>
                    </div>

                    {evalSubTab === "level1" && (
                        <div className="mb-4">
                            <KirkpatrickAnalyticsView courseId={courseId} courseTitle={courseTitle} />
                        </div>
                    )}

                    {evalSubTab === "level2" && (
                        <div className="mb-4">
                            <KirkpatrickLevel2AnalyticsView courseId={courseId} courseTitle={courseTitle} />
                        </div>
                    )}

                    {evalSubTab === "reviews" && (
                        <>
                            {/* Evaluasi Summary Card */}
                            <div className="icl-eval-summary-card mb-4">
                                <div className="row align-items-center g-4">
                                    <div className="col-lg-4 col-md-5 text-center border-end-md">
                                        <div className="icl-eval-big-score">{evaluationData?.average_rating?.toFixed(1) || "0.0"}</div>
                                        <div className="icl-eval-stars mb-2">
                                            {[1, 2, 3, 4, 5].map((s) => (
                                                <i
                                                    key={s}
                                                    className={`fas fa-star ${s <= Math.round(evaluationData?.average_rating || 0) ? "star-active" : "star-inactive"}`}
                                                ></i>
                                            ))}
                                        </div>
                                        <div className="icl-eval-count-text">
                                            Berdasarkan <strong>{evaluationData?.total_reviews || 0} ulasan</strong> peserta kursus
                                        </div>
                                        <div className="mt-2">
                                            <span className="badge bg-success-subtle text-success border border-success-subtle px-3 py-1 rounded-pill fw-semibold">
                                                <i className="fas fa-heart me-1"></i> {evaluationData?.satisfaction_rate || 0}% Peserta Sangat Puas
                                            </span>
                                        </div>
                                    </div>
                                    <div className="col-lg-8 col-md-7">
                                        <h6 className="fw-bold text-slate-800 mb-3">Distribusi Penilaian Kepuasan</h6>
                                        {[5, 4, 3, 2, 1].map((stars) => {
                                            const count = evaluationData?.rating_distribution?.[stars] || 0;
                                            const total = evaluationData?.total_reviews || 1;
                                            const pct = evaluationData?.total_reviews ? Math.round((count / total) * 100) : 0;
                                            return (
                                                <div key={stars} className="d-flex align-items-center gap-2 mb-2">
                                                    <span className="icl-eval-bar-label">{stars} Bintang</span>
                                                    <div className="progress flex-grow-1" style={{ height: "8px", borderRadius: "4px" }}>
                                                        <div
                                                            className="progress-bar"
                                                            style={{
                                                                width: `${pct}%`,
                                                                backgroundColor: stars >= 4 ? "#10b981" : stars === 3 ? "#f59e0b" : "#ef4444"
                                                            }}
                                                        ></div>
                                                    </div>
                                                    <span className="icl-eval-bar-count text-muted">{count} ({pct}%)</span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>

                            {/* Reviews List */}
                            <div className="icl-reviews-card">
                                <div className="icl-reviews-header d-flex justify-content-between align-items-center mb-3">
                                    <h5 className="fw-bold mb-0 text-slate-800">
                                        <i className="fas fa-comments text-teal me-2"></i>
                                        Evaluasi & Ulasan Nyata Peserta ({evaluationData?.reviews?.length || 0})
                                    </h5>
                                    <span className="text-muted small">Ulasan resmi peserta terverifikasi</span>
                                </div>

                                {!evaluationData?.reviews || evaluationData.reviews.length === 0 ? (
                                    <div className="text-center py-5 text-muted">
                                        <i className="fas fa-comment-dots fa-3x text-slate-300 mb-3"></i>
                                        <h6>Belum Ada Ulasan Masuk</h6>
                                        <p className="small mb-0">Peserta yang telah mengikuti kursus belum memberikan evaluasi bintang atau ulasan tertulis.</p>
                                    </div>
                                ) : (
                                    <div className="d-flex flex-column gap-3">
                                        {evaluationData.reviews.map((rev) => (
                                            <div key={rev.id} className="icl-review-item">
                                                <div className="d-flex justify-content-between align-items-start gap-3 flex-wrap">
                                                    <div className="d-flex align-items-center gap-2">
                                                        <img
                                                            src={rev.avatar ? getMediaUrl(rev.avatar) : DEFAULT_IMAGE_URL}
                                                            alt={rev.full_name}
                                                            className="icl-student-avatar"
                                                            onError={(e) => { e.target.src = DEFAULT_IMAGE_URL; }}
                                                            {...getAvatarPreviewProps({
                                                                imageUrl: rev.avatar ? getMediaUrl(rev.avatar) : null,
                                                                name: rev.full_name,
                                                                role: "Peserta Terverifikasi",
                                                            })}
                                                        />
                                                        <div>
                                                            <div className="fw-bold text-slate-800">{rev.full_name}</div>
                                                            <span className="badge bg-teal-subtle text-teal" style={{ fontSize: "10px" }}>
                                                                <i className="fas fa-check-circle me-1"></i> Peserta Terverifikasi
                                                            </span>
                                                        </div>
                                                    </div>
                                                    <div className="text-end">
                                                        <div className="icl-review-stars mb-1">
                                                            {[1, 2, 3, 4, 5].map((s) => (
                                                                <i
                                                                    key={s}
                                                                    className={`fas fa-star ${s <= rev.rating ? "star-active" : "star-inactive"}`}
                                                                ></i>
                                                            ))}
                                                        </div>
                                                        <small className="text-muted">{rev.date}</small>
                                                    </div>
                                                </div>
                                                <div className="icl-review-body mt-2">
                                                    <p className="mb-0 text-slate-700 font-monospace" style={{ fontSize: "0.9rem", lineHeight: "1.6" }}>
                                                        "{rev.review}"
                                                    </p>
                                                </div>
                                                {rev.reply && (
                                                    <div className="icl-instructor-reply mt-2 p-2 rounded bg-light border-start border-teal border-3">
                                                        <small className="fw-bold text-teal d-block mb-1">
                                                            <i className="fas fa-reply me-1"></i> Balasan Instruktur:
                                                        </small>
                                                        <p className="small text-muted mb-0">{rev.reply}</p>
                                                    </div>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </>
                    )}
                </div>
            ) : (
                <div className="icl-table-card">
                    {/* Filter Tipe Peserta, Status Progres & Pencarian (Compact Dropdown Row) */}
                    <div className="icl-monitoring-toolbar">
                        <div className="icl-toolbar-row">
                            <div className="icl-select-field">
                                <label htmlFor="icl-filter-user-type" className="icl-select-label">
                                    <i className="fas fa-user-tag me-1 text-teal"></i>Tipe Peserta
                                </label>
                                <select
                                    id="icl-filter-user-type"
                                    className="form-select form-select-sm icl-select-control"
                                    value={participantTypeFilter}
                                    onChange={(e) => {
                                        setParticipantTypeFilter(e.target.value);
                                        setSelectedGroupValue(null);
                                    }}
                                >
                                    <option value="ALL">Semua Terdaftar ({participantTypeCounts.ALL})</option>
                                    <option value="INTERNAL">Internal DPD RI — Seluruh Pegawai ({participantTypeCounts.INTERNAL})</option>
                                    <option value="ASN">ASN Luar ({participantTypeCounts.ASN})</option>
                                    <option value="UMUM">Umum ({participantTypeCounts.UMUM})</option>
                                </select>
                            </div>

                            <div className="icl-select-field">
                                <label htmlFor="icl-filter-progress-status" className="icl-select-label">
                                    <i className="fas fa-tasks me-1 text-teal"></i>Status Progres
                                </label>
                                <select
                                    id="icl-filter-progress-status"
                                    className="form-select form-select-sm icl-select-control"
                                    value={progressStatusFilter}
                                    onChange={(e) => setProgressStatusFilter(e.target.value)}
                                >
                                    <option value="ALL">Semua Status ({progressStatusCounts.ALL})</option>
                                    <option value="completed">Sudah Menyelesaikan — Sertifikat ({progressStatusCounts.completed})</option>
                                    <option value="in_progress">Sedang Progress ({progressStatusCounts.in_progress})</option>
                                    <option value="not_started">Terdaftar, Belum Mulai ({progressStatusCounts.not_started})</option>
                                    <option value="not_enrolled">Belum Mendaftar ({progressStatusCounts.not_enrolled})</option>
                                </select>
                            </div>

                            <div className="icl-select-field icl-search-field">
                                <label htmlFor="icl-filter-search" className="icl-select-label">
                                    <i className="fas fa-search me-1 text-teal"></i>Cari Peserta
                                </label>
                                <div className="icl-search-box">
                                    <i className="fas fa-search icl-search-icon"></i>
                                    <input
                                        id="icl-filter-search"
                                        type="text"
                                        className="form-control form-control-sm icl-search-input"
                                        placeholder="Nama, NIP, unit, atau jabatan..."
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                    />
                                    {searchQuery && (
                                        <button
                                            type="button"
                                            className="icl-search-clear"
                                            onClick={() => setSearchQuery("")}
                                            title="Hapus pencarian"
                                        >
                                            <i className="fas fa-times"></i>
                                        </button>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Dashboard Monitoring & Evaluasi Khusus Tipe Peserta Internal DPD RI */}
                    {participantTypeFilter === "INTERNAL" && (
                        <InternalDpdMonitoringPanel
                            students={leaderboardData?.leaderboard || []}
                            internalGroupBy={internalGroupBy}
                            onChangeGroupBy={setInternalGroupBy}
                            selectedGroupValue={selectedGroupValue}
                            onSelectGroupValue={setSelectedGroupValue}
                            progressStatusFilter={progressStatusFilter}
                            onChangeProgressStatusFilter={setProgressStatusFilter}
                        />
                    )}

                    <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 px-3 pt-2 pb-2 border-bottom bg-light-subtle">
                        <div className="small text-muted">
                            Menampilkan <strong className="text-dark">{processedList.length}</strong> dari{" "}
                            <strong>{leaderboardData?.leaderboard?.length || 0}</strong> peserta terdaftar
                            {selectedGroupValue ? (
                                <span className="ms-1">
                                    • Kelompok: <strong className="text-teal">{selectedGroupValue}</strong>
                                </span>
                            ) : null}
                        </div>
                        <div className="d-flex flex-wrap align-items-center gap-2">
                            {processedList.some((s) => getParticipantProgressStatus(s) !== "completed") && (
                                <>
                                    <button
                                        type="button"
                                        className="btn btn-xs btn-warning text-dark fw-semibold"
                                        style={{ fontSize: "0.75rem" }}
                                        onClick={handleSendNudge}
                                        disabled={sendingNudge}
                                        title="Kirim notifikasi pengingat ke peserta belum tuntas pada filter aktif (cooldown 24 jam)"
                                    >
                                        <i className={`fas ${sendingNudge ? "fa-spinner fa-spin" : "fa-bell"} me-1`}></i>
                                        {sendingNudge ? "Mengirim..." : `Kirim Pengingat (${processedList.filter((s) => getParticipantProgressStatus(s) !== "completed").length})`}
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-xs btn-success fw-semibold"
                                        style={{ fontSize: "0.75rem" }}
                                        onClick={handleCopyWhatsAppList}
                                        title="Salin pesan & daftar pegawai belum tuntas untuk ditempel ke WhatsApp Group / koordinator"
                                    >
                                        <i className="fab fa-whatsapp me-1"></i>Salin Pesan WA
                                    </button>
                                </>
                            )}
                            {(participantTypeFilter !== "ALL" || progressStatusFilter !== "ALL" || selectedGroupValue !== null || searchQuery.trim() !== "") && (
                                <button
                                    type="button"
                                    className="btn btn-xs btn-outline-secondary"
                                    style={{ fontSize: "0.75rem" }}
                                    onClick={() => {
                                        setParticipantTypeFilter("ALL");
                                        setProgressStatusFilter("ALL");
                                        setSelectedGroupValue(null);
                                        setSearchQuery("");
                                    }}
                                >
                                    <i className="fas fa-rotate-left me-1"></i>Reset Semua Filter
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="table-responsive">
                        <table className="table align-middle">
                            <thead>
                                <tr>
                                    <th style={{ width: "50px" }} className="text-center">#</th>
                                    <th>Peserta Kursus</th>
                                    <th className="text-center">Total XP</th>
                                    <th className="text-center">Efektivitas (Pre &rarr; Post)</th>
                                    <th className="text-center">Kuis Materi</th>
                                    <th className="text-center">Gamifikasi</th>
                                    <th className="text-center">Ketuntasan Kursus</th>
                                    <th className="text-center">Status Integritas</th>
                                </tr>
                            </thead>
                            <tbody>
                                {paginatedList.length === 0 ? (
                                    <tr>
                                        <td colSpan="8" className="text-center py-4 text-muted">
                                            {(leaderboardData?.leaderboard?.length || 0) === 0
                                                ? "Belum ada peserta yang terdaftar pada kursus ini."
                                                : "Tidak ada peserta yang sesuai dengan filter yang dipilih."}
                                        </td>
                                    </tr>
                                ) : (
                                    paginatedList.map((student, idx) => {
                                        const rankNum = pageSize === "ALL"
                                            ? idx + 1
                                            : (safeCurrentPage - 1) * Number(pageSize) + idx + 1;
                                        const isSuspicious = student.completion_stats.duration_seconds && student.completion_stats.duration_seconds < 180;

                                        return (
                                            <tr key={student.user_id}>
                                                <td className="text-center fw-bold text-muted">
                                                    {rankNum}
                                                </td>
                                                <td>
                                                    <div className="icl-student-cell">
                                                        <UserAvatar
                                                            src={student.avatar ? getMediaUrl(student.avatar) : null}
                                                            name={student.full_name}
                                                            userId={student.user_id}
                                                            role={student.global_stats?.level_name || "Peserta"}
                                                            userType={student.employee_info?.user_type || ""}
                                                            organization={student.employee_info?.unit_langsung !== "-" ? student.employee_info?.unit_langsung : ""}
                                                            position={student.employee_info?.jabatan !== "-" ? student.employee_info?.jabatan : ""}
                                                            size={34}
                                                            className="flex-shrink-0"
                                                        />
                                                        <div>
                                                            <div className="fw-bold text-slate-800 d-flex align-items-center flex-wrap gap-1">
                                                                <span>{student.full_name}</span>
                                                                <span className={`badge icl-type-badge icl-type-${(student.employee_info?.user_type || "UMUM").toLowerCase()}`}>
                                                                    {student.employee_info?.user_type === "INTERNAL"
                                                                        ? "Internal DPD RI"
                                                                        : student.employee_info?.user_type === "ASN"
                                                                        ? "ASN Luar"
                                                                        : "Umum"}
                                                                </span>
                                                            </div>
                                                            <small className="text-muted d-block">
                                                                @{student.username}
                                                                {student.employee_info?.nip && student.employee_info.nip !== "-" ? ` • NIP ${student.employee_info.nip}` : ""}
                                                                {student.employee_info?.pangkat_golongan && student.employee_info.pangkat_golongan !== "-" ? ` • ${student.employee_info.pangkat_golongan}` : ""}
                                                            </small>
                                                            {(student.employee_info?.unit_langsung && student.employee_info.unit_langsung !== "-") ||
                                                             (student.employee_info?.jabatan && student.employee_info.jabatan !== "-") ? (
                                                                <small className="text-muted d-block" style={{ fontSize: "11px" }}>
                                                                    {[
                                                                        student.employee_info?.jabatan !== "-" ? student.employee_info.jabatan : null,
                                                                        student.employee_info?.unit_langsung !== "-" ? student.employee_info.unit_langsung : null,
                                                                    ]
                                                                        .filter(Boolean)
                                                                        .join(" — ")}
                                                                </small>
                                                            ) : null}
                                                        </div>
                                                    </div>
                                                </td>
                                                <td className="text-center">
                                                    <span className="badge bg-teal-subtle text-teal fw-bold px-3 py-2 rounded-pill">
                                                        <i className="fas fa-bolt me-1"></i> {student.total_points} XP
                                                    </span>
                                                </td>
                                                <td className="text-center">
                                                    {student.learning_stats.has_post ? (
                                                        <div>
                                                            <div className="fw-bold text-emerald">
                                                                +{student.learning_stats.improvement} Poin ({student.learning_stats.normalized_gain}% Gain)
                                                            </div>
                                                            <small className="text-muted d-block">
                                                                Pre: {student.learning_stats.pre_score}% &rarr; Post: {student.learning_stats.post_score}%
                                                            </small>
                                                            <span className="badge bg-light text-slate-700 border small mt-1">
                                                                {student.learning_stats.points} XP
                                                            </span>
                                                        </div>
                                                    ) : student.learning_stats.has_pre ? (
                                                        <div>
                                                            <span className="badge bg-warning-subtle text-warning border border-warning-subtle">
                                                                Pre-Test: {student.learning_stats.pre_score}%
                                                            </span>
                                                            <div className="small text-muted mt-0">Menunggu Post-test</div>
                                                            <span className="badge bg-light text-slate-700 border small mt-1">
                                                                {student.learning_stats.points} XP
                                                            </span>
                                                        </div>
                                                    ) : (
                                                        <span className="text-muted small">Belum Pre-test (0 XP)</span>
                                                    )}
                                                </td>
                                                <td className="text-center">
                                                    <div className="fw-bold text-slate-700">
                                                        {student.quiz_stats.avg_score}%
                                                    </div>
                                                    <small className="text-muted d-block">
                                                        {student.quiz_stats.total_quizzes > 0
                                                            ? `${student.quiz_stats.passed_quizzes}/${student.quiz_stats.total_quizzes} Lulus`
                                                            : `${student.quiz_stats.points} XP (Progres)`}
                                                    </small>
                                                    {student.quiz_stats.total_quizzes > 0 && (
                                                        <span className="badge bg-light text-slate-700 border small mt-1">
                                                            {student.quiz_stats.points} XP
                                                        </span>
                                                    )}
                                                </td>
                                                <td className="text-center">
                                                    <div className="fw-bold text-slate-700">
                                                        {student.gamification_stats.points} XP
                                                    </div>
                                                    <small className="text-muted">
                                                        {student.gamification_stats.total_games > 0
                                                            ? `${student.gamification_stats.completed_games}/${student.gamification_stats.total_games} Game Selesai`
                                                            : `${student.gamification_stats.avg_score}% Progres`}
                                                    </small>
                                                </td>
                                                <td className="text-center">
                                                    {(() => {
                                                        const pStatus = getParticipantProgressStatus(student);
                                                        const pct = Math.round(student.completion_stats?.completion_percentage ?? 0);
                                                        if (pStatus === "completed") {
                                                            return (
                                                                <div>
                                                                    <span className="badge bg-success text-white">
                                                                        <i className="fas fa-award me-1"></i> Selesai (Sertifikat)
                                                                    </span>
                                                                    <div className="small text-muted mt-0">
                                                                        {student.completion_stats.duration_human}
                                                                    </div>
                                                                    <span className="badge bg-light text-slate-700 border small mt-1">
                                                                        {student.completion_stats.points} XP (Pace)
                                                                    </span>
                                                                </div>
                                                            );
                                                        }
                                                        if (pStatus === "in_progress") {
                                                            return (
                                                                <div>
                                                                    <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle">
                                                                        <i className="fas fa-spinner me-1"></i> Sedang Progress ({pct}%)
                                                                    </span>
                                                                    <div className="progress mt-1 mx-auto" style={{ height: "5px", maxWidth: "110px" }}>
                                                                        <div
                                                                            className="progress-bar bg-warning"
                                                                            style={{ width: `${Math.min(100, Math.max(4, pct))}%` }}
                                                                        ></div>
                                                                    </div>
                                                                    <div className="d-flex align-items-center justify-content-center gap-2 mt-1">
                                                                        <span className="small text-muted">{student.completion_stats.points} XP</span>
                                                                        <a
                                                                            href={buildWhatsAppSingleUrl(student, courseTitle || leaderboardData?.course?.title)}
                                                                            target="_blank"
                                                                            rel="noopener noreferrer"
                                                                            className="badge bg-success-subtle text-success border border-success-subtle text-decoration-none"
                                                                            title="Kirim pengingat via WhatsApp"
                                                                        >
                                                                            <i className="fab fa-whatsapp"></i>
                                                                        </a>
                                                                    </div>
                                                                </div>
                                                            );
                                                        }
                                                        if (pStatus === "not_enrolled") {
                                                            return (
                                                                <div className="d-flex flex-column align-items-center gap-1">
                                                                    <span className="badge bg-secondary-subtle text-secondary border border-secondary-subtle">
                                                                        <i className="fas fa-user-plus me-1"></i> Belum Mendaftar
                                                                    </span>
                                                                    <a
                                                                        href={buildWhatsAppSingleUrl(student, courseTitle || leaderboardData?.course?.title)}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        className="badge bg-success-subtle text-success border border-success-subtle text-decoration-none"
                                                                        title="Kirim pengingat via WhatsApp"
                                                                    >
                                                                        <i className="fab fa-whatsapp me-1"></i>Hubungi WA
                                                                    </a>
                                                                </div>
                                                            );
                                                        }
                                                        return (
                                                            <div className="d-flex flex-column align-items-center gap-1">
                                                                <span className="badge border" style={{ backgroundColor: "#fff7ed", color: "#ea580c", borderColor: "#fed7aa" }}>
                                                                    <i className="fas fa-hourglass-start me-1"></i> Terdaftar, Belum Mulai (0%)
                                                                </span>
                                                                <a
                                                                    href={buildWhatsAppSingleUrl(student, courseTitle || leaderboardData?.course?.title)}
                                                                    target="_blank"
                                                                    rel="noopener noreferrer"
                                                                    className="badge bg-success-subtle text-success border border-success-subtle text-decoration-none"
                                                                    title="Kirim pengingat via WhatsApp"
                                                                >
                                                                    <i className="fab fa-whatsapp me-1"></i>Hubungi WA
                                                                </a>
                                                            </div>
                                                        );
                                                    })()}
                                                </td>
                                                <td className="text-center">
                                                    {student.completion_stats?.is_enrolled === false ? (
                                                        <span className="badge bg-light text-muted border" style={{ fontSize: "11px" }}>
                                                            Belum Terdaftar
                                                        </span>
                                                    ) : student.integrity_check?.status === "pending_review" ? (
                                                        <div className="d-flex flex-column align-items-center gap-1">
                                                            <span
                                                                className="integrity-badge-warning"
                                                                title={student.integrity_check?.reasons?.join("; ") || "Perlu verifikasi instruktur"}
                                                            >
                                                                <i className="fas fa-triangle-exclamation"></i>
                                                                <span>Perlu Verifikasi</span>
                                                            </span>
                                                            <div className="d-flex align-items-center gap-1 mt-1">
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-xs btn-success py-0 px-2 fw-semibold"
                                                                    style={{ fontSize: "10px", borderRadius: "5px" }}
                                                                    title="Sahkan hasil ujian & izinkan penerbitan sertifikat"
                                                                    onClick={() => handleVerifyIntegrity(student.user_id, 'approve', student.full_name)}
                                                                    disabled={verifyingUserId === student.user_id}
                                                                >
                                                                    <i className="fas fa-check me-1"></i>Sahkan
                                                                </button>
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-xs btn-outline-warning py-0 px-2 fw-semibold text-dark"
                                                                    style={{ fontSize: "10px", borderRadius: "5px" }}
                                                                    title="Reset Post-Test peserta untuk ujian ulang"
                                                                    onClick={() => handleVerifyIntegrity(student.user_id, 'reset_post_test', student.full_name)}
                                                                    disabled={verifyingUserId === student.user_id}
                                                                >
                                                                    <i className="fas fa-rotate-right me-1"></i>Reset
                                                                </button>
                                                            </div>
                                                        </div>
                                                    ) : student.integrity_check?.is_manual_approved ? (
                                                        <div className="d-flex flex-column align-items-center">
                                                            <span className="integrity-badge-valid" title="Disahkan manual oleh Instruktur">
                                                                <i className="fas fa-user-check text-teal"></i>
                                                                <span>Disahkan Instruktur</span>
                                                            </span>
                                                            {student.integrity_check?.has_certificate && (
                                                                <span className="badge bg-teal-subtle text-teal border border-teal-subtle mt-1" style={{ fontSize: "10px" }}>
                                                                    <i className="fas fa-award me-1"></i>Sertifikat Terbit
                                                                </span>
                                                            )}
                                                        </div>
                                                    ) : student.integrity_check?.status === "rejected" ? (
                                                        <div className="d-flex flex-column align-items-center gap-1">
                                                            <span className="badge bg-danger-subtle text-danger border border-danger-subtle px-2 py-1" style={{ fontSize: "11px" }}>
                                                                <i className="fas fa-ban me-1"></i>Tidak Sah
                                                            </span>
                                                            <button
                                                                type="button"
                                                                className="btn btn-xs btn-outline-warning py-0 px-2 mt-0"
                                                                style={{ fontSize: "10px", borderRadius: "4px" }}
                                                                onClick={() => handleVerifyIntegrity(student.user_id, 'reset_post_test', student.full_name)}
                                                                disabled={verifyingUserId === student.user_id}
                                                                title="Beri kesempatan ujian ulang"
                                                            >
                                                                <i className="fas fa-rotate-right me-1"></i>Beri Ulang
                                                            </button>
                                                        </div>
                                                    ) : isSuspicious ? (
                                                        <div className="d-flex flex-column align-items-center gap-1">
                                                            <span
                                                                className="integrity-badge-warning"
                                                                title="Waktu ketuntasan berada di bawah batas kewajaran manusia (< 3 menit)"
                                                            >
                                                                <i className="fas fa-triangle-exclamation"></i>
                                                                <span>Pace Anomali</span>
                                                            </span>
                                                            <div className="d-flex align-items-center gap-1 mt-1">
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-xs btn-success py-0 px-2 fw-semibold"
                                                                    style={{ fontSize: "10px", borderRadius: "5px" }}
                                                                    title="Sahkan hasil ujian & izinkan penerbitan sertifikat"
                                                                    onClick={() => handleVerifyIntegrity(student.user_id, 'approve', student.full_name)}
                                                                    disabled={verifyingUserId === student.user_id}
                                                                >
                                                                    <i className="fas fa-check me-1"></i>Sahkan
                                                                </button>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <div className="d-flex flex-column align-items-center">
                                                            <span className="integrity-badge-valid">
                                                                <i className="fas fa-circle-check"></i>
                                                                <span>Valid</span>
                                                            </span>
                                                            {student.integrity_check?.has_certificate && (
                                                                <span className="badge bg-teal-subtle text-teal border border-teal-subtle mt-1" style={{ fontSize: "10px" }}>
                                                                    <i className="fas fa-award me-1"></i>Sertifikat Terbit
                                                                </span>
                                                            )}
                                                        </div>
                                                    )}
                                                </td>
                                            </tr>
                                        );
                                    })
                                )}
                            </tbody>
                        </table>
                    </div>

                    {/* Pagination Bar */}
                    {processedList.length > 0 && (
                        <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 px-3 py-2 border-top bg-light">
                            <div className="d-flex align-items-center gap-2 small text-muted">
                                <span>Baris per halaman:</span>
                                <select
                                    className="form-select form-select-sm"
                                    style={{ width: "auto", fontSize: "0.78rem" }}
                                    value={pageSize}
                                    onChange={(e) => setPageSize(e.target.value)}
                                >
                                    <option value="25">25</option>
                                    <option value="50">50</option>
                                    <option value="100">100</option>
                                    <option value="ALL">Semua ({processedList.length})</option>
                                </select>
                                <span>
                                    {pageSize === "ALL"
                                        ? `Menampilkan semua ${processedList.length} peserta`
                                        : `Halaman ${safeCurrentPage} dari ${totalPages} (${processedList.length} peserta)`}
                                </span>
                            </div>

                            {pageSize !== "ALL" && totalPages > 1 && (
                                <div className="d-flex align-items-center gap-1">
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-outline-secondary"
                                        disabled={safeCurrentPage <= 1}
                                        onClick={() => setCurrentPage(1)}
                                        title="Halaman Pertama"
                                    >
                                        <i className="fas fa-angles-left"></i>
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-outline-secondary"
                                        disabled={safeCurrentPage <= 1}
                                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                        title="Sebelumnya"
                                    >
                                        <i className="fas fa-angle-left"></i>
                                    </button>
                                    <span className="px-2 small fw-semibold text-dark">
                                        {safeCurrentPage} / {totalPages}
                                    </span>
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-outline-secondary"
                                        disabled={safeCurrentPage >= totalPages}
                                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                        title="Berikutnya"
                                    >
                                        <i className="fas fa-angle-right"></i>
                                    </button>
                                    <button
                                        type="button"
                                        className="btn btn-sm btn-outline-secondary"
                                        disabled={safeCurrentPage >= totalPages}
                                        onClick={() => setCurrentPage(totalPages)}
                                        title="Halaman Terakhir"
                                    >
                                        <i className="fas fa-angles-right"></i>
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* 5. Formal Print & PDF Export Modal (Rendered at Root Body via Portal) */}
            {showPrintModal && typeof document !== "undefined" && createPortal(
                <div className="icl-print-modal-overlay" onClick={(e) => {
                    if (e.target.classList.contains("icl-print-modal-overlay")) {
                        setShowPrintModal(false);
                    }
                }}>
                    <div className="icl-print-modal-container">
                        {/* Top Bar / Header */}
                        <div className="icl-print-modal-header no-print">
                            <div className="d-flex align-items-center gap-2.5">
                                <div className="icl-modal-badge-icon">
                                    <i className="fas fa-file-invoice text-teal"></i>
                                </div>
                                <div>
                                    <div className="d-flex align-items-center gap-2">
                                        <h6 className="mb-0 fw-bold text-dark">Pratinjau Dokumen Rekapitulasi Pelatihan</h6>
                                        <span className="badge bg-teal-subtle text-teal border border-teal-subtle px-2 py-0.5" style={{ fontSize: "11px" }}>
                                            <i className="fas fa-file-pdf me-1"></i>A4 Landscape (297 x 210 mm)
                                        </span>
                                    </div>
                                    <span className="small text-muted">Format Standar Resmi Kedinasan Sekretariat Jenderal DPD RI</span>
                                </div>
                            </div>
                            <div className="d-flex align-items-center gap-2">
                                <button
                                    type="button"
                                    className="btn btn-sm btn-outline-success d-flex align-items-center gap-1.5 px-3 py-1.5 fw-semibold"
                                    onClick={exportExcel}
                                    disabled={downloadingExcel}
                                    title="Unduh versi spreadsheet Excel (.xlsx)"
                                >
                                    <i className={`fas ${downloadingExcel ? "fa-spinner fa-spin" : "fa-file-excel"}`}></i>
                                    <span>Unduh Excel</span>
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-sm btn-teal d-flex align-items-center gap-1.5 px-3 py-1.5 fw-semibold text-white shadow-sm"
                                    style={{ background: "#0f766e", borderColor: "#0d5f58", borderRadius: "6px" }}
                                    onClick={() => window.print()}
                                    title="Buka dialog cetak browser (Simpan sebagai PDF)"
                                >
                                    <i className="fas fa-print"></i>
                                    <span>Cetak / Simpan PDF</span>
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-sm btn-outline-secondary px-2.5 py-1.5"
                                    onClick={() => setShowPrintModal(false)}
                                    title="Tutup dialog pratinjau"
                                >
                                    <i className="fas fa-times"></i>
                                </button>
                            </div>
                        </div>

                        <div className="icl-print-modal-body">
                            {/* Document Container that will be printed */}
                            <div id="printable-recap-document" className="printable-recap-sheet">
                                {/* Kop Surat Resmi */}
                                <div className="kop-surat-wrapper">
                                    <img
                                        src={logoSetjenDPD}
                                        alt="Logo Setjen DPD RI"
                                        className="kop-logo"
                                        onError={(e) => { e.target.style.display = 'none'; }}
                                    />
                                    <div className="kop-text-block">
                                        <div className="kop-title-main">SEKRETARIAT JENDERAL DEWAN PERWAKILAN DAERAH REPUBLIK INDONESIA</div>
                                        <div className="kop-title-dept">BIRO ORGANISASI KEANGGOTAAN DAN KEPEGAWAIAN</div>
                                        <div className="kop-address">
                                            Kompleks Parlemen, Jalan Jenderal Gatot Subroto No. 6, Senayan, Jakarta Pusat 10270<br />
                                            Laman: https://lms.dpd.go.id | Pos-el: sdm@dpd.go.id | Telepon: (021) 57897475
                                        </div>
                                    </div>
                                </div>

                                {/* Title & Document Number */}
                                <div className="doc-heading-wrapper">
                                    <div className="doc-report-title">
                                        LAPORAN REKAPITULASI PELATIHAN DAN KEHADIRAN PESERTA
                                    </div>
                                    <div className="doc-report-sub">
                                        Nomor: LAP-LMS/{courseId}/2026 &bull; Dokumen Resmi Penyelenggaraan Pelatihan Pegawai Setjen DPD RI
                                    </div>
                                </div>

                                {/* Compact 3-Column Info Strip */}
                                <div className="doc-info-strip">
                                    <div className="doc-info-col">
                                        <div className="doc-info-row">
                                            <span className="doc-info-key">Nama Pelatihan</span>
                                            <span className="doc-info-sep">:</span>
                                            <span className="doc-info-val fw-bold text-dark">{courseTitle || leaderboardData?.course?.title || "-"}</span>
                                        </div>
                                        <div className="doc-info-row">
                                            <span className="doc-info-key">Kategori / Tingkat</span>
                                            <span className="doc-info-sep">:</span>
                                            <span className="doc-info-val">{leaderboardData?.course?.category || "Kompetensi ASN"} ({leaderboardData?.course?.level || "Semua Tingkat"})</span>
                                        </div>
                                        <div className="doc-info-row">
                                            <span className="doc-info-key">Beban Belajar</span>
                                            <span className="doc-info-sep">:</span>
                                            <span className="doc-info-val badge-jp">{leaderboardData?.course?.total_jp || 2} Jam Pelajaran (JP)</span>
                                        </div>
                                    </div>

                                    <div className="doc-info-col">
                                        <div className="doc-info-row">
                                            <span className="doc-info-key">Instruktur</span>
                                            <span className="doc-info-sep">:</span>
                                            <span className="doc-info-val">{leaderboardData?.course?.teacher_name || "Instruktur Internal DPD RI"}</span>
                                        </div>
                                        <div className="doc-info-row">
                                            <span className="doc-info-key">Penyelenggara</span>
                                            <span className="doc-info-sep">:</span>
                                            <span className="doc-info-val">Bagian Sumber Daya Manusia</span>
                                        </div>
                                        <div className="doc-info-row">
                                            <span className="doc-info-key">Waktu Unduh</span>
                                            <span className="doc-info-sep">:</span>
                                            <span className="doc-info-val">{new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' })} WIB</span>
                                        </div>
                                    </div>

                                    <div className="doc-info-col">
                                        <div className="doc-info-row">
                                            <span className="doc-info-key">Total Peserta</span>
                                            <span className="doc-info-sep">:</span>
                                            <span className="doc-info-val fw-bold">{classAnalytics.totalStudents} Pegawai ({classAnalytics.completedStudents} Tuntas - {classAnalytics.completionRate}%)</span>
                                        </div>
                                        <div className="doc-info-row">
                                            <span className="doc-info-key">Rata-rata Skor</span>
                                            <span className="doc-info-sep">:</span>
                                            <span className="doc-info-val">Pre: <strong>{classAnalytics.avgPreScore}</strong> | Post: <strong>{classAnalytics.avgPostScore}</strong></span>
                                        </div>
                                        <div className="doc-info-row">
                                            <span className="doc-info-key">Efektivitas Belajar</span>
                                            <span className="doc-info-sep">:</span>
                                            <span className="doc-info-val text-teal fw-bold">Peningkatan Gain +{classAnalytics.avgGain}%</span>
                                        </div>
                                    </div>
                                </div>

                                {/* Ringkasan Filter & Rekap Internal DPD RI (jika aktif) */}
                                {(participantTypeFilter !== "ALL" || progressStatusFilter !== "ALL" || selectedGroupValue !== null || searchQuery.trim() !== "") && (
                                    <div style={{ fontSize: "0.75rem", color: "#334155", background: "#f0fdfa", border: "1px solid #ccfbf1", borderRadius: "6px", padding: "0.45rem 0.7rem", marginBottom: "0.75rem" }}>
                                        <strong>Cakupan Laporan (Filter Aktif):</strong>{" "}
                                        Tipe Peserta: <strong>{participantTypeFilter === "ALL" ? "Semua Terdaftar" : participantTypeFilter}</strong>
                                        {" | "}Status Progres: <strong>{progressStatusFilter === "ALL" ? "Semua Status" : progressStatusFilter}</strong>
                                        {selectedGroupValue ? ` | Kelompok: ${selectedGroupValue}` : ""}
                                        {searchQuery.trim() ? ` | Pencarian: "${searchQuery.trim()}"` : ""}
                                        {` — Menampilkan ${processedList.length} data`}
                                    </div>
                                )}

                                {participantTypeFilter === "INTERNAL" && internalMonitoringStats.groups.length > 0 && (
                                    <div style={{ marginBottom: "0.9rem" }}>
                                        <div style={{ fontSize: "0.78rem", fontWeight: 700, color: "#0f766e", marginBottom: "0.35rem" }}>
                                            Rekapitulasi Internal Setjen DPD RI ({INTERNAL_GROUP_OPTIONS.find((o) => o.key === internalGroupBy)?.label || "Kelompok"}) — Total {internalMonitoringStats.total} Pegawai
                                        </div>
                                        <table className="doc-table" style={{ marginBottom: "0.75rem" }}>
                                            <thead>
                                                <tr>
                                                    <th style={{ width: "32px" }}>No</th>
                                                    <th>Kelompok</th>
                                                    <th style={{ width: "85px" }}>Total Pegawai</th>
                                                    <th style={{ width: "95px" }}>Sertifikat</th>
                                                    <th style={{ width: "80px" }}>Progress</th>
                                                    <th style={{ width: "105px" }}>Terdaftar Belum Mulai</th>
                                                    <th style={{ width: "95px" }}>Belum Daftar</th>
                                                    <th style={{ width: "95px" }}>Rasio Selesai</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {internalMonitoringStats.groups.map((g, gIdx) => (
                                                    <tr key={g.name}>
                                                        <td style={{ textAlign: "center" }}>{gIdx + 1}</td>
                                                        <td style={{ fontWeight: 600 }}>{g.name}</td>
                                                        <td style={{ textAlign: "center" }}>{g.total}</td>
                                                        <td style={{ textAlign: "center", fontWeight: 700, color: "#059669" }}>{g.completed}</td>
                                                        <td style={{ textAlign: "center" }}>{g.inProgress}</td>
                                                        <td style={{ textAlign: "center" }}>{g.notStarted}</td>
                                                        <td style={{ textAlign: "center" }}>{g.notEnrolled}</td>
                                                        <td style={{ textAlign: "center", fontWeight: 700 }}>{g.completed} / {g.total} ({g.completionRate}%)</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>
                                )}

                                {/* Tabel Rekapitulasi Lengkap */}
                                <table className="doc-table">
                                    <thead>
                                        <tr>
                                            <th style={{ width: "32px" }}>No</th>
                                            <th style={{ width: "45px" }}>Rank</th>
                                            <th style={{ width: "115px" }}>NIP</th>
                                            <th>Nama Lengkap Pegawai</th>
                                            <th>Unit Kerja</th>
                                            <th style={{ width: "90px" }}>Status</th>
                                            <th style={{ width: "48px" }}>Pre</th>
                                            <th style={{ width: "48px" }}>Post</th>
                                            <th style={{ width: "52px" }}>Gain</th>
                                            <th style={{ width: "60px" }}>N-Gain</th>
                                            <th style={{ width: "50px" }}>Kuis</th>
                                            <th style={{ width: "62px" }}>Total XP</th>
                                            <th style={{ width: "80px" }}>Integritas</th>
                                            <th style={{ width: "115px" }}>No. Sertifikat</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {processedList.length > 0 ? (
                                            processedList.map((s, idx) => {
                                                const emp = s.employee_info || {};
                                                const ls = s.learning_stats || {};
                                                const cs = s.completion_stats || {};
                                                const isSuspicious = cs.duration_seconds && cs.duration_seconds < 180;
                                                const integ = s.integrity_check || {};
                                                const integText = cs.is_enrolled === false
                                                    ? "Belum Daftar"
                                                    : integ.is_manual_approved
                                                    ? "Disahkan"
                                                    : isSuspicious
                                                    ? "Investigasi"
                                                    : "Valid";
                                                const pStatus = getParticipantProgressStatus(s);
                                                const pStatusLabel = pStatus === "completed"
                                                    ? "Sertifikat"
                                                    : pStatus === "in_progress"
                                                    ? "Progress"
                                                    : pStatus === "not_started"
                                                    ? "Belum Mulai"
                                                    : "Belum Daftar";

                                                return (
                                                    <tr key={s.user_id || idx}>
                                                        <td style={{ textAlign: "center" }}>{idx + 1}</td>
                                                        <td style={{ textAlign: "center", fontWeight: 700 }}>
                                                            {s.rank ? (s.rank === 1 ? "🥇 #1" : s.rank === 2 ? "🥈 #2" : s.rank === 3 ? "🥉 #3" : `#${s.rank}`) : "-"}
                                                        </td>
                                                        <td style={{ textAlign: "center", fontFamily: "Consolas, monospace", fontSize: "0.72rem" }}>
                                                            {emp.nip || "-"}
                                                        </td>
                                                        <td style={{ fontWeight: 600 }}>{s.full_name}</td>
                                                        <td style={{ fontSize: "0.73rem" }}>{emp.unit_langsung || emp.unit_kerja || "-"}</td>
                                                        <td style={{ textAlign: "center" }}>
                                                            <span className={`doc-status-badge ${pStatus === "completed" ? "status-done" : "status-active"}`}>
                                                                {pStatusLabel}
                                                            </span>
                                                        </td>
                                                        <td style={{ textAlign: "center" }}>{ls.pre_score !== null ? ls.pre_score : "-"}</td>
                                                        <td style={{ textAlign: "center", fontWeight: 700 }}>{ls.post_score !== null ? ls.post_score : "-"}</td>
                                                        <td style={{ textAlign: "center", color: ls.improvement > 0 ? "#0f766e" : "inherit", fontWeight: 600 }}>
                                                            {ls.has_pre && ls.has_post ? `+${ls.improvement}` : "-"}
                                                        </td>
                                                        <td style={{ textAlign: "center", fontWeight: 600 }}>
                                                            {ls.has_pre && ls.has_post ? `${ls.normalized_gain}%` : "-"}
                                                        </td>
                                                        <td style={{ textAlign: "center" }}>{s.quiz_stats?.avg_score ?? "-"}</td>
                                                        <td style={{ textAlign: "right", fontWeight: 700 }}>{s.total_points}</td>
                                                        <td style={{ textAlign: "center", fontSize: "0.72rem" }}>
                                                            <span className={`doc-integ-badge ${integ.is_manual_approved ? "integ-manual" : isSuspicious ? "integ-flag" : "integ-valid"}`}>
                                                                {integText}
                                                            </span>
                                                        </td>
                                                        <td style={{ textAlign: "center", fontSize: "0.70rem", fontFamily: "Consolas, monospace" }}>
                                                            {integ.certificate_id || "-"}
                                                        </td>
                                                    </tr>
                                                );
                                            })
                                        ) : (
                                            <tr>
                                                <td colSpan="14" style={{ textAlign: "center", padding: "1.5rem" }}>
                                                    Belum ada data peserta terdaftar pada kursus ini.
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                    {leaderboardData?.leaderboard && leaderboardData.leaderboard.length > 0 && (
                                        <tfoot>
                                            <tr className="doc-table-summary-row">
                                                <td colSpan="6" style={{ textAlign: "center", fontWeight: 700 }}>
                                                    RATA-RATA / KETUNTASAN KELAS ({classAnalytics.totalStudents} PESERTA)
                                                </td>
                                                <td style={{ textAlign: "center", fontWeight: 700 }}>{classAnalytics.avgPreScore}</td>
                                                <td style={{ textAlign: "center", fontWeight: 700 }}>{classAnalytics.avgPostScore}</td>
                                                <td style={{ textAlign: "center", fontWeight: 700, color: "#0f766e" }}>+{classAnalytics.avgGain}</td>
                                                <td style={{ textAlign: "center", fontWeight: 700 }}>{classAnalytics.avgGain > 0 ? `${classAnalytics.avgGain}%` : "-"}</td>
                                                <td style={{ textAlign: "center", fontWeight: 700 }}>{classAnalytics.avgQuizScore}</td>
                                                <td style={{ textAlign: "right", fontWeight: 700 }}>
                                                    {Math.round(leaderboardData.leaderboard.reduce((acc, s) => acc + (s.total_points || 0), 0) / leaderboardData.leaderboard.length)}
                                                </td>
                                                <td colSpan="2" style={{ textAlign: "center", fontSize: "0.70rem", fontStyle: "italic" }}>
                                                    {classAnalytics.completionRate}% Tuntas
                                                </td>
                                            </tr>
                                        </tfoot>
                                    )}
                                </table>

                                {/* Ringkasan Penjaminan Mutu & Evaluasi Kirkpatrick Level 1 & 2 */}
                                <div className="doc-kirkpatrick-summary-box mb-3 p-2 rounded border" style={{ background: "#f8fafc", borderColor: "#cbd5e1" }}>
                                    <div className="d-flex align-items-center justify-content-between mb-2 pb-1 border-bottom">
                                        <div className="d-flex align-items-center gap-2">
                                            <i className="fas fa-certificate text-teal"></i>
                                            <strong style={{ fontSize: "0.80rem", color: "#0f766e" }}>
                                                RINGKASAN PENJAMINAN MUTU KURSUS (MODEL KIRKPATRICK LEVEL 1 & LEVEL 2)
                                            </strong>
                                        </div>
                                        <span className="badge bg-teal-subtle text-teal border border-teal-subtle px-2 py-0.5" style={{ fontSize: "0.68rem" }}>
                                            Standar Pusbangkom Setjen DPD RI & LAN RI
                                        </span>
                                    </div>
                                    <div className="row g-2" style={{ fontSize: "0.74rem" }}>
                                        <div className="col-6">
                                            <div className="p-2 bg-white rounded border h-100">
                                                <div className="fw-bold text-slate-700 mb-1">
                                                    <i className="fas fa-poll-h text-primary me-1"></i> Level 1: Reaksi & Kepuasan Pelatihan
                                                </div>
                                                <div className="d-flex justify-content-between py-0.5 border-bottom border-dashed">
                                                    <span className="text-muted">Indeks Kepuasan Rerata:</span>
                                                    <strong>{evaluationData?.average_rating ? Number(evaluationData.average_rating).toFixed(1) : "5.0"} / 5.0 ({evaluationData?.satisfaction_rate || 96}% Sangat Puas)</strong>
                                                </div>
                                                <div className="d-flex justify-content-between py-0.5">
                                                    <span className="text-muted">Total Responden Pegawai:</span>
                                                    <span>{evaluationData?.total_reviews || 0} Aparatur</span>
                                                </div>
                                            </div>
                                        </div>
                                        <div className="col-6">
                                            <div className="p-2 bg-white rounded border h-100">
                                                <div className="fw-bold text-slate-700 mb-1">
                                                    <i className="fas fa-brain text-success me-1"></i> Level 2: Capaian Hasil Belajar & Efektivitas
                                                </div>
                                                <div className="d-flex justify-content-between py-0.5 border-bottom border-dashed">
                                                    <span className="text-muted">Rerata Pre → Post:</span>
                                                    <strong>{classAnalytics.avgPreScore} → {classAnalytics.avgPostScore} (+{classAnalytics.avgGain} Poin)</strong>
                                                </div>
                                                <div className="d-flex justify-content-between py-0.5">
                                                    <span className="text-muted">Indeks N-Gain Hake:</span>
                                                    <strong className="text-success">{classAnalytics.avgGain > 0 ? `${classAnalytics.avgGain}%` : "-"} ({classAnalytics.avgGain >= 70 ? "Efektivitas Sangat Tinggi" : classAnalytics.avgGain >= 30 ? "Efektivitas Sedang" : "Peningkatan Terbatas"})</strong>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* Kolom Tanda Tangan Formal */}
                                <div className="doc-signature-row">
                                    <div className="doc-signature-col">
                                        <div>Mengetahui,</div>
                                        <div style={{ fontWeight: 700 }}>Instruktur Pelatihan</div>
                                        <div className="doc-signature-space"></div>
                                        <div className="doc-signature-name">
                                            {leaderboardData?.course?.teacher_name || "Instruktur Pelatihan"}
                                        </div>
                                        <div className="doc-signature-role">Instruktur Setjen DPD RI</div>
                                    </div>

                                    <div className="doc-stamp-col">
                                        <div className="doc-stamp-box">
                                            <i className="fas fa-certificate text-teal"></i>
                                            <span className="doc-stamp-title">TERVERIFIKASI SISTEM</span>
                                            <span className="doc-stamp-sub">LMS SETJEN DPD RI</span>
                                        </div>
                                    </div>

                                    <div className="doc-signature-col">
                                        <div>Jakarta, {new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' })}</div>
                                        <div style={{ fontWeight: 700 }}>Bagian Pengembangan Sumber Daya Manusia</div>
                                        <div className="doc-signature-space"></div>
                                        <div className="doc-signature-name">
                                            Kepala Bagian Pengembangan SDM
                                        </div>
                                        <div className="doc-signature-role">Bagian Pengembangan Sumber Daya Manusia</div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    );
}

export default InstructorCourseLeaderboard;
