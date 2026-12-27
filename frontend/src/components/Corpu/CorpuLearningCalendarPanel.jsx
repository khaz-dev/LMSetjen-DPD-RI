import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { Link } from "react-router-dom";
import apiInstance from "../../utils/axios";
import Toast from "../../views/plugin/Toast";
import { confirmAction } from "../../utils/confirmDialog";
import SearchableSelect from "../Common/SearchableSelect";

const AutoResizeTextarea = ({ value, onChange, minRows = 2, className = "", ...props }) => {
    const ref = useRef(null);
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        el.style.height = "auto";
        el.style.height = `${el.scrollHeight}px`;
    }, [value]);
    return (
        <textarea
            ref={ref}
            rows={minRows}
            value={value}
            onChange={onChange}
            className={className}
            style={{ overflow: "hidden", resize: "none" }}
            {...props}
        />
    );
};

const MANDATORY_PATH_TEMPLATES = [
    {
        label: "Onboarding CPNS/PPPK",
        code: "ONBOARDING_ASN",
        title: "Paket Kurikulum Wajib Onboarding ASN & Core Values BerAKHLAK",
        audience: "CPNS / PPPK Baru & Seluruh ASN Setjen DPD RI",
        target_jp: 12,
        description: "Penguatan nilai dasar ASN BerAKHLAK, integritas pelayanan publik, serta pengenalan budaya kerja kolaboratif di lingkungan Setjen DPD RI.",
        keywords: ["berakhlak", "integritas"],
    },
    {
        label: "Digital & SPBE",
        code: "DIGITAL_SPBE",
        title: "Paket Kurikulum Transformasi Digital & Literasi Data (SPBE)",
        audience: "Pranata Komputer, Penata Kelola TI & Seluruh Unit Kerja",
        target_jp: 10,
        description: "Peningkatan literasi digital, pola pikir inovatif (Design Thinking), keamanan informasi, dan pemanfaatan layanan digital parlemen.",
        keywords: ["design thinking", "digital", "spbe", "data"],
    },
    {
        label: "Kepemimpinan & Talenta",
        code: "KEPEMIMPINAN_TALENTA",
        title: "Paket Kurikulum Kepemimpinan Adaptif & Manajemen Talenta",
        audience: "Pejabat Pengawas, Administrator, JPT & Talent Pool",
        target_jp: 12,
        description: "Pengembangan strategic thinking, problem solving, dan kepemimpinan transformasional bagi pejabat struktural dan kader talenta.",
        keywords: ["kepemimpinan", "talenta", "strategic", "inovatif"],
    },
    {
        label: "Legislasi & Persidangan",
        code: "LEGISLASI_TATA_KELOLA",
        title: "Paket Kurikulum Penguatan Dukungan Legislasi & Tata Kelola",
        audience: "Perancang PUU, Analis Kebijakan, Risalah & Pengelola Kinerja",
        target_jp: 10,
        description: "Pendalaman dukungan keahlian legislasi RUU, pengelolaan persidangan, pengawasan pelaksanaan UU, dan akuntabilitas kinerja instansi.",
        keywords: ["legislasi", "hukum", "risalah", "kinerja"],
    },
];

const DEFAULT_AUDIENCE_OPTIONS = [
    "Seluruh ASN Setjen DPD RI",
    "CPNS / PPPK Baru & Seluruh ASN Setjen DPD RI",
    "Pranata Komputer, Penata Kelola TI & Seluruh Unit Kerja",
    "Perancang PUU, Analis Kebijakan, Risalah & Pengelola Kinerja",
    "Pejabat Pengawas, Administrator, JPT & Talent Pool",
    "ASN Sekretariat AKD, Persidangan & Kantor Daerah",
    "ASN Humas, Protokol, & Pengelola Informasi Publik (PPID)",
];

const EMPTY_PATH_FORM = {
    code: "",
    title: "",
    audience: "",
    target_jp: 10,
    description: "",
    display_order: 1,
    courses: [],
};

const QUARTER_OPTIONS = [
    "Triwulan I",
    "Triwulan II",
    "Triwulan III",
    "Triwulan IV",
    "Sepanjang Tahun",
];

