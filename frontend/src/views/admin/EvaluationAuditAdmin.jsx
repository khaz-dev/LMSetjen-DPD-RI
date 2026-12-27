import React, { useState, useEffect, useCallback, useRef } from "react";
import { useSearchParams } from "react-router-dom";
import AdminHeader from "../partials/AdminHeader";
import Footer from "../partials/Footer";
import CourseEvaluationReportsTab from "./AdminReportsTabs/CourseEvaluationReportsTab";
import ASNCompetencyAuditTab from "./AdminReportsTabs/ASNCompetencyAuditTab";
import CorpuExecutiveDashboard from "../../components/Corpu/CorpuExecutiveDashboard";
import CorpuMaturityTab from "../../components/Corpu/CorpuMaturityTab";
import CorpuLearningCalendarPanel from "../../components/Corpu/CorpuLearningCalendarPanel";
import CorpuCourseGapsTab from "../../components/Corpu/CorpuCourseGapsTab";
import apiInstance from "../../utils/axios";
import { moment } from "../../utils/dayjs";
import "./ReportsAdmin.css";

const resolveEvaluationTab = (tabParam) => {
    if (!tabParam) return "course-evaluations";
    const t = String(tabParam).toLowerCase().trim();
    if (
        t === "asn-audit" ||
        t === "asn" ||
        t === "audit-asn" ||
        t === "audit" ||
        t === "kompetensi-asn" ||
        t === "kompetensi" ||
        t === "20jp"
    ) {
        return "asn-audit";
    }
    if (
        t === "corpu-analytics" ||
        t === "corpu-audit" ||
        t === "executive" ||
        t === "audit-trail" ||
        t === "corpu"
    ) {
        return "corpu-analytics";
    }
    if (
        t === "corpu-maturity" ||
        t === "maturity" ||
        t === "maturitas" ||
        t === "7pilar"
    ) {
        return "corpu-maturity";
    }
    if (
        t === "learning-calendar" ||
        t === "calendar" ||
        t === "kalender" ||
        t === "kurikulum"
    ) {
        return "learning-calendar";
    }
    if (
        t === "course-gaps" ||
        t === "gaps" ||
        t === "gap-kursus" ||
        t === "usulan-kursus"
    ) {
        return "course-gaps";
    }
    return "course-evaluations";
};

/**
 * Pusat Evaluasi Mutu Pembelajaran & Audit Kompetensi ASN (20 JP/Tahun)
 */
