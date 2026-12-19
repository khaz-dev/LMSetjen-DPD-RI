import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Link } from "react-router-dom";

import Sidebar from "./Partials/Sidebar";
import Header from "./Partials/Header";
import BaseHeader from "../partials/BaseHeader";
import Footer from "../partials/Footer";
import CourseCard from "../../components/CourseCard";
import EmptyState from "../../components/EmptyState";

import useAxios from "../../utils/useAxios";
import UserData from "../plugin/UserData";
import Toast from "../plugin/Toast";
import { getActualCourseStatus } from "../../utils/courseUtils";
import { useInstructorSidebarCollapse } from "./Partials/useInstructorSidebarCollapse";
import { usePageCache } from "../../utils/usePageCache";
import "./Courses.css";

function Courses() {
    const isCollapsed = useInstructorSidebarCollapse();
    const [searchQuery, setSearchQuery] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [selectedStatus, setSelectedStatus] = useState("all");
    const [selectedLevel, setSelectedLevel] = useState("all");
    const [sortBy, setSortBy] = useState("newest");
    const [currentPage, setCurrentPage] = useState(1);
    const pageSize = 12;
    const [isRefreshing, setIsRefreshing] = useState(false);

    useEffect(() => {
        const timer = setTimeout(() => {
            const trimmed = searchQuery.trim();
            if (trimmed !== debouncedSearch) {
                setCurrentPage(1);
                setDebouncedSearch(trimmed);
            }
        }, 300);
        return () => clearTimeout(timer);
    }, [searchQuery, debouncedSearch]);

    // View mode: 'grid' or 'list', persisted in localStorage
    const [viewMode, setViewMode] = useState(() => {
        return localStorage.getItem("instructorCoursesViewMode") || "grid";
    });

    const handleViewModeChange = (mode) => {
        setViewMode(mode);
        localStorage.setItem("instructorCoursesViewMode", mode);
    };

    // Fetch courses data for instructor (server-side paginated & filtered)
    const fetchCoursesData = useCallback(async () => {
        const teacherId = UserData()?.teacher_id;
        if (!teacherId) {
            return { results: [], count: 0, summary: null };
        }

        const params = new URLSearchParams({
            view: "dashboard",
            page: String(currentPage),
            page_size: String(pageSize),
            sort: sortBy,
        });
        if (debouncedSearch) params.set("search", debouncedSearch);
        if (selectedStatus !== "all") params.set("status", selectedStatus);
        if (selectedLevel !== "all") params.set("level", selectedLevel);

        const response = await useAxios.get(`teacher/course-lists/${teacherId}/?${params.toString()}`);

        if (Array.isArray(response.data)) {
            return { results: response.data, count: response.data.length, summary: null };
        }
        return {
            results: response.data?.results || [],
            count: response.data?.count ?? (response.data?.results?.length || 0),
            summary: response.data?.summary || null,
        };
    }, [currentPage, pageSize, debouncedSearch, selectedStatus, selectedLevel, sortBy]);

    const cacheKey = `instructor-courses:p${currentPage}:s${debouncedSearch}:st${selectedStatus}:lv${selectedLevel}:so${sortBy}`;

    // Page cache hook
    const { data: rawPayload, loading, refetch } = usePageCache(
        cacheKey,
        fetchCoursesData,
        { showLoadingOnStale: false }
    );

    const courses = useMemo(
        () => (Array.isArray(rawPayload) ? rawPayload : (Array.isArray(rawPayload?.results) ? rawPayload.results : [])),
        [rawPayload]
    );
    const totalCount = Array.isArray(rawPayload) ? rawPayload.length : (rawPayload?.count ?? courses.length);
    const serverSummary = !Array.isArray(rawPayload) ? rawPayload?.summary : null;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));

    // Refresh handler
    const handleRefresh = async () => {
        setIsRefreshing(true);
        try {
            await refetch(false);
            Toast().fire({
                icon: "success",
                title: "Daftar kursus berhasil diperbarui",
            });
        } catch (err) {
            console.error("Error refreshing courses:", err);
            Toast().fire({
                icon: "error",
                title: "Gagal memperbarui kursus",
            });
        } finally {
            setIsRefreshing(false);
        }
    };

    // KPI Metrics calculation with Monev support (prefer server-side SQL summary when paginated)
    const metrics = useMemo(() => {
        if (serverSummary) {
            return serverSummary;
        }

        const total = courses.length;
        if (total === 0) {
            return {
                totalCourses: 0,
                publishedCourses: 0,
                draftCourses: 0,
                totalStudents: 0,
                avgCompletionRate: 0,
                totalPendingIntegrity: 0,
            };
        }

        const publishedList = courses.filter((c) => {
            const status = getActualCourseStatus(c);
            return status.status === "Published" || c.is_published_version === true;
        });

        const published = publishedList.length;

        const draft = courses.filter((c) => {
            const status = getActualCourseStatus(c);
            return status.status === "Draft" || status.status === "Review" || status.status === "Rejected";
        }).length;

        let totalGraduated = 0;
        let totalPublishedStudents = 0;
        let totalPendingIntegrity = 0;

        publishedList.forEach((c) => {
            if (Array.isArray(c.students)) {
                totalPublishedStudents += c.students.length;
                totalGraduated += c.students.filter(s =>
                    Boolean(s.certificate) ||
                    s.completion_percentage === 100 ||
                    (s.completion_metrics && s.completion_metrics.completed)
                ).length;
                totalPendingIntegrity += c.students.filter(s => s.integrity_status === 'pending_review').length;
            } else {
                totalPublishedStudents += (typeof c.students === "number" ? c.students : (c.students_count || 0));
                totalGraduated += (c.graduated_count || 0);
                totalPendingIntegrity += (c.pending_integrity_count || 0);
            }
        });

        const avgCompletionRate = totalPublishedStudents > 0
            ? Math.round((totalGraduated / totalPublishedStudents) * 100)
            : 0;

        const totalStudents = courses.reduce((acc, c) => {
            const count = Array.isArray(c.students)
                ? c.students.length
                : (typeof c.students === "number" ? c.students : (c.students_count || 0));
            return acc + count;
        }, 0);

        return {
            totalCourses: total,
            publishedCourses: published,
            draftCourses: draft,
            totalStudents: totalStudents,
            avgCompletionRate: avgCompletionRate,
            totalPendingIntegrity: totalPendingIntegrity,
        };
    }, [courses, serverSummary]);

    // Filter and Sort Courses
    const filteredCourses = useMemo(() => {
        let result = [...courses];

        // Search Query (title, category, or level)
        if (searchQuery.trim() !== "") {
            const query = searchQuery.toLowerCase().trim();
            result = result.filter((course) => {
                const titleMatch = (course.title || "").toLowerCase().includes(query);
                const catMatch = (course.category?.title || "").toLowerCase().includes(query);
                const levelMatch = (course.level || "").toLowerCase().includes(query);
                return titleMatch || catMatch || levelMatch;
            });
        }

        // Status Filter
        if (selectedStatus !== "all") {
            result = result.filter((course) => {
                const actualStatus = getActualCourseStatus(course).status;
                if (selectedStatus === "Published") {
                    return actualStatus === "Published" || course.is_published_version === true;
                }
                if (selectedStatus === "Draft") {
                    return actualStatus === "Draft";
                }
                if (selectedStatus === "Review") {
                    return actualStatus === "Review";
                }
                if (selectedStatus === "Rejected") {
                    return actualStatus === "Rejected";
                }
                return true;
            });
        }

        // Level Filter
        if (selectedLevel !== "all") {
            result = result.filter((course) => {
                return (course.level || "").toLowerCase() === selectedLevel.toLowerCase();
            });
        }

        // Sorting
        result.sort((a, b) => {
            if (sortBy === "newest") {
                return new Date(b.date || 0) - new Date(a.date || 0);
            }
            if (sortBy === "oldest") {
                return new Date(a.date || 0) - new Date(b.date || 0);
            }
            if (sortBy === "students_desc") {
                const bCount = b.students_count ?? (Array.isArray(b.students) ? b.students.length : (b.students || 0));
                const aCount = a.students_count ?? (Array.isArray(a.students) ? a.students.length : (a.students || 0));
                return bCount - aCount;
            }
            if (sortBy === "title_asc") {
                return (a.title || "").localeCompare(b.title || "");
            }
            if (sortBy === "title_desc") {
                return (b.title || "").localeCompare(a.title || "");
            }
            return 0;
        });

        return result;
    }, [courses, searchQuery, selectedStatus, selectedLevel, sortBy]);

    // Reset filters
    const handleResetFilters = () => {
        setSearchQuery("");
        setDebouncedSearch("");
        setSelectedStatus("all");
        setSelectedLevel("all");
        setSortBy("newest");
        setCurrentPage(1);
    };

    const isFilterActive = searchQuery.trim() !== "" || selectedStatus !== "all" || selectedLevel !== "all" || sortBy !== "newest";

    return (
        <>
            <BaseHeader />

            <section className="courses-container courses-main-section">
                <div className="container">
                    <Header />
                    <div className="row courses-sidebar-content-row">
                        <Sidebar />
                        <div className={`col-lg-9 col-md-8 col-12 ${isCollapsed ? "sidebar-collapsed-adapted" : ""}`}>
                            {loading ? (
                                <div className="courses-spinner-wrapper">
                                    <div className="courses-spinner-center">
                                        <div className="spinner-border text-teal courses-spinner" role="status">
                                            <span className="visually-hidden">Memuat...</span>
                                        </div>
                                        <p className="mt-3 text-muted">Memuat Daftar Kursus...</p>
                                    </div>
                                </div>
                            ) : (
                                <>
                                    {/* 1. Header Card (Compact & Modern) */}
                                    <div className="courses-header-card">
                                        <div className="d-flex justify-content-between align-items-center flex-wrap gap-2">
                                            <div className="courses-header-meta">
                                                <div className="d-flex align-items-center gap-2 mb-1 flex-wrap">
                                                    <h2 className="courses-title mb-0">
                                                        <i className="fas fa-graduation-cap text-teal me-2"></i>
                                                        Kursus Saya
                                                    </h2>
                                                    <span className="courses-counter-pill">
                                                        <i className="fas fa-book-open me-1"></i>
                                                        <span>{courses.length} Kursus</span>
                                                    </span>
                                                </div>
                                                <p className="courses-subtitle mb-0">
                                                    Kelola, pantau, dan publikasikan program pelatihan Anda di LMSetjen DPD RI
                                                </p>
                                            </div>

                                            <div className="d-flex align-items-center gap-2 flex-wrap">
                                                <button
                                                    type="button"
                                                    className="btn btn-sm btn-outline-teal"
                                                    onClick={handleRefresh}
                                                    disabled={isRefreshing}
                                                    title="Segarkan daftar kursus"
                                                >
                                                    <i className={`fas fa-sync-alt me-1 ${isRefreshing ? "fa-spin" : ""}`}></i>
                                                    Segarkan
                                                </button>

                                                <Link
                                                    to="/instructor/create-course/"
                                                    className="btn btn-sm btn-teal"
                                                    title="Buat kursus baru"
                                                >
                                                    <i className="fas fa-plus me-1"></i>
                                                    Kursus Baru
                                                </Link>
                                            </div>
                                        </div>
                                    </div>

                                    {/* 2. KPI Metrics Strip (Compact 4-Card Grid) */}
                                    <div className="courses-metrics-grid">
                                        <div className="course-metric-card">
                                            <div className="metric-icon-box bg-teal-subtle text-teal">
                                                <i className="fas fa-book-open"></i>
                                            </div>
                                            <div className="metric-content">
                                                <span className="metric-value">{metrics.totalCourses}</span>
                                                <span className="metric-label">Total Kursus</span>
                                            </div>
                                            <span className="metric-badge bg-light text-muted">Semua status</span>
                                        </div>

                                        <div className="course-metric-card">
                                            <div className="metric-icon-box bg-emerald-subtle text-emerald">
                                                <i className="fas fa-check-circle"></i>
                                            </div>
                                            <div className="metric-content">
                                                <span className="metric-value">{metrics.publishedCourses}</span>
                                                <span className="metric-label">Terbit & Aktif</span>
                                            </div>
                                            <span className="metric-badge bg-emerald-subtle text-emerald" title={`Rata-rata kelulusan kursus terbit: ${metrics.avgCompletionRate}%`}>
                                                <i className="fas fa-chart-line me-1"></i>
                                                Monev Aktif ({metrics.avgCompletionRate}% Lulus)
                                            </span>
                                        </div>

                                        <div className="course-metric-card">
                                            <div className="metric-icon-box bg-amber-subtle text-amber">
                                                <i className="fas fa-edit"></i>
                                            </div>
                                            <div className="metric-content">
                                                <span className="metric-value">{metrics.draftCourses}</span>
                                                <span className="metric-label">Draf & Review</span>
                                            </div>
                                            <span className="metric-badge bg-amber-subtle text-amber">Perlu Tindakan</span>
                                        </div>

                                        <div className="course-metric-card">
                                            <div className="metric-icon-box bg-purple-subtle text-purple">
                                                <i className="fas fa-user-graduate"></i>
                                            </div>
                                            <div className="metric-content">
                                                <span className="metric-value">{metrics.totalStudents}</span>
                                                <span className="metric-label">Total Peserta</span>
                                            </div>
                                            <span className="metric-badge bg-purple-subtle text-purple">Peserta Terdaftar</span>
                                        </div>
                                    </div>

                                    {/* 2 Monev Informative Banner for Published Courses */}
                                    {metrics.publishedCourses > 0 && (
                                        <div className="courses-monev-info-banner">
                                            <div className="d-flex align-items-center justify-content-between flex-wrap gap-2">
                                                <div className="d-flex align-items-center gap-2">
                                                    <div className="monev-info-icon-box">
                                                        <i className="fas fa-chart-line text-teal"></i>
                                                    </div>
                                                    <div>
                                                        <div className="monev-info-title">
                                                            <strong>Monitoring &amp; Evaluasi Kursus Terbit</strong>
                                                            <span className="badge bg-teal-subtle text-teal ms-2">Monev Instruktur</span>
                                                        </div>
                                                        <div className="monev-info-desc">
                                                            Pantau efektivitas pembelajaran Pre &rarr; Post-Test, ranking kompetensi peserta, verifikasi integritas ujian, dan unduh laporan resmi.
                                                        </div>
                                                    </div>
                                                </div>
                                                {metrics.totalPendingIntegrity > 0 && (
                                                    <span className="badge bg-warning-subtle text-amber-800 border border-warning px-2 py-1">
                                                        <i className="fas fa-triangle-exclamation me-1"></i>
                                                        {metrics.totalPendingIntegrity} Ujian Menunggu Verifikasi
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                    )}

                                    {/* 3. Integrated Compact Control Toolbar (Filter & Search) */}
                                    <div className="courses-control-bar">
                                        <div className="d-flex align-items-center flex-wrap gap-2 w-100">
                                            {/* Search Input */}
                                            <div className="courses-search-wrapper flex-grow-1">
                                                <i className="fas fa-search search-icon"></i>
                                                <input
                                                    type="text"
                                                    className="form-control courses-search-input"
                                                    placeholder="Cari judul kursus atau kategori..."
                                                    value={searchQuery}
                                                    onChange={(e) => setSearchQuery(e.target.value)}
                                                />
                                                {searchQuery && (
                                                    <button
                                                        type="button"
                                                        className="search-clear-btn"
                                                        onClick={() => setSearchQuery("")}
                                                        title="Hapus pencarian"
                                                    >
                                                        <i className="fas fa-times"></i>
                                                    </button>
                                                )}
                                            </div>

                                            {/* Filter: Status */}
                                            <div className="courses-filter-item">
                                                <select
                                                    className="form-select courses-select"
                                                    value={selectedStatus}
                                                    onChange={(e) => { setCurrentPage(1); setSelectedStatus(e.target.value); }}
                                                    title="Filter berdasarkan status"
                                                >
                                                    <option value="all">Semua Status ({metrics.totalCourses})</option>
                                                    <option value="Published">Dipublikasikan — Monev Aktif ({metrics.publishedCourses})</option>
                                                    <option value="Draft">Draf ({metrics.draftCourses})</option>
                                                    <option value="Review">Menunggu Review</option>
                                                    <option value="Rejected">Ditolak</option>
                                                </select>
                                            </div>

                                            {/* Filter: Level */}
                                            <div className="courses-filter-item">
                                                <select
                                                    className="form-select courses-select"
                                                    value={selectedLevel}
                                                    onChange={(e) => { setCurrentPage(1); setSelectedLevel(e.target.value); }}
                                                    title="Filter berdasarkan level"
                                                >
                                                    <option value="all">Semua Level</option>
                                                    <option value="Beginner">Pemula</option>
                                                    <option value="Intermediate">Menengah</option>
                                                    <option value="Advanced">Lanjutan</option>
                                                </select>
                                            </div>

                                            {/* Sort By */}
                                            <div className="courses-filter-item">
                                                <select
                                                    className="form-select courses-select"
                                                    value={sortBy}
                                                    onChange={(e) => { setCurrentPage(1); setSortBy(e.target.value); }}
                                                    title="Urutkan kursus"
                                                >
                                                    <option value="newest">Terbaru</option>
                                                    <option value="oldest">Terlama</option>
                                                    <option value="students_desc">Peserta Terbanyak</option>
                                                    <option value="title_asc">Judul (A-Z)</option>
                                                    <option value="title_desc">Judul (Z-A)</option>
                                                </select>
                                            </div>

                                            {/* View Mode Switcher: Grid vs List */}
                                            <div className="courses-view-toggle">
                                                <button
                                                    type="button"
                                                    className={`view-toggle-btn ${viewMode === "grid" ? "active" : ""}`}
                                                    onClick={() => handleViewModeChange("grid")}
                                                    title="Tampilan Grid (Kartu)"
                                                >
                                                    <i className="fas fa-th-large"></i>
                                                </button>
                                                <button
                                                    type="button"
                                                    className={`view-toggle-btn ${viewMode === "list" ? "active" : ""}`}
                                                    onClick={() => handleViewModeChange("list")}
                                                    title="Tampilan List (Baris Kompak)"
                                                >
                                                    <i className="fas fa-list"></i>
                                                </button>
                                            </div>
                                        </div>

                                        {/* Active Filters Status Bar */}
                                        {isFilterActive && (
                                            <div className="courses-active-filters-bar mt-2 pt-2 border-top d-flex align-items-center justify-content-between flex-wrap gap-2">
                                                <div className="d-flex align-items-center gap-1 flex-wrap">
                                                    <span className="active-filters-label text-muted">
                                                        <i className="fas fa-filter me-1"></i>Filter Aktif:
                                                    </span>

                                                    {searchQuery.trim() !== "" && (
                                                        <span className="filter-chip">
                                                            Kata Kunci: &ldquo;{searchQuery}&rdquo;
                                                            <i className="fas fa-times ms-1" onClick={() => setSearchQuery("")}></i>
                                                        </span>
                                                    )}

                                                    {selectedStatus !== "all" && (
                                                        <span className="filter-chip">
                                                            Status: {selectedStatus}
                                                            <i className="fas fa-times ms-1" onClick={() => { setCurrentPage(1); setSelectedStatus("all"); }}></i>
                                                        </span>
                                                    )}

                                                    {selectedLevel !== "all" && (
                                                        <span className="filter-chip">
                                                            Level: {selectedLevel}
                                                            <i className="fas fa-times ms-1" onClick={() => { setCurrentPage(1); setSelectedLevel("all"); }}></i>
                                                        </span>
                                                    )}

                                                    {sortBy !== "newest" && (
                                                        <span className="filter-chip">
                                                            Urutan: {sortBy === "oldest" ? "Terlama" : sortBy === "students_desc" ? "Peserta Terbanyak" : sortBy === "title_asc" ? "Judul A-Z" : "Judul Z-A"}
                                                            <i className="fas fa-times ms-1" onClick={() => { setCurrentPage(1); setSortBy("newest"); }}></i>
                                                        </span>
                                                    )}

                                                    <button
                                                        type="button"
                                                        className="btn btn-link btn-xs text-danger text-decoration-none p-0 ms-1 fw-semibold"
                                                        onClick={handleResetFilters}
                                                    >
                                                        Reset Semua
                                                    </button>
                                                </div>

                                                <span className="filtered-count-badge text-muted">
                                                    Menampilkan <strong>{filteredCourses.length}</strong> dari {totalCount} kursus
                                                </span>
                                            </div>
                                        )}
                                    </div>

                                    {/* 4. Courses Display (Grid or List Mode) */}
                                    <div className="courses-items-container">
                                        {filteredCourses?.length > 0 ? (
                                            <div className={`row ${viewMode === "list" ? "g-2 courses-list-row" : "g-3"} courses-grid-row`}>
                                                {filteredCourses.map((course, index) => (
                                                    <CourseCard
                                                        key={course.course_id || course.id || index}
                                                        course={course}
                                                        index={index}
                                                        viewMode={viewMode}
                                                    />
                                                ))}
                                            </div>
                                        ) : (
                                            <EmptyState
                                                onReset={handleResetFilters}
                                                isFilterActive={isFilterActive}
                                            />
                                        )}
                                    </div>

                                    {totalPages > 1 && (
                                        <div className="d-flex justify-content-between align-items-center mt-4 pt-3 border-top flex-wrap gap-2">
                                            <span className="text-muted small">
                                                Halaman <strong>{currentPage}</strong> dari <strong>{totalPages}</strong> ({totalCount} kursus)
                                            </span>
                                            <div className="btn-group btn-group-sm">
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-secondary"
                                                    disabled={currentPage <= 1}
                                                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                                >
                                                    <i className="fas fa-chevron-left me-1"></i> Sebelumnya
                                                </button>
                                                <button
                                                    type="button"
                                                    className="btn btn-outline-secondary"
                                                    disabled={currentPage >= totalPages}
                                                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                                >
                                                    Berikutnya <i className="fas fa-chevron-right ms-1"></i>
                                                </button>
                                            </div>
                                        </div>
                                    )}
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

export default React.memo(Courses);