function CorpuLearningCalendarPanel({ canManage = false, isAdminView = false }) {
    const [year, setYear] = useState(2027);
    const [quarterFilter, setQuarterFilter] = useState("ALL");
    const [methodFilter, setMethodFilter] = useState("ALL");
    const [searchQuery, setSearchQuery] = useState("");
    const [pageSize, setPageSize] = useState(10);
    const [currentPage, setCurrentPage] = useState(1);

    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [exporting, setExporting] = useState(false);
    const [showGlossary, setShowGlossary] = useState(false);

    // CRUD Paket Kurikulum Wajib
    const [showPathForm, setShowPathForm] = useState(false);
    const [editingPathId, setEditingPathId] = useState(null);
    const [pathForm, setPathForm] = useState(EMPTY_PATH_FORM);
    const [courseSearch, setCourseSearch] = useState("");
    const [savingPath, setSavingPath] = useState(false);
    const [savingQuarterId, setSavingQuarterId] = useState(null);
    const [editingNoteId, setEditingNoteId] = useState(null);
    const [noteDraft, setNoteDraft] = useState("");

    const fetchCalendar = useCallback(async () => {
        try {
            setLoading(true);
            const res = await apiInstance.get(`corpu/learning-calendar/?year=${year}`);
            setData(res.data);
        } catch (err) {
            console.error("Gagal memuat Kalender Pembelajaran Corpu:", err);
            Toast().fire({
                icon: "error",
                title: "Gagal memuat Kalender Pembelajaran Corpu.",
            });
        } finally {
            setLoading(false);
        }
    }, [year]);

    useEffect(() => {
        fetchCalendar();
    }, [fetchCalendar]);

    useEffect(() => {
        setCurrentPage(1);
    }, [quarterFilter, methodFilter, searchQuery, pageSize, year]);

    const handleExportXlsx = async () => {
        try {
            setExporting(true);
            const res = await apiInstance.get(
                `corpu/learning-calendar/?year=${year}&export=xlsx`,
                { responseType: "blob" }
            );
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement("a");
            link.href = url;
            link.setAttribute("download", `Kalender_Pembelajaran_Corpu_${year}.xlsx`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch (err) {
            Toast().fire({ icon: "error", title: "Gagal mengunduh file Excel Kalender." });
        } finally {
            setExporting(false);
        }
    };

    const handleOpenNewPath = () => {
        setEditingPathId(null);
        setCourseSearch("");
        setPathForm({
            ...EMPTY_PATH_FORM,
            display_order: (data?.mandatory_paths?.length || 0) + 1,
        });
        setShowPathForm(true);
    };

    const handleEditPath = (path) => {
        setEditingPathId(path.id);
        setCourseSearch("");
        setPathForm({
            code: path.code || "",
            title: path.title || "",
            audience: path.audience || "",
            target_jp: path.target_jp || 10,
            description: path.description || "",
            display_order: path.display_order || 1,
            courses: path.courses_ids || (path.courses || []).map((c) => c.id),
        });
        setShowPathForm(true);
    };

    const handleToggleCourse = (courseId) => {
        setPathForm((prev) => {
            const exists = prev.courses.includes(courseId);
            return {
                ...prev,
                courses: exists
                    ? prev.courses.filter((id) => id !== courseId)
                    : [...prev.courses, courseId],
            };
        });
    };

    const selectedCoursesTotalJp = useMemo(() => {
        const av = data?.available_courses || [];
        return av
            .filter((c) => pathForm.courses.includes(c.id))
            .reduce((acc, c) => acc + Number(c.jp || 0), 0);
    }, [data?.available_courses, pathForm.courses]);

    const filteredAvailableCourses = useMemo(() => {
        const av = data?.available_courses || [];
        const q = courseSearch.trim().toLowerCase();
        if (!q) return av;
        return av.filter((c) => (c.title || "").toLowerCase().includes(q));
    }, [data?.available_courses, courseSearch]);

    const audienceOptions = useMemo(() => {
        const set = new Set(DEFAULT_AUDIENCE_OPTIONS);
        (data?.calendar_items || []).forEach((it) => {
            if (it.target_participants) set.add(it.target_participants);
        });
        (data?.mandatory_paths || []).forEach((mp) => {
            if (mp.audience) set.add(mp.audience);
        });
        if (pathForm.audience) set.add(pathForm.audience);
        return Array.from(set).map((val) => ({ value: val, label: val }));
    }, [data?.calendar_items, data?.mandatory_paths, pathForm.audience]);

    const handleApplyTemplate = (tpl) => {
        const av = data?.available_courses || [];
        const matchedIds = av
            .filter((c) => tpl.keywords.some((kw) => (c.title || "").toLowerCase().includes(kw)))
            .map((c) => c.id);
        setPathForm((prev) => ({
            ...prev,
            code: tpl.code,
            title: tpl.title,
            audience: tpl.audience,
            target_jp: tpl.target_jp,
            description: tpl.description,
            courses: matchedIds.length > 0 ? matchedIds : prev.courses,
        }));
        Toast().fire({ icon: "info", title: `Template "${tpl.label}" dimuat ke form.` });
    };

    const handleSavePath = async (e) => {
        e.preventDefault();
        if (!pathForm.code.trim() || !pathForm.title.trim()) {
            Toast().fire({ icon: "warning", title: "Kode dan Judul Paket Kurikulum wajib diisi." });
            return;
        }
        try {
            setSavingPath(true);
            const payload = {
                ...pathForm,
                target_jp: Number(pathForm.target_jp || 0),
                display_order: Number(pathForm.display_order || 1),
            };
            if (editingPathId) {
                await apiInstance.patch(`corpu/hcdp/mandatory-curriculums/${editingPathId}/`, payload);
                Toast().fire({ icon: "success", title: "Paket Kurikulum Wajib diperbarui." });
            } else {
                await apiInstance.post("corpu/hcdp/mandatory-curriculums/", payload);
                Toast().fire({ icon: "success", title: "Paket Kurikulum Wajib ditambahkan." });
            }
            setShowPathForm(false);
            setEditingPathId(null);
            fetchCalendar();
        } catch (err) {
            Toast().fire({
                icon: "error",
                title: err?.response?.data?.code?.[0] || "Gagal menyimpan Paket Kurikulum.",
            });
        } finally {
            setSavingPath(false);
        }
    };

    const handleDeletePath = async (path) => {
        const ok = await confirmAction({
            title: "Hapus Paket Kurikulum Wajib?",
            text: `Paket "${path.title}" akan dihapus dari daftar kurikulum wajib ASN.`,
            confirmButtonText: "Ya, Hapus",
        });
        if (!ok) return;
        try {
            await apiInstance.delete(`corpu/hcdp/mandatory-curriculums/${path.id}/`);
            Toast().fire({ icon: "success", title: "Paket Kurikulum Wajib dihapus." });
            fetchCalendar();
        } catch (err) {
            Toast().fire({ icon: "error", title: "Gagal menghapus Paket Kurikulum." });
        }
    };

    const handleChangeProgramQuarter = async (programId, newQuarter) => {
        try {
            setSavingQuarterId(programId);
            await apiInstance.patch(`corpu/hcdp/programs/${programId}/`, {
                planned_quarter: newQuarter,
            });
            Toast().fire({ icon: "success", title: `Jadwal diperbarui ke ${newQuarter}.` });
            fetchCalendar();
        } catch (err) {
            Toast().fire({ icon: "error", title: "Gagal memperbarui jadwal triwulan program." });
        } finally {
            setSavingQuarterId(null);
        }
    };

    const handleSaveScheduleNote = async (programId) => {
        try {
            setSavingQuarterId(programId);
            await apiInstance.patch(`corpu/hcdp/programs/${programId}/`, {
                schedule_notes: noteDraft.trim(),
            });
            Toast().fire({ icon: "success", title: "Catatan jadwal pelaksanaan disimpan." });
            setEditingNoteId(null);
            fetchCalendar();
        } catch (err) {
            Toast().fire({ icon: "error", title: "Gagal menyimpan catatan jadwal." });
        } finally {
            setSavingQuarterId(null);
        }
    };

    const filteredItems = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return (data?.calendar_items || []).filter((it) => {
            if (quarterFilter !== "ALL" && it.quarter !== quarterFilter) return false;
            if (methodFilter !== "ALL" && it.method !== methodFilter) return false;
            if (q) {
                const hay = `${it.competency_name || ""} ${it.pathway_display || ""} ${it.target_participants || ""} ${it.linked_course_title || ""} ${it.schedule_notes || ""}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [data?.calendar_items, quarterFilter, methodFilter, searchQuery]);

    const effectivePageSize = pageSize === "ALL" ? Math.max(1, filteredItems.length) : Number(pageSize);
    const totalPages = Math.max(1, Math.ceil(filteredItems.length / effectivePageSize));
    const safePage = Math.min(currentPage, totalPages);
    const pagedItems = filteredItems.slice((safePage - 1) * effectivePageSize, safePage * effectivePageSize);

    const summary = data?.summary || {};
    const byQuarter = summary.by_quarter || {};

    return (
        <div className="py-2">
            {/* Header & Controls */}
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                <div>
                    <h5 className="fw-bold mb-1 text-dark">
                        <i className="fas fa-calendar-alt text-primary me-2" />
                        Kalender Pembelajaran Corpu &amp; Kurikulum Wajib ASN ({year})
                    </h5>
                    <p className="text-muted small mb-0">
                        Jadwal program pengembangan kompetensi tahunan (Form 4–6 HCDP) dan paket kurikulum wajib (<em>Onboarding</em> &amp; <em>Learning Path</em>) Setjen DPD RI.
                    </p>
                </div>
                <div className="d-flex flex-wrap align-items-center gap-2 ms-auto">
                    <div className="d-flex align-items-center gap-2">
                        <label htmlFor="cal-year" className="small fw-semibold text-muted mb-0">
                            Tahun:
                        </label>
                        <select
                            id="cal-year"
                            className="form-select form-select-sm"
                            style={{ width: "100px" }}
                            value={year}
                            onChange={(e) => setYear(Number(e.target.value))}
                        >
                            {[2025, 2026, 2027, 2028, 2029].map((y) => (
                                <option key={y} value={y}>
                                    {y}
                                </option>
                            ))}
                        </select>
                    </div>
                    <button
                        type="button"
                        className="btn btn-success btn-sm d-inline-flex align-items-center gap-1"
                        onClick={handleExportXlsx}
                        disabled={exporting || loading}
                    >
                        <i className="fas fa-file-excel" />
                        <span>{exporting ? "Menyiapkan..." : "Unduh Kalender (.xlsx)"}</span>
                    </button>
                </div>
            </div>

            {/* Panduan Peran & Kamus Istilah */}
            <div className="alert alert-primary bg-primary-subtle border-primary-subtle py-2 px-3 mb-3 small text-dark">
                <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-1">
                    <div className="fw-bold">
                        <i className="fas fa-compass text-primary me-1" />
                        Panduan Membaca &amp; Mengelola Kalender Pembelajaran serta Kurikulum Wajib
                    </div>
                    <button
                        type="button"
                        className="btn btn-outline-primary btn-sm py-0 px-2"
                        style={{ fontSize: "0.72rem" }}
                        onClick={() => setShowGlossary((prev) => !prev)}
                    >
                        {showGlossary ? "Sembunyikan Kamus Istilah" : "Lihat Kamus Istilah"}
                    </button>
                </div>
                <div className="row g-2 mt-1">
                    <div className="col-md-6">
                        <strong>Untuk Pegawai ASN:</strong> Cek <em>Paket Kurikulum Wajib</em> sesuai jabatan Anda (ikon <span className="badge bg-success">Selesai</span> menandakan kursus LMS telah lulus) dan gunakan jadwal Triwulan I–IV sebagai acuan menyusun rencana belajar di <strong>IDP Bagian C</strong>.
                    </div>
                    <div className="col-md-6">
                        <strong>Untuk Admin / Pengelola HCDP / CLO:</strong>{" "}
                        {canManage
                            ? "Gunakan tombol Tambah/Edit Paket Kurikulum untuk memilih kursus LMS wajib, dan ubah langsung dropdown Jadwal Triwulan atau Catatan Bulan di tabel (otomatis tersimpan ke Form 4–6 HCDP)."
                            : "Pengaturan paket kurikulum wajib dan penjadwalan triwulan resmi dikelola melalui halaman Admin Evaluasi (/admin/evaluation/?tab=learning-calendar)."}
                    </div>
                </div>
                {showGlossary && (
                    <div className="row g-1 mt-2 pt-2 border-top border-primary-subtle" style={{ fontSize: "0.73rem" }}>
                        {[
                            { term: "Onboarding / Kurikulum Wajib", desc: "Paket kursus dasar wajib bagi CPNS/PPPK baru atau kelompok jabatan tertentu (mis. BerAKHLAK, SPBE)." },
                            { term: "Jadwal Resmi vs Default", desc: "Jadwal Resmi berarti Admin HCDP sudah menetapkan triwulan pelaksanaan pada program tersebut." },
                            { term: "Jalur 10–20–70", desc: "Formal (10% LMS/Diklat/RPL), Social (20% CMB/Coaching/CoP), Experiential (70% Squad Team/Penugasan)." },
                        ].map((g) => (
                            <div key={g.term} className="col-md-4">
                                <div className="bg-white bg-opacity-75 rounded px-2 py-1 border border-primary-subtle h-100">
                                    <span className="fw-bold text-primary">{g.term}:</span>{" "}
                                    <span className="text-muted">{g.desc}</span>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {loading && !data ? (
                <div className="text-center py-5">
                    <div className="spinner-border text-primary" role="status" />
                    <div className="text-muted small mt-2">Memuat kalender pembelajaran &amp; paket kurikulum...</div>
                </div>
            ) : (
                <>
                    {/* 4 Kartu Ringkasan KPI Kalender */}
                    <div className="row g-2 mb-3">
                        <div className="col-md-3 col-6">
                            <div className="card border-0 shadow-sm h-100">
                                <div className="card-body py-2 px-3">
                                    <div className="text-muted" style={{ fontSize: "0.73rem" }}>Program HCDP ({year})</div>
                                    <div className="h5 fw-bold text-dark mb-0">{summary.total_programs || 0} Program</div>
                                    <div className="text-muted" style={{ fontSize: "0.72rem" }}>
                                        Kuota Target: <strong>{(summary.total_target_participants || 0).toLocaleString("id-ID")} org</strong>
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div className="col-md-4 col-6">
                            <div className="card border-0 shadow-sm h-100">
                                <div className="card-body py-2 px-3">
                                    <div className="text-muted mb-1" style={{ fontSize: "0.73rem" }}>Sebaran Triwulan (Klik untuk Filter)</div>
                                    <div className="d-flex flex-wrap gap-1">
                                        {["Triwulan I", "Triwulan II", "Triwulan III", "Triwulan IV"].map((q) => (
                                            <button
                                                key={q}
                                                type="button"
                                                className={`btn btn-sm py-0 px-2 ${quarterFilter === q ? "btn-primary" : "btn-light border"}`}
                                                style={{ fontSize: "0.69rem" }}
                                                onClick={() => setQuarterFilter((prev) => (prev === q ? "ALL" : q))}
                                            >
                                                {q.replace("Triwulan ", "Tw ")}: <strong>{byQuarter[q] || 0}</strong>
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div className="col-md-3 col-6">
                            <div className="card border-0 shadow-sm h-100">
                                <div className="card-body py-2 px-3">
                                    <div className="text-muted" style={{ fontSize: "0.73rem" }}>Tautan LMS / Forum</div>
                                    <div className="h5 fw-bold text-primary mb-0">
                                        {summary.linked_count || 0} / {summary.total_programs || 0}
                                    </div>
                                    <div className="text-muted" style={{ fontSize: "0.72rem" }}>
                                        Lainnya via RPL / CMB / Penugasan
                                    </div>
                                </div>
                            </div>
                        </div>
                        <div className="col-md-2 col-6">
                            <div className="card border-0 shadow-sm h-100">
                                <div className="card-body py-2 px-3">
                                    <div className="text-muted" style={{ fontSize: "0.73rem" }}>Kurikulum Wajib</div>
                                    <div className="h5 fw-bold text-success mb-0">{summary.mandatory_paths_count || 0} Paket</div>
                                    <div className="text-muted" style={{ fontSize: "0.72rem" }}>Onboarding &amp; Path</div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Paket Kurikulum Wajib / Onboarding ASN */}
                    <div className="mb-4">
                        <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                            <h6 className="fw-bold text-dark mb-0">
                                <i className="fas fa-layer-group text-success me-2" />
                                Paket Kurikulum Wajib &amp; Learning Path ASN
                            </h6>
                            {canManage && (
                                <button
                                    type="button"
                                    className="btn btn-success btn-sm d-inline-flex align-items-center gap-1"
                                    onClick={handleOpenNewPath}
                                >
                                    <i className="fas fa-plus" />
                                    <span>Tambah Paket Kurikulum</span>
                                </button>
                            )}
                        </div>

                        {canManage && showPathForm && (
                            <div className="card border-0 shadow-sm mb-3 border-start border-4 border-success overflow-hidden">
                                <div className="card-header bg-success-subtle bg-opacity-50 py-2 px-3 d-flex justify-content-between align-items-center border-bottom">
                                    <div className="d-flex align-items-center gap-2">
                                        <span className="badge bg-success text-white">
                                            <i className={`fas ${editingPathId ? "fa-edit" : "fa-plus"}`} />
                                        </span>
                                        <span className="fw-bold small text-dark">
                                            {editingPathId ? "Edit Paket Kurikulum Wajib" : "Tambah Paket Kurikulum Wajib Baru"}
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        className="btn btn-outline-secondary btn-sm py-0 px-2 bg-white"
                                        onClick={() => setShowPathForm(false)}
                                    >
                                        Tutup
                                    </button>
                                </div>
                                <form onSubmit={handleSavePath} className="card-body p-3 small">
                                    <div className="d-flex flex-wrap align-items-center justify-content-between gap-2 pb-2 mb-2 border-bottom">
                                        <span className="fw-semibold text-success" style={{ fontSize: "0.75rem" }}>
                                            <i className="fas fa-magic me-1" />
                                            Template Siap Pakai:
                                        </span>
                                        <div className="d-flex flex-wrap gap-1 ms-auto">
                                            {MANDATORY_PATH_TEMPLATES.map((tpl) => (
                                                <button
                                                    key={tpl.code}
                                                    type="button"
                                                    className="btn btn-outline-success btn-sm py-0 px-2 bg-white"
                                                    style={{ fontSize: "0.71rem" }}
                                                    onClick={() => handleApplyTemplate(tpl)}
                                                >
                                                    + {tpl.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                    <div className="row g-3 align-items-stretch">
                                        {/* Kolom Kiri: Metadata Paket (Compact) */}
                                        <div className="col-lg-7 d-flex flex-column justify-content-between">
                                            <div>
                                                <div className="row g-2 mb-2">
                                                    <div className="col-sm-4">
                                                        <label className="form-label fw-semibold mb-1" title="Gunakan huruf kapital tanpa spasi, mis. ONBOARDING_ASN">
                                                            Kode Paket *
                                                        </label>
                                                        <input
                                                            type="text"
                                                            className="form-control form-control-sm"
                                                            placeholder="ONBOARDING_ASN"
                                                            value={pathForm.code}
                                                            onChange={(e) => setPathForm({ ...pathForm, code: e.target.value.toUpperCase() })}
                                                            required
                                                        />
                                                    </div>
                                                    <div className="col-sm-8">
                                                        <label className="form-label fw-semibold mb-1">Nama Paket Kurikulum *</label>
                                                        <input
                                                            type="text"
                                                            className="form-control form-control-sm"
                                                            placeholder="mis. Onboarding CPNS/PPPK & BerAKHLAK"
                                                            value={pathForm.title}
                                                            onChange={(e) => setPathForm({ ...pathForm, title: e.target.value })}
                                                            required
                                                        />
                                                    </div>
                                                </div>
                                                <div className="row g-2 mb-2">
                                                    <div className="col-sm-6">
                                                        <label className="form-label fw-semibold mb-1">Sasaran Jabatan / Peserta</label>
                                                        <SearchableSelect
                                                            allowEmpty={false}
                                                            value={pathForm.audience}
                                                            onChange={(val) => setPathForm({ ...pathForm, audience: val })}
                                                            placeholder="-- Pilih Sasaran Jabatan / Peserta --"
                                                            searchPlaceholder="Cari kelompok jabatan..."
                                                            options={audienceOptions}
                                                        />
                                                    </div>
                                                    <div className="col-sm-4">
                                                        <label className="form-label fw-semibold mb-1">Target JP</label>
                                                        <div className="input-group input-group-sm">
                                                            <input
                                                                type="number"
                                                                min="1"
                                                                className="form-control form-control-sm"
                                                                value={pathForm.target_jp}
                                                                onChange={(e) => setPathForm({ ...pathForm, target_jp: e.target.value })}
                                                            />
                                                            {selectedCoursesTotalJp > 0 && (
                                                                <button
                                                                    type="button"
                                                                    className="btn btn-outline-primary px-2"
                                                                    title="Sesuaikan Target JP dengan total JP kursus terpilih"
                                                                    onClick={() => setPathForm({ ...pathForm, target_jp: selectedCoursesTotalJp })}
                                                                >
                                                                    ={selectedCoursesTotalJp} JP
                                                                </button>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div className="col-sm-2">
                                                        <label className="form-label fw-semibold mb-1">Urutan</label>
                                                        <input
                                                            type="number"
                                                            min="1"
                                                            className="form-control form-control-sm"
                                                            value={pathForm.display_order}
                                                            onChange={(e) => setPathForm({ ...pathForm, display_order: e.target.value })}
                                                        />
                                                    </div>
                                                </div>
                                                <div>
                                                    <label className="form-label fw-semibold mb-1">Deskripsi &amp; Tujuan Paket</label>
                                                    <AutoResizeTextarea
                                                        minRows={2}
                                                        className="form-control form-control-sm"
                                                        placeholder="Jelaskan kompetensi yang dibangun dan ketentuan penyelesaian paket..."
                                                        value={pathForm.description}
                                                        onChange={(e) => setPathForm({ ...pathForm, description: e.target.value })}
                                                    />
                                                </div>
                                            </div>
                                        </div>

                                        {/* Kolom Kanan: Pemilih Kursus LMS (Compact & Eye-catching) */}
                                        <div className="col-lg-5 d-flex flex-column">
                                            <div className="p-2 rounded border bg-light h-100 d-flex flex-column">
                                                <div className="d-flex justify-content-between align-items-center gap-1 mb-1">
                                                    <span className="fw-semibold text-dark">
                                                        <i className="fas fa-graduation-cap text-primary me-1" />
                                                        Kursus LMS ({pathForm.courses.length} dipilih)
                                                    </span>
                                                    <span className="badge bg-primary-subtle text-primary border border-primary-subtle" style={{ fontSize: "0.68rem" }}>
                                                        Total: {selectedCoursesTotalJp} JP
                                                    </span>
                                                </div>
                                                <div className="input-group input-group-sm mb-2">
                                                    <span className="input-group-text bg-white">
                                                        <i className="fas fa-search text-muted" />
                                                    </span>
                                                    <input
                                                        type="text"
                                                        className="form-control"
                                                        placeholder="Cari kursus LMS..."
                                                        value={courseSearch}
                                                        onChange={(e) => setCourseSearch(e.target.value)}
                                                    />
                                                </div>
                                                <div className="d-flex flex-column gap-1 flex-grow-1" style={{ maxHeight: "145px", overflowY: "auto" }}>
                                                    {filteredAvailableCourses.length > 0 ? (
                                                        filteredAvailableCourses.map((c) => {
                                                            const checked = pathForm.courses.includes(c.id);
                                                            return (
                                                                <label
                                                                    key={c.id}
                                                                    htmlFor={`mc-course-${c.id}`}
                                                                    className={`d-flex align-items-center justify-content-between gap-2 p-1 px-2 rounded border mb-0 ${checked ? "bg-primary-subtle border-primary-subtle text-primary fw-semibold" : "bg-white text-dark"}`}
                                                                    style={{ cursor: "pointer", fontSize: "0.74rem" }}
                                                                >
                                                                    <span className="d-flex align-items-center gap-2 text-truncate">
                                                                        <input
                                                                            className="form-check-input mt-0 flex-shrink-0"
                                                                            type="checkbox"
                                                                            id={`mc-course-${c.id}`}
                                                                            checked={checked}
                                                                            onChange={() => handleToggleCourse(c.id)}
                                                                        />
                                                                        <span className="text-truncate">{c.title}</span>
                                                                    </span>
                                                                    <span className="badge bg-light text-dark border flex-shrink-0" style={{ fontSize: "0.66rem" }}>
                                                                        {c.jp} JP
                                                                    </span>
                                                                </label>
                                                            );
                                                        })
                                                    ) : (
                                                        <div className="text-muted small py-2 text-center">Tidak ada kursus LMS yang cocok.</div>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="d-flex justify-content-end gap-2 mt-2 pt-2 border-top">
                                        <button type="button" className="btn btn-outline-secondary btn-sm py-1 px-3" onClick={() => setShowPathForm(false)}>
                                            Batal
                                        </button>
                                        <button type="submit" className="btn btn-success btn-sm py-1 px-3" disabled={savingPath}>
                                            <i className="fas fa-save me-1" />
                                            {savingPath ? "Menyimpan..." : "Simpan Paket Kurikulum"}
                                        </button>
                                    </div>
                                </form>
                            </div>
                        )}

                        <div className="row g-3">
                            {(data?.mandatory_paths || []).map((path) => {
                                const completedCnt = (path.courses || []).filter((c) => c.user_status === "COMPLETED").length;
                                const totalCrs = (path.courses || []).length;
                                return (
                                    <div key={path.id || path.code} className="col-md-4">
                                        <div className="card border-0 shadow-sm h-100 border-top border-3 border-success">
                                            <div className="card-body d-flex flex-column justify-content-between">
                                                <div>
                                                    <div className="d-flex justify-content-between align-items-center mb-1">
                                                        <span className="badge bg-success-subtle text-success border border-success-subtle" style={{ fontSize: "0.7rem" }}>
                                                            Target {path.target_jp} JP
                                                        </span>
                                                        <div className="d-flex align-items-center gap-1">
                                                            {totalCrs > 0 && (
                                                                <span className={`badge ${completedCnt === totalCrs ? "bg-success" : "bg-light text-dark border"}`} style={{ fontSize: "0.68rem" }}>
                                                                    {completedCnt}/{totalCrs} Selesai
                                                                </span>
                                                            )}
                                                            {canManage && path.id && (
                                                                <>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-primary btn-sm py-0 px-1"
                                                                        style={{ fontSize: "0.68rem" }}
                                                                        title="Edit Paket"
                                                                        onClick={() => handleEditPath(path)}
                                                                    >
                                                                        <i className="fas fa-edit" />
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-danger btn-sm py-0 px-1"
                                                                        style={{ fontSize: "0.68rem" }}
                                                                        title="Hapus Paket"
                                                                        onClick={() => handleDeletePath(path)}
                                                                    >
                                                                        <i className="fas fa-trash" />
                                                                    </button>
                                                                </>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <h6 className="fw-bold text-dark mb-1" style={{ fontSize: "0.9rem" }}>
                                                        {path.title}
                                                    </h6>
                                                    <div className="text-primary fw-semibold mb-1" style={{ fontSize: "0.74rem" }}>
                                                        Sasaran: {path.audience}
                                                    </div>
                                                    <p className="text-muted mb-2" style={{ fontSize: "0.76rem" }}>
                                                        {path.description}
                                                    </p>
                                                </div>
                                                <div>
                                                    {totalCrs > 0 ? (
                                                        <div className="d-flex flex-column gap-1 mb-2">
                                                            {path.courses.map((c) => (
                                                                <Link
                                                                    key={c.id}
                                                                    to={c.slug ? `/course-detail/${c.slug}/` : `/search/`}
                                                                    className="btn btn-outline-primary btn-sm text-start d-flex justify-content-between align-items-center gap-1"
                                                                    style={{ fontSize: "0.73rem" }}
                                                                    title={c.title}
                                                                >
                                                                    <span className="text-truncate">
                                                                        <i className="fas fa-play-circle me-1" />
                                                                        {c.title} ({c.jp} JP)
                                                                    </span>
                                                                    {c.user_status === "COMPLETED" && (
                                                                        <span className="badge bg-success flex-shrink-0" style={{ fontSize: "0.64rem" }}>
                                                                            Selesai
                                                                        </span>
                                                                    )}
                                                                    {c.user_status === "IN_PROGRESS" && (
                                                                        <span className="badge bg-warning text-dark flex-shrink-0" style={{ fontSize: "0.64rem" }}>
                                                                            Berproses
                                                                        </span>
                                                                    )}
                                                                </Link>
                                                            ))}
                                                        </div>
                                                    ) : (
                                                        <div className="alert alert-light border py-1 px-2 mb-2 text-muted" style={{ fontSize: "0.72rem" }}>
                                                            <i className="fas fa-info-circle me-1 text-primary" />
                                                            Kursus LMS sedang disiapkan; sementara dapat ditempuh via jalur <em>RPL / CMB / Penugasan</em>.
                                                        </div>
                                                    )}
                                                    {!isAdminView && (
                                                        <Link
                                                            to="/student/idp/"
                                                            className="btn btn-light border btn-sm w-100 text-primary fw-semibold"
                                                            style={{ fontSize: "0.72rem" }}
                                                        >
                                                            <i className="fas fa-plus-circle me-1" />
                                                            Jadikan Rujukan IDP Saya
                                                        </Link>
                                                    )}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Kalender Pembelajaran Tahunan (Triwulan I - IV) */}
                    <div className="card border-0 shadow-sm">
                        <div className="card-header bg-white py-2 px-3 border-bottom">
                            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-2">
                                <span className="fw-bold text-dark small">
                                    Jadwal Program Pembelajaran HCDP ({data?.hcdp_period_title}) — {filteredItems.length} dari {summary.total_programs || 0} Program
                                </span>
                                <div className="d-flex flex-wrap gap-1">
                                    {["ALL", ...QUARTER_OPTIONS].map((q) => (
                                        <button
                                            key={q}
                                            type="button"
                                            className={`btn btn-sm py-0 px-2 ${quarterFilter === q ? "btn-primary" : "btn-outline-secondary"}`}
                                            style={{ fontSize: "0.73rem" }}
                                            onClick={() => setQuarterFilter(q)}
                                        >
                                            {q === "ALL" ? "Semua Triwulan" : q}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <div className="d-flex flex-wrap align-items-center justify-content-end gap-2 ms-auto">
                                <div className="input-group input-group-sm" style={{ width: "380px", maxWidth: "100%" }}>
                                    <span className="input-group-text bg-light">
                                        <i className="fas fa-search text-muted" />
                                    </span>
                                    <input
                                        type="text"
                                        className="form-control"
                                        placeholder="Cari kompetensi, jalur, atau jabatan sasaran..."
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                    />
                                </div>
                                <select
                                    className="form-select form-select-sm"
                                    style={{ width: "auto", minWidth: "230px" }}
                                    value={methodFilter}
                                    onChange={(e) => setMethodFilter(e.target.value)}
                                >
                                    <option value="ALL">Semua Metode (10–20–70)</option>
                                    <option value="FORMAL">FORMAL (10%)</option>
                                    <option value="SOCIAL">SOCIAL (20%)</option>
                                    <option value="EXPERIENTIAL">EXPERIENTIAL (70%)</option>
                                </select>
                                {(searchQuery || methodFilter !== "ALL" || quarterFilter !== "ALL") && (
                                    <button
                                        type="button"
                                        className="btn btn-outline-secondary btn-sm py-1 px-2"
                                        style={{ fontSize: "0.73rem" }}
                                        onClick={() => {
                                            setSearchQuery("");
                                            setMethodFilter("ALL");
                                            setQuarterFilter("ALL");
                                        }}
                                    >
                                        Reset Filter
                                    </button>
                                )}
                            </div>
                        </div>
                        <div className="table-responsive">
                            <table className="table table-hover align-middle mb-0 small">
                                <thead className="table-light">
                                    <tr>
                                        <th style={{ width: canManage ? "185px" : "130px" }}>Jadwal &amp; Catatan</th>
                                        <th>Kompetensi &amp; Program</th>
                                        <th style={{ width: "120px" }}>Metode 10–20–70</th>
                                        <th>Sasaran Peserta</th>
                                        <th className="text-center" style={{ width: "90px" }}>Target {year}</th>
                                        <th style={{ width: "220px" }}>Tautan / Kanal Pelaksanaan</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {pagedItems.length > 0 ? (
                                        pagedItems.map((it) => (
                                            <tr key={it.program_id}>
                                                <td>
                                                    {canManage ? (
                                                        <div className="d-flex flex-column gap-1">
                                                            <select
                                                                className="form-select form-select-sm"
                                                                style={{ fontSize: "0.73rem" }}
                                                                value={it.planned_quarter || it.quarter}
                                                                disabled={savingQuarterId === it.program_id}
                                                                onChange={(e) => handleChangeProgramQuarter(it.program_id, e.target.value)}
                                                            >
                                                                {QUARTER_OPTIONS.map((qOpt) => (
                                                                    <option key={qOpt} value={qOpt}>
                                                                        {qOpt}
                                                                    </option>
                                                                ))}
                                                            </select>
                                                            {editingNoteId === it.program_id ? (
                                                                <div className="input-group input-group-sm">
                                                                    <input
                                                                        type="text"
                                                                        className="form-control"
                                                                        style={{ fontSize: "0.7rem" }}
                                                                        placeholder="mis. Mei 2027"
                                                                        value={noteDraft}
                                                                        onChange={(e) => setNoteDraft(e.target.value)}
                                                                    />
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-success py-0 px-1"
                                                                        onClick={() => handleSaveScheduleNote(it.program_id)}
                                                                    >
                                                                        <i className="fas fa-check" />
                                                                    </button>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-outline-secondary py-0 px-1"
                                                                        onClick={() => setEditingNoteId(null)}
                                                                    >
                                                                        <i className="fas fa-times" />
                                                                    </button>
                                                                </div>
                                                            ) : (
                                                                <div className="d-flex align-items-center justify-content-between gap-1">
                                                                    <span className="text-muted text-truncate" style={{ fontSize: "0.69rem", maxWidth: "130px" }}>
                                                                        {it.schedule_notes || (it.is_default_schedule ? "Default sistem" : "Jadwal resmi")}
                                                                    </span>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-link p-0 text-primary"
                                                                        style={{ fontSize: "0.69rem" }}
                                                                        onClick={() => {
                                                                            setEditingNoteId(it.program_id);
                                                                            setNoteDraft(it.schedule_notes || "");
                                                                        }}
                                                                    >
                                                                        Ubah catatan
                                                                    </button>
                                                                </div>
                                                            )}
                                                        </div>
                                                    ) : (
                                                        <div>
                                                            <span className="badge bg-info-subtle text-dark border border-info-subtle">
                                                                {it.quarter}
                                                            </span>
                                                            {it.schedule_notes && (
                                                                <div className="text-muted mt-1" style={{ fontSize: "0.7rem" }}>
                                                                    {it.schedule_notes}
                                                                </div>
                                                            )}
                                                        </div>
                                                    )}
                                                </td>
                                                <td>
                                                    <div className="fw-semibold text-dark">{it.competency_name}</div>
                                                    <div className="text-muted" style={{ fontSize: "0.72rem" }}>
                                                        {it.pathway_display}
                                                    </div>
                                                </td>
                                                <td>
                                                    <span
                                                        className={`badge ${
                                                            it.method === "FORMAL"
                                                                ? "bg-primary-subtle text-primary"
                                                                : it.method === "SOCIAL"
                                                                ? "bg-info-subtle text-dark"
                                                                : "bg-success-subtle text-success"
                                                        }`}
                                                    >
                                                        {it.method}
                                                    </span>
                                                </td>
                                                <td className="text-muted">{it.target_participants}</td>
                                                <td className="text-center fw-bold">
                                                    {it.yearly_target > 0 ? `${it.yearly_target} org` : "-"}
                                                </td>
                                                <td>
                                                    {it.linked_course_title ? (
                                                        <span className="badge bg-primary-subtle text-primary text-wrap text-start">
                                                            <i className="fas fa-graduation-cap me-1" />
                                                            LMS: {it.linked_course_title}
                                                        </span>
                                                    ) : it.linked_forum_title ? (
                                                        <span className="badge bg-secondary-subtle text-dark text-wrap text-start">
                                                            <i className="fas fa-comments me-1" />
                                                            Forum CoP: {it.linked_forum_title}
                                                        </span>
                                                    ) : it.method === "SOCIAL" ? (
                                                        <span className="badge bg-light text-dark border text-wrap text-start">
                                                            CMB Setjen DPD RI / Mentoring (20%)
                                                        </span>
                                                    ) : it.method === "EXPERIENTIAL" ? (
                                                        <span className="badge bg-light text-dark border text-wrap text-start">
                                                            Penugasan Unit / Squad Team (70%)
                                                        </span>
                                                    ) : (
                                                        <span className="badge bg-light text-muted border text-wrap text-start">
                                                            Diklat Terjadwal / RPL Eksternal
                                                        </span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))
                                    ) : (
                                        <tr>
                                            <td colSpan={6} className="text-center text-muted py-4">
                                                Tidak ada program yang cocok dengan filter saat ini.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                        {/* Paginasi */}
                        <div className="card-footer bg-white py-2 px-3 border-top d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                            <div className="d-flex align-items-center gap-2 text-muted">
                                <span>
                                    Hal. <strong>{safePage}</strong> / <strong>{totalPages}</strong> ({filteredItems.length} program)
                                </span>
                                <select
                                    className="form-select form-select-sm"
                                    style={{ width: "95px" }}
                                    value={pageSize}
                                    onChange={(e) => setPageSize(e.target.value === "ALL" ? "ALL" : Number(e.target.value))}
                                >
                                    <option value={10}>10 baris</option>
                                    <option value={25}>25 baris</option>
                                    <option value="ALL">Semua</option>
                                </select>
                            </div>
                            <div className="btn-group btn-group-sm">
                                <button
                                    type="button"
                                    className="btn btn-outline-secondary"
                                    disabled={safePage <= 1}
                                    onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                                >
                                    Sebelumnya
                                </button>
                                <button
                                    type="button"
                                    className="btn btn-outline-secondary"
                                    disabled={safePage >= totalPages}
                                    onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                                >
                                    Berikutnya
                                </button>
                            </div>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

export default CorpuLearningCalendarPanel;