function EvaluationAuditAdmin() {
    const [searchParams, setSearchParams] = useSearchParams();

    const [activeTab, setActiveTab] = useState(() =>
        resolveEvaluationTab(searchParams.get("tab"))
    );
    const [refreshTrigger, setRefreshTrigger] = useState(0);
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [lastSyncTime, setLastSyncTime] = useState(new Date());
    const [coursesTotal, setCoursesTotal] = useState(0);
    const [statsLoading, setStatsLoading] = useState(true);
    const tabsNavRef = useRef(null);
    const [canScrollLeft, setCanScrollLeft] = useState(false);
    const [canScrollRight, setCanScrollRight] = useState(false);

    const updateTabScrollIndicators = useCallback(() => {
        const el = tabsNavRef.current;
        if (!el) return;
        setCanScrollLeft(el.scrollLeft > 4);
        setCanScrollRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
    }, []);

    useEffect(() => {
        updateTabScrollIndicators();
        window.addEventListener("resize", updateTabScrollIndicators);
        return () => window.removeEventListener("resize", updateTabScrollIndicators);
    }, [updateTabScrollIndicators, activeTab]);

    useEffect(() => {
        const rawTab = searchParams.get("tab");
        const resolved = resolveEvaluationTab(rawTab);
        setActiveTab((prev) => (prev !== resolved ? resolved : prev));
        if (!rawTab) {
            setSearchParams({ tab: resolved }, { replace: true });
        }
    }, [searchParams, setSearchParams]);

    const fetchSummaryStats = useCallback(async () => {
        try {
            setIsRefreshing(true);
            const res = await apiInstance.get("/admin/course-evaluations-summary/");
            const total =
                res.data?.stats?.total_courses ??
                (Array.isArray(res.data?.results) ? res.data.results.length : 0);
            setCoursesTotal(total);
            setLastSyncTime(new Date());
        } catch (err) {
            console.error("Error fetching evaluation summary:", err);
        } finally {
            setStatsLoading(false);
            setIsRefreshing(false);
        }
    }, []);

    useEffect(() => {
        fetchSummaryStats();
    }, [fetchSummaryStats, refreshTrigger]);

    const handleTabSelect = (tabId) => {
        const validId = resolveEvaluationTab(tabId);
        setActiveTab(validId);
        setSearchParams({ tab: validId }, { replace: true });
    };

    const handleManualRefresh = () => {
        setRefreshTrigger((prev) => prev + 1);
        setLastSyncTime(new Date());
    };

    const handleMutationSuccess = useCallback(() => {
        fetchSummaryStats();
    }, [fetchSummaryStats]);

    const tabs = [
        {
            id: "course-evaluations",
            label: "Evaluasi Kursus",
            icon: "fas fa-chart-line",
            badge: statsLoading ? null : (
                <span className="tab-badge tab-badge-neutral">
                    {coursesTotal > 0 ? `${coursesTotal} Kursus` : "Semua"}
                </span>
            ),
            description:
                "Evaluasi mutu pembelajaran, rekapitulasi capaian ujian & JP, serta monitoring peserta per kursus Setjen DPD RI",
            component: (
                <CourseEvaluationReportsTab
                    refreshTrigger={refreshTrigger}
                    onMutationSuccess={handleMutationSuccess}
                />
            ),
        },
        {
            id: "asn-audit",
            label: "Audit Kompetensi ASN (20 JP)",
            icon: "fas fa-award",
            badge: (
                <span
                    className="tab-badge"
                    style={{
                        backgroundColor: "rgba(13, 148, 136, 0.15)",
                        color: "#0d9488",
                        border: "1px solid rgba(13, 148, 136, 0.3)",
                    }}
                >
                    Target 20 JP
                </span>
            ),
            description:
                "Audit kepatuhan pengembangan kompetensi tahunan pegawai internal Setjen DPD RI (minimal 20 JP per tahun sesuai UU No. 20/2023 Pasal 49 & Peraturan LAN RI)",
            component: <ASNCompetencyAuditTab refreshTrigger={refreshTrigger} />,
        },
        {
            id: "corpu-analytics",
            label: "Analitik Eksekutif & Audit Trail",
            icon: "fas fa-chart-pie",
            badge: (
                <span
                    className="tab-badge"
                    style={{
                        backgroundColor: "rgba(59, 130, 246, 0.12)",
                        color: "#1d4ed8",
                        border: "1px solid rgba(59, 130, 246, 0.28)",
                    }}
                >
                    Corpu
                </span>
            ),
            description:
                "Dashboard eksekutif kepatuhan 20 JP, IKK, Kirkpatrick L1–L4, serapan anggaran HCDP, serta Audit Trail tata kelola ASN Corpu",
            component: <CorpuExecutiveDashboard refreshTrigger={refreshTrigger} />,
        },
        {
            id: "corpu-maturity",
            label: "Maturitas Corpu (7 Pilar)",
            icon: "fas fa-shield-alt",
            badge: (
                <span
                    className="tab-badge"
                    style={{
                        backgroundColor: "rgba(16, 185, 129, 0.14)",
                        color: "#047857",
                        border: "1px solid rgba(16, 185, 129, 0.3)",
                    }}
                >
                    7 Pilar
                </span>
            ),
            description:
                "Audit kesiapan & skor maturitas 7 Pilar ASN Corporate University secara real-time beserta deteksi otomatis gap program HCDP",
            component: <CorpuMaturityTab refreshTrigger={refreshTrigger} />,
        },
        {
            id: "learning-calendar",
            label: "Kalender & Kurikulum Wajib",
            icon: "fas fa-calendar-alt",
            badge: (
                <span
                    className="tab-badge"
                    style={{
                        backgroundColor: "rgba(139, 92, 246, 0.14)",
                        color: "#6d28d9",
                        border: "1px solid rgba(139, 92, 246, 0.3)",
                    }}
                >
                    Corpu
                </span>
            ),
            description:
                "Pengelolaan Kalender Pembelajaran HCDP (Triwulan I–IV) dan CRUD Paket Kurikulum Wajib & Learning Path Onboarding ASN",
            component: <CorpuLearningCalendarPanel canManage={true} isAdminView={true} />,
        },
        {
            id: "course-gaps",
            label: "Kebutuhan & Gap Kursus",
            icon: "fas fa-lightbulb",
            badge: (
                <span
                    className="tab-badge"
                    style={{
                        backgroundColor: "rgba(245, 158, 11, 0.16)",
                        color: "#b45309",
                        border: "1px solid rgba(245, 158, 11, 0.35)",
                    }}
                >
                    Prioritas
                </span>
            ),
            description:
                "Daftar prioritas kursus LMS yang perlu dibuat dari gabungan Gap HCDP, IDP Pegawai, Usulan Peserta (Feedback), serta Pencarian & Manta AI",
            component: <CorpuCourseGapsTab refreshTrigger={refreshTrigger} />,
        },
    ];

    const currentTabObj = tabs.find((t) => t.id === activeTab) || tabs[0];

    return (
        <div className="admin-page-wrapper">
            <AdminHeader />

            <main className="admin-dashboard-container">
                <div className="container-fluid px-3 px-xl-4 footer-container">
                    <div className="reports-container">
                        {/* Compact Executive Page Header */}
                        <div className="reports-page-header mb-3">
                            <div className="header-left">
                                <div className="header-meta-pill mb-1">
                                    <i className="fas fa-award text-teal me-1"></i>
                                    <span>LMS Setjen DPD RI &bull; Evaluasi Pembelajaran & Kepatuhan Diklat</span>
                                </div>
                                <h1 className="reports-page-title">
                                    <i className="fas fa-chart-line text-teal me-2"></i>
                                    Evaluasi & Audit Kompetensi (20 JP)
                                </h1>
                                <p className="reports-page-subtitle">
                                    Pemantauan mutu kursus, hasil evaluasi peserta, dan audit capaian minimal 20 JP tahunan pegawai Setjen DPD RI
                                </p>
                            </div>

                            <div className="header-right">
                                <div className="live-status-pill">
                                    <span className="live-dot bg-success"></span>
                                    <div className="status-texts">
                                        <span className="status-label">
                                            {coursesTotal > 0 ? `${coursesTotal} Kursus Terpantau` : "Data Terhubung"}
                                        </span>
                                        <span className="status-time">
                                            Diperbarui: {moment(lastSyncTime).format("HH:mm:ss WIB")}
                                        </span>
                                    </div>
                                </div>

                                <button
                                    type="button"
                                    className="btn btn-sm btn-outline-teal header-refresh-btn"
                                    onClick={handleManualRefresh}
                                    disabled={isRefreshing}
                                    title="Segarkan data evaluasi & audit"
                                >
                                    <i className={`fas fa-sync-alt me-1 ${isRefreshing ? "fa-spin" : ""}`}></i>
                                    <span>{isRefreshing ? "Menyinkronkan..." : "Segarkan"}</span>
                                </button>
                            </div>
                        </div>

                        {/* Modern Compact Tab Bar */}
                        <div className="reports-tabs-wrapper">
                            <div className="position-relative d-flex align-items-center bg-light border-bottom">
                                {canScrollLeft && (
                                    <button
                                        type="button"
                                        aria-label="Geser tab ke kiri"
                                        className="btn btn-light btn-sm border shadow-sm position-absolute start-0 z-3 ms-1 d-inline-flex align-items-center justify-content-center"
                                        style={{ width: "28px", height: "28px", borderRadius: "50%" }}
                                        onClick={() => tabsNavRef.current?.scrollBy({ left: -220, behavior: "smooth" })}
                                    >
                                        <i className="fas fa-chevron-left" style={{ fontSize: "0.75rem" }} />
                                    </button>
                                )}
                                <div
                                    ref={tabsNavRef}
                                    onScroll={updateTabScrollIndicators}
                                    className="reports-tabs-navigation w-100"
                                    style={{
                                        paddingLeft: canScrollLeft ? "2.25rem" : undefined,
                                        paddingRight: canScrollRight ? "2.75rem" : undefined,
                                    }}
                                    role="tablist"
                                >
                                    {tabs.map((tab) => (
                                        <button
                                            key={tab.id}
                                            type="button"
                                            role="tab"
                                            aria-selected={activeTab === tab.id}
                                            className={`reports-tab-button ${activeTab === tab.id ? "active" : ""}`}
                                            onClick={() => handleTabSelect(tab.id)}
                                        >
                                            <span className="reports-tab-icon">
                                                <i className={tab.icon}></i>
                                            </span>
                                            <span className="reports-tab-label">{tab.label}</span>
                                            {tab.badge}
                                        </button>
                                    ))}
                                </div>
                                {canScrollRight && (
                                    <button
                                        type="button"
                                        aria-label="Lihat tab lainnya di kanan"
                                        title="Masih ada tab lain di sebelah kanan — klik untuk geser"
                                        className="btn btn-primary btn-sm shadow-sm position-absolute end-0 z-3 me-1 d-inline-flex align-items-center justify-content-center gap-1"
                                        style={{ height: "28px", borderRadius: "999px", padding: "0 0.55rem", fontSize: "0.72rem" }}
                                        onClick={() => tabsNavRef.current?.scrollBy({ left: 240, behavior: "smooth" })}
                                    >
                                        <span className="d-none d-sm-inline">Tab lain</span>
                                        <i className="fas fa-chevron-right" style={{ fontSize: "0.72rem" }} />
                                    </button>
                                )}
                            </div>

                            {/* Active Tab Sub-Bar / Context */}
                            <div className="reports-tab-context-bar">
                                <i className={`${currentTabObj.icon} text-teal me-2`}></i>
                                <span className="context-desc">{currentTabObj.description}</span>
                            </div>

                            {/* Tab Content Panels */}
                            <div className="reports-tabs-content">
                                {tabs.map((tab) => (
                                    <div
                                        key={tab.id}
                                        className={`reports-tab-pane ${activeTab === tab.id ? "active" : ""}`}
                                    >
                                        {tab.component}
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </main>
            <Footer />
        </div>
    );
}

export default React.memo(EvaluationAuditAdmin);
