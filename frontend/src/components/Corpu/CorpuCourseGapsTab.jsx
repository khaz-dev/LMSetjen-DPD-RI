import React, { useState, useEffect, useCallback, useMemo } from "react";
import { Link } from "react-router-dom";
import apiInstance from "../../utils/axios";
import Toast from "../../views/plugin/Toast";

const PRIORITY_BADGE = {
    KRITIS: "bg-danger text-white",
    TINGGI: "bg-warning text-dark",
    SEDANG: "bg-info-subtle text-dark border border-info-subtle",
    RENDAH: "bg-secondary-subtle text-secondary",
};

const SOURCE_BADGE = {
    HCDP: "bg-primary-subtle text-primary border border-primary-subtle",
    IDP: "bg-success-subtle text-success border border-success-subtle",
    FEEDBACK: "bg-warning-subtle text-dark border border-warning-subtle",
    SEARCH_AI: "bg-info-subtle text-dark border border-info-subtle",
};

function CorpuCourseGapsTab({ refreshTrigger = 0 }) {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [exporting, setExporting] = useState(false);
    const [sourceFilter, setSourceFilter] = useState("ALL");
    const [priorityFilter, setPriorityFilter] = useState("ALL");
    const [searchQuery, setSearchQuery] = useState("");
    const [pageSize, setPageSize] = useState(10);
    const [currentPage, setCurrentPage] = useState(1);
    const [updatingId, setUpdatingId] = useState(null);

    const fetchGaps = useCallback(async () => {
        try {
            setLoading(true);
            const res = await apiInstance.get("corpu/course-gaps/");
            setData(res.data);
        } catch (err) {
            console.error("Gagal memuat Gap Kursus:", err);
            Toast().fire({ icon: "error", title: "Gagal memuat daftar Kebutuhan & Gap Kursus." });
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchGaps();
    }, [fetchGaps, refreshTrigger]);

    useEffect(() => {
        setCurrentPage(1);
    }, [sourceFilter, priorityFilter, searchQuery, pageSize]);

    const handleExportXlsx = async () => {
        try {
            setExporting(true);
            const res = await apiInstance.get("corpu/course-gaps/?export=xlsx", { responseType: "blob" });
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement("a");
            link.href = url;
            link.setAttribute("download", "Prioritas_Gap_Kursus_Corpu.xlsx");
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch (err) {
            Toast().fire({ icon: "error", title: "Gagal mengunduh file Excel Gap Kursus." });
        } finally {
            setExporting(false);
        }
    };

    const handleUpdateFeedbackStatus = async (feedbackId, newStatus) => {
        try {
            setUpdatingId(feedbackId);
            await apiInstance.patch("corpu/course-gaps/", {
                feedback_id: feedbackId,
                status: newStatus,
            });
            Toast().fire({ icon: "success", title: "Status usulan kursus diperbarui." });
            fetchGaps();
        } catch (err) {
            Toast().fire({ icon: "error", title: "Gagal memperbarui status usulan kursus." });
        } finally {
            setUpdatingId(null);
        }
    };

    const filteredItems = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return (data?.items || []).filter((it) => {
            if (sourceFilter !== "ALL" && it.source !== sourceFilter) return false;
            if (priorityFilter !== "ALL" && it.priority_level !== priorityFilter) return false;
            if (q) {
                const hay = `${it.title || ""} ${it.detail || ""} ${it.demand_metric || ""} ${it.category || ""}`.toLowerCase();
                if (!hay.includes(q)) return false;
            }
            return true;
        });
    }, [data?.items, sourceFilter, priorityFilter, searchQuery]);

    const effectiveSize = pageSize === "ALL" ? Math.max(1, filteredItems.length) : Number(pageSize);
    const totalPages = Math.max(1, Math.ceil(filteredItems.length / effectiveSize));
    const safePage = Math.min(currentPage, totalPages);
    const pagedItems = filteredItems.slice((safePage - 1) * effectiveSize, safePage * effectiveSize);

    const summary = data?.summary || {};
    const bySrc = summary.by_source || {};

    return (
        <div className="py-2">
            {/* Header */}
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                <div>
                    <h5 className="fw-bold mb-1 text-dark">
                        <i className="fas fa-lightbulb text-warning me-2" />
                        Backlog &amp; Prioritas Pembuatan Kursus Baru (Gap Kursus)
                    </h5>
                    <p className="text-muted small mb-0">
                        Agregasi otomatis kebutuhan kursus LMS dari <strong>HCDP Form 4–6</strong>, <strong>IDP Pegawai</strong>, <strong>Usulan Peserta</strong>, serta <strong>Pencarian &amp; Manta AI</strong> yang diurutkan berdasarkan skor prioritas.
                    </p>
                </div>
                <div className="d-flex flex-wrap gap-2 ms-auto">
                    <button
                        type="button"
                        className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
                        onClick={fetchGaps}
                        disabled={loading}
                    >
                        <i className={`fas fa-sync-alt ${loading ? "fa-spin" : ""}`} />
                        <span>Muat Ulang</span>
                    </button>
                    <button
                        type="button"
                        className="btn btn-success btn-sm d-inline-flex align-items-center gap-1"
                        onClick={handleExportXlsx}
                        disabled={exporting || loading}
                    >
                        <i className="fas fa-file-excel" />
                        <span>{exporting ? "Menyiapkan..." : "Unduh Backlog (.xlsx)"}</span>
                    </button>
                </div>
            </div>

            {loading && !data ? (
                <div className="text-center py-5">
                    <div className="spinner-border text-primary" role="status" />
                    <div className="text-muted small mt-2">Mengagregasi kebutuhan kursus dari seluruh sumber...</div>
                </div>
            ) : (
                <>
                    {/* 4 Summary Cards */}
                    <div className="row g-2 mb-3">
                        <div className="col-md-3 col-6">
                            <div className="card border-0 shadow-sm h-100">
                                <div className="card-body py-2 px-3">
                                    <div className="text-muted" style={{ fontSize: "0.73rem" }}>Total Kebutuhan / Gap</div>
                                    <div className="h5 fw-bold text-dark mb-0">{summary.total_gaps || 0} Topik</div>
                                    <div className="text-muted" style={{ fontSize: "0.71rem" }}>Diurutkan skor prioritas</div>
                                </div>
                            </div>
                        </div>
                        <div className="col-md-3 col-6">
                            <div className="card border-0 shadow-sm h-100 border-start border-3 border-danger">
                                <div className="card-body py-2 px-3">
                                    <div className="text-muted" style={{ fontSize: "0.73rem" }}>Prioritas Kritis / Tinggi</div>
                                    <div className="h5 fw-bold text-danger mb-0">{summary.critical_or_high || 0} Topik</div>
                                    <div className="text-muted" style={{ fontSize: "0.71rem" }}>Disarankan dibuat dahulu</div>
                                </div>
                            </div>
                        </div>
                        <div className="col-md-3 col-6">
                            <div className="card border-0 shadow-sm h-100">
                                <div className="card-body py-2 px-3">
                                    <div className="text-muted" style={{ fontSize: "0.73rem" }}>Gap HCDP &amp; IDP Formal</div>
                                    <div className="h5 fw-bold text-primary mb-0">{(bySrc.HCDP || 0) + (bySrc.IDP || 0)} Topik</div>
                                    <div className="text-muted" style={{ fontSize: "0.71rem" }}>HCDP: {bySrc.HCDP || 0} • IDP: {bySrc.IDP || 0}</div>
                                </div>
                            </div>
                        </div>
                        <div className="col-md-3 col-6">
                            <div className="card border-0 shadow-sm h-100">
                                <div className="card-body py-2 px-3">
                                    <div className="text-muted" style={{ fontSize: "0.73rem" }}>Usulan Peserta &amp; Pencarian/AI</div>
                                    <div className="h5 fw-bold text-success mb-0">{(bySrc.FEEDBACK || 0) + (bySrc.SEARCH_AI || 0)} Topik</div>
                                    <div className="text-muted" style={{ fontSize: "0.71rem" }}>Usulan: {bySrc.FEEDBACK || 0} • Cari/AI: {bySrc.SEARCH_AI || 0}</div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Table Card */}
                    <div className="card border-0 shadow-sm">
                        <div className="card-header bg-white py-2 px-3 border-bottom d-flex flex-wrap justify-content-between align-items-center gap-2">
                            <div className="d-flex flex-wrap gap-1">
                                {[
                                    { key: "ALL", label: "Semua Sumber" },
                                    { key: "HCDP", label: `HCDP (${bySrc.HCDP || 0})` },
                                    { key: "IDP", label: `IDP Pegawai (${bySrc.IDP || 0})` },
                                    { key: "FEEDBACK", label: `Usulan Peserta (${bySrc.FEEDBACK || 0})` },
                                    { key: "SEARCH_AI", label: `Pencarian & AI (${bySrc.SEARCH_AI || 0})` },
                                ].map((s) => (
                                    <button
                                        key={s.key}
                                        type="button"
                                        className={`btn btn-sm py-0 px-2 ${sourceFilter === s.key ? "btn-primary" : "btn-outline-secondary"}`}
                                        style={{ fontSize: "0.73rem" }}
                                        onClick={() => setSourceFilter(s.key)}
                                    >
                                        {s.label}
                                    </button>
                                ))}
                            </div>
                            <div className="d-flex flex-wrap align-items-center gap-2 ms-auto justify-content-end">
                                <div className="input-group input-group-sm" style={{ width: "280px", maxWidth: "100%" }}>
                                    <span className="input-group-text bg-light">
                                        <i className="fas fa-search text-muted" />
                                    </span>
                                    <input
                                        type="text"
                                        className="form-control"
                                        placeholder="Cari topik atau pengusul kursus..."
                                        value={searchQuery}
                                        onChange={(e) => setSearchQuery(e.target.value)}
                                    />
                                </div>
                                <select
                                    className="form-select form-select-sm"
                                    style={{ width: "auto", minWidth: "165px" }}
                                    value={priorityFilter}
                                    onChange={(e) => setPriorityFilter(e.target.value)}
                                >
                                    <option value="ALL">Semua Prioritas</option>
                                    <option value="KRITIS">Prioritas KRITIS</option>
                                    <option value="TINGGI">Prioritas TINGGI</option>
                                    <option value="SEDANG">Prioritas SEDANG</option>
                                    <option value="RENDAH">Prioritas RENDAH</option>
                                </select>
                            </div>
                        </div>
                        <div className="table-responsive">
                            <table className="table table-hover align-middle mb-0 small">
                                <thead className="table-light">
                                    <tr>
                                        <th className="text-center" style={{ width: "44px" }}>No.</th>
                                        <th style={{ width: "120px" }}>Prioritas</th>
                                        <th style={{ width: "155px" }}>Sumber</th>
                                        <th>Topik / Judul Kursus Dibutuhkan</th>
                                        <th style={{ width: "190px" }}>Permintaan / Sasaran</th>
                                        <th style={{ width: "165px" }}>Status</th>
                                        <th className="text-center" style={{ width: "145px" }}>Aksi</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {pagedItems.length > 0 ? (
                                        pagedItems.map((it, idx) => (
                                            <tr key={it.gap_id}>
                                                <td className="text-muted text-center">{(safePage - 1) * effectiveSize + idx + 1}</td>
                                                <td>
                                                    <div className="d-flex align-items-center gap-1">
                                                        <span className={`badge ${PRIORITY_BADGE[it.priority_level] || "bg-secondary"}`}>
                                                            {it.priority_level}
                                                        </span>
                                                        <span className="text-muted fw-semibold" style={{ fontSize: "0.72rem" }}>
                                                            ({it.priority_score})
                                                        </span>
                                                    </div>
                                                </td>
                                                <td>
                                                    <span className={`badge ${SOURCE_BADGE[it.source] || "bg-light text-dark"}`}>
                                                        {it.source_label}
                                                    </span>
                                                </td>
                                                <td>
                                                    <div className="fw-semibold text-dark">{it.title}</div>
                                                    <div className="text-muted" style={{ fontSize: "0.72rem" }}>{it.detail}</div>
                                                </td>
                                                <td className="text-muted">{it.demand_metric}</td>
                                                <td>
                                                    {it.source === "FEEDBACK" && it.feedback_id ? (
                                                        <select
                                                            className="form-select form-select-sm"
                                                            style={{ fontSize: "0.73rem" }}
                                                            value={it.status}
                                                            disabled={updatingId === it.feedback_id}
                                                            onChange={(e) => handleUpdateFeedbackStatus(it.feedback_id, e.target.value)}
                                                        >
                                                            <option value="open">Terbuka</option>
                                                            <option value="under_review">Dalam Tinjauan</option>
                                                            <option value="in_progress">Sedang Dibuat</option>
                                                            <option value="resolved">Selesai Dibuat</option>
                                                            <option value="closed">Ditutup</option>
                                                        </select>
                                                    ) : (
                                                        <span className="badge bg-light text-dark border">{it.status_label}</span>
                                                    )}
                                                </td>
                                                <td className="text-center">
                                                    {(() => {
                                                        const params = new URLSearchParams({
                                                            title: it.title || "",
                                                            description: it.detail ? `${it.source_label}: ${it.detail}` : "",
                                                            gap_id: it.gap_id || "",
                                                            gap_source: it.source || "",
                                                        });
                                                        const createUrl = `/instructor/create-course/?${params.toString()}`;
                                                        return (
                                                            <div className="d-flex flex-wrap justify-content-center gap-1">
                                                                <Link
                                                                    to={createUrl}
                                                                    className="btn btn-primary btn-sm py-1 px-2 d-inline-flex align-items-center justify-content-center"
                                                                    style={{ fontSize: "0.72rem" }}
                                                                    title="Buka form pembuatan kursus LMS dengan judul & deskripsi terisi otomatis dari Gap ini"
                                                                >
                                                                    <i className="fas fa-plus-circle me-1" />
                                                                    Buat Kursus dari Gap
                                                                </Link>
                                                                {(it.source === "HCDP" || it.source === "IDP") && (
                                                                    <Link
                                                                        to="/admin/hcdp/"
                                                                        className="btn btn-outline-secondary btn-sm py-1 px-2 d-inline-flex align-items-center justify-content-center"
                                                                        style={{ fontSize: "0.72rem" }}
                                                                        title="Lihat atau kelola program di HCDP"
                                                                    >
                                                                        HCDP
                                                                    </Link>
                                                                )}
                                                            </div>
                                                        );
                                                    })()}
                                                </td>
                                            </tr>
                                        ))
                                    ) : (
                                        <tr>
                                            <td colSpan={7} className="text-center text-muted py-4">
                                                Tidak ada kebutuhan / gap kursus yang sesuai filter.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                        <div className="card-footer bg-white py-2 px-3 border-top d-flex flex-wrap justify-content-between align-items-center gap-2 small">
                            <div className="d-flex align-items-center gap-2 text-muted">
                                <span>
                                    Hal. <strong>{safePage}</strong> / <strong>{totalPages}</strong> ({filteredItems.length} topik)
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
                                <button type="button" className="btn btn-outline-secondary" disabled={safePage <= 1} onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}>
                                    Sebelumnya
                                </button>
                                <button type="button" className="btn btn-outline-secondary" disabled={safePage >= totalPages} onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}>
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

export default CorpuCourseGapsTab;
