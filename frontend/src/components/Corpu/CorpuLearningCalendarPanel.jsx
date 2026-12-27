import React, { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import apiInstance from "../../utils/axios";
import Toast from "../../views/plugin/Toast";
import { confirmAction } from "../../utils/confirmDialog";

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

function CorpuLearningCalendarPanel({ canManage = false }) {
    const [year, setYear] = useState(2027);
    const [quarterFilter, setQuarterFilter] = useState("ALL");
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);

    // CRUD Paket Kurikulum Wajib
    const [showPathForm, setShowPathForm] = useState(false);
    const [editingPathId, setEditingPathId] = useState(null);
    const [pathForm, setPathForm] = useState(EMPTY_PATH_FORM);
    const [savingPath, setSavingPath] = useState(false);
    const [savingQuarterId, setSavingQuarterId] = useState(null);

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

    const handleOpenNewPath = () => {
        setEditingPathId(null);
        setPathForm({
            ...EMPTY_PATH_FORM,
            display_order: (data?.mandatory_paths?.length || 0) + 1,
        });
        setShowPathForm(true);
    };

    const handleEditPath = (path) => {
        setEditingPathId(path.id);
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
            console.error("Gagal menyimpan Paket Kurikulum:", err);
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

    const items = (data?.calendar_items || []).filter(
        (it) => quarterFilter === "ALL" || it.quarter === quarterFilter
    );

    return (
        <div className="py-2">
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
                <div className="d-flex align-items-center gap-2 ms-auto">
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
            </div>

            {loading && !data ? (
                <div className="text-center py-5">
                    <div className="spinner-border text-primary" role="status" />
                    <div className="text-muted small mt-2">Memuat kalender pembelajaran &amp; paket kurikulum...</div>
                </div>
            ) : (
                <>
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
                            <div className="card border-0 shadow-sm mb-3 border-start border-4 border-success">
                                <div className="card-header bg-white py-2 px-3 d-flex justify-content-between align-items-center">
                                    <span className="fw-bold small text-dark">
                                        {editingPathId ? "Edit Paket Kurikulum Wajib" : "Tambah Paket Kurikulum Wajib Baru"}
                                    </span>
                                    <button
                                        type="button"
                                        className="btn btn-outline-secondary btn-sm py-0 px-2"
                                        onClick={() => setShowPathForm(false)}
                                    >
                                        Tutup
                                    </button>
                                </div>
                                <form onSubmit={handleSavePath} className="card-body small">
                                    <div className="row g-2 mb-2">
                                        <div className="col-md-3">
                                            <label className="form-label fw-semibold mb-1">Kode Paket *</label>
                                            <input
                                                type="text"
                                                className="form-control form-control-sm"
                                                placeholder="mis. ONBOARDING_ASN"
                                                value={pathForm.code}
                                                onChange={(e) => setPathForm({ ...pathForm, code: e.target.value.toUpperCase() })}
                                                required
                                            />
                                        </div>
                                        <div className="col-md-6">
                                            <label className="form-label fw-semibold mb-1">Nama Paket Kurikulum *</label>
                                            <input
                                                type="text"
                                                className="form-control form-control-sm"
                                                placeholder="Judul paket kurikulum wajib..."
                                                value={pathForm.title}
                                                onChange={(e) => setPathForm({ ...pathForm, title: e.target.value })}
                                                required
                                            />
                                        </div>
                                        <div className="col-md-3">
                                            <label className="form-label fw-semibold mb-1">Target JP</label>
                                            <input
                                                type="number"
                                                min="1"
                                                className="form-control form-control-sm"
                                                value={pathForm.target_jp}
                                                onChange={(e) => setPathForm({ ...pathForm, target_jp: e.target.value })}
                                            />
                                        </div>
                                    </div>
                                    <div className="row g-2 mb-2">
                                        <div className="col-md-8">
                                            <label className="form-label fw-semibold mb-1">Sasaran Peserta</label>
                                            <input
                                                type="text"
                                                className="form-control form-control-sm"
                                                placeholder="mis. CPNS / PPPK Baru & Seluruh ASN"
                                                value={pathForm.audience}
                                                onChange={(e) => setPathForm({ ...pathForm, audience: e.target.value })}
                                            />
                                        </div>
                                        <div className="col-md-4">
                                            <label className="form-label fw-semibold mb-1">Urutan Tampil</label>
                                            <input
                                                type="number"
                                                min="1"
                                                className="form-control form-control-sm"
                                                value={pathForm.display_order}
                                                onChange={(e) => setPathForm({ ...pathForm, display_order: e.target.value })}
                                            />
                                        </div>
                                    </div>
                                    <div className="mb-2">
                                        <label className="form-label fw-semibold mb-1">Deskripsi Singkat</label>
                                        <textarea
                                            rows={2}
                                            className="form-control form-control-sm"
                                            value={pathForm.description}
                                            onChange={(e) => setPathForm({ ...pathForm, description: e.target.value })}
                                        />
                                    </div>
                                    <div className="mb-3">
                                        <label className="form-label fw-semibold mb-1">
                                            Pilih Kursus LMS dalam Paket ({pathForm.courses.length} dipilih):
                                        </label>
                                        <div className="border rounded p-2 bg-light" style={{ maxHeight: "150px", overflowY: "auto" }}>
                                            {(data?.available_courses || []).map((c) => (
                                                <div key={c.id} className="form-check">
                                                    <input
                                                        className="form-check-input"
                                                        type="checkbox"
                                                        id={`mc-course-${c.id}`}
                                                        checked={pathForm.courses.includes(c.id)}
                                                        onChange={() => handleToggleCourse(c.id)}
                                                    />
                                                    <label className="form-check-label" htmlFor={`mc-course-${c.id}`}>
                                                        {c.title} ({c.jp} JP)
                                                    </label>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                    <div className="d-flex justify-content-end gap-2">
                                        <button type="button" className="btn btn-outline-secondary btn-sm" onClick={() => setShowPathForm(false)}>
                                            Batal
                                        </button>
                                        <button type="submit" className="btn btn-success btn-sm" disabled={savingPath}>
                                            {savingPath ? "Menyimpan..." : "Simpan Paket Kurikulum"}
                                        </button>
                                    </div>
                                </form>
                            </div>
                        )}

                        <div className="row g-3">
                            {(data?.mandatory_paths || []).map((path) => (
                                <div key={path.id || path.code} className="col-md-4">
                                    <div className="card border-0 shadow-sm h-100 border-top border-3 border-success">
                                        <div className="card-body d-flex flex-column justify-content-between">
                                            <div>
                                                <div className="d-flex justify-content-between align-items-center mb-1">
                                                    <span className="badge bg-success-subtle text-success border border-success-subtle" style={{ fontSize: "0.7rem" }}>
                                                        Target {path.target_jp} JP
                                                    </span>
                                                    <div className="d-flex align-items-center gap-1">
                                                        <span className="text-muted" style={{ fontSize: "0.7rem" }}>
                                                            {path.courses?.length || 0} Kursus LMS
                                                        </span>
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
                                                {path.courses?.length > 0 ? (
                                                    <div className="d-flex flex-column gap-1">
                                                        {path.courses.map((c) => (
                                                            <Link
                                                                key={c.id}
                                                                to={c.slug ? `/course-detail/${c.slug}/` : `/search/`}
                                                                className="btn btn-outline-primary btn-sm text-start text-truncate"
                                                                style={{ fontSize: "0.73rem" }}
                                                                title={c.title}
                                                            >
                                                                <i className="fas fa-play-circle me-1" />
                                                                {c.title} ({c.jp} JP)
                                                            </Link>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <Link to="/search/" className="btn btn-outline-secondary btn-sm w-100" style={{ fontSize: "0.73rem" }}>
                                                        Jelajahi Katalog LMS
                                                    </Link>
                                                )}
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Kalender Pembelajaran Tahunan (Triwulan I - IV) */}
                    <div className="card border-0 shadow-sm">
                        <div className="card-header bg-white py-2 px-3 border-bottom d-flex flex-wrap justify-content-between align-items-center gap-2">
                            <span className="fw-bold text-dark small">
                                Jadwal Program Pembelajaran HCDP ({data?.hcdp_period_title}) — {items.length} Program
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
                        <div className="table-responsive">
                            <table className="table table-hover align-middle mb-0 small">
                                <thead className="table-light">
                                    <tr>
                                        <th style={{ width: canManage ? "165px" : "115px" }}>Jadwal</th>
                                        <th>Kompetensi &amp; Program</th>
                                        <th style={{ width: "140px" }}>Metode 10–20–70</th>
                                        <th>Sasaran Peserta</th>
                                        <th className="text-center" style={{ width: "90px" }}>Target {year}</th>
                                        <th style={{ width: "200px" }}>Tautan LMS / Forum</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {items.length > 0 ? (
                                        items.map((it) => (
                                            <tr key={it.program_id}>
                                                <td>
                                                    {canManage ? (
                                                        <select
                                                            className="form-select form-select-sm"
                                                            style={{ fontSize: "0.74rem" }}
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
                                                    ) : (
                                                        <span className="badge bg-info-subtle text-dark border border-info-subtle">
                                                            {it.quarter}
                                                        </span>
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
                                                            {it.linked_course_title}
                                                        </span>
                                                    ) : it.linked_forum_title ? (
                                                        <span className="badge bg-secondary-subtle text-dark text-wrap text-start">
                                                            <i className="fas fa-comments me-1" />
                                                            {it.linked_forum_title}
                                                        </span>
                                                    ) : (
                                                        <span className="text-muted">-</span>
                                                    )}
                                                </td>
                                            </tr>
                                        ))
                                    ) : (
                                        <tr>
                                            <td colSpan={6} className="text-center text-muted py-4">
                                                Tidak ada program terjadwal pada filter triwulan ini.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </>
            )}
        </div>
    );
}

export default CorpuLearningCalendarPanel;
