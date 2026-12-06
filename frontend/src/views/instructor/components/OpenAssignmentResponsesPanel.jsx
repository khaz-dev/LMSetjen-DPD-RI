import React, { useState, useEffect, useCallback } from "react";
import useAxios from "../../../utils/useAxios";
import Toast from "../../plugin/Toast";

function OpenAssignmentResponsesPanel({ courseId }) {
    const [loading, setLoading] = useState(true);
    const [exporting, setExporting] = useState(false);
    const [assignments, setAssignments] = useState([]);
    const [submissions, setSubmissions] = useState([]);
    const [summary, setSummary] = useState({ total_assignments: 0, total_submissions: 0, total_enrolled: 0 });
    const [selectedItem, setSelectedItem] = useState("all");
    const [searchQuery, setSearchQuery] = useState("");
    const [expandedId, setExpandedId] = useState(null);

    const fetchSubmissions = useCallback(async () => {
        if (!courseId) return;
        setLoading(true);
        try {
            const params = new URLSearchParams();
            if (selectedItem && selectedItem !== "all") {
                params.append("variant_item_id", selectedItem);
            }
            if (searchQuery.trim()) {
                params.append("search", searchQuery.trim());
            }
            const res = await useAxios.get(`teacher/course/${courseId}/open-assignments/?${params.toString()}`);
            setAssignments(res.data?.assignments || []);
            const subs = res.data?.submissions || [];
            setSubmissions(subs);
            setSummary(res.data?.summary || { total_assignments: 0, total_submissions: 0, total_enrolled: 0 });
            if (subs.length > 0 && !expandedId) {
                setExpandedId(subs[0].submission_id);
            }
        } catch (err) {
            console.error("Failed to load open assignment submissions:", err);
            Toast().fire({
                icon: "error",
                title: "Gagal memuat jawaban Tugas Isian",
            });
        } finally {
            setLoading(false);
        }
    }, [courseId, selectedItem, searchQuery]);

    useEffect(() => {
        fetchSubmissions();
    }, [fetchSubmissions]);

    const handleExportExcel = async () => {
        if (!courseId || exporting) return;
        setExporting(true);
        try {
            const params = new URLSearchParams();
            if (selectedItem && selectedItem !== "all") {
                params.append("variant_item_id", selectedItem);
            }
            const res = await useAxios.get(
                `teacher/course/${courseId}/open-assignments/export/?${params.toString()}`,
                { responseType: "blob" }
            );
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement("a");
            link.href = url;
            link.setAttribute("download", `Rekap_Tugas_Isian_${courseId}.xlsx`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch (err) {
            console.error("Failed to export open assignment Excel:", err);
            Toast().fire({
                icon: "error",
                title: "Gagal mengekspor Excel Tugas Isian",
            });
        } finally {
            setExporting(false);
        }
    };

    return (
        <div className="bg-white rounded-3 border shadow-sm p-3 p-md-4">
            {/* Summary & Filter Bar */}
            <div className="d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4 pb-3 border-bottom">
                <div>
                    <h5 className="fw-bold text-dark mb-1">
                        <i className="fas fa-file-signature text-primary me-2"></i>
                        Rekapitulasi Jawaban Tugas Isian Peserta
                    </h5>
                    <div className="text-muted small">
                        {summary.total_assignments} Tugas Isian &bull; {summary.total_submissions} Pengumpulan &bull; {summary.total_enrolled} Peserta Terdaftar
                    </div>
                </div>

                <div className="d-flex flex-wrap align-items-center gap-2">
                    <select
                        className="form-select form-select-sm"
                        style={{ minWidth: "200px" }}
                        value={selectedItem}
                        onChange={(e) => setSelectedItem(e.target.value)}
                    >
                        <option value="all">Semua Tugas Isian ({assignments.length})</option>
                        {assignments.map((a) => (
                            <option key={a.variant_item_id} value={a.variant_item_id}>
                                {a.title} ({a.questions?.length || 0} Soal)
                            </option>
                        ))}
                    </select>

                    <div className="input-group input-group-sm" style={{ width: "220px" }}>
                        <span className="input-group-text bg-light">
                            <i className="fas fa-search text-muted"></i>
                        </span>
                        <input
                            type="text"
                            className="form-control"
                            placeholder="Cari nama atau isi jawaban..."
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                        />
                    </div>

                    <button
                        type="button"
                        className="btn btn-success btn-sm d-inline-flex align-items-center gap-1 fw-semibold"
                        onClick={handleExportExcel}
                        disabled={exporting || assignments.length === 0}
                    >
                        <i className={`fas ${exporting ? "fa-spinner fa-spin" : "fa-file-excel"}`}></i>
                        <span>{exporting ? "Mengekspor..." : "Ekspor Excel Tugas Isian"}</span>
                    </button>
                </div>
            </div>

            {loading ? (
                <div className="text-center py-5 text-muted">
                    <div className="spinner-border spinner-border-sm text-primary me-2" role="status"></div>
                    Memuat jawaban peserta...
                </div>
            ) : assignments.length === 0 ? (
                <div className="alert alert-info mb-0">
                    <i className="fas fa-info-circle me-2"></i>
                    Kursus ini belum memiliki item kurikulum bertipe <strong>Tugas Isian</strong>. Anda dapat menambahkannya melalui halaman Edit Kurikulum.
                </div>
            ) : submissions.length === 0 ? (
                <div className="alert alert-light border text-center py-4 mb-0 text-muted">
                    <i className="fas fa-inbox fa-2x mb-2 d-block text-secondary"></i>
                    Belum ada peserta yang mengumpulkan jawaban Tugas Isian{searchQuery ? " sesuai pencarian" : ""}.
                </div>
            ) : (
                <div className="d-flex flex-column gap-3">
                    {submissions.map((sub) => {
                        const isExpanded = expandedId === sub.submission_id;
                        return (
                            <div key={sub.submission_id} className="border rounded-3 overflow-hidden">
                                <div
                                    className="p-3 bg-light d-flex flex-wrap align-items-center justify-content-between gap-2"
                                    style={{ cursor: "pointer" }}
                                    onClick={() => setExpandedId(isExpanded ? null : sub.submission_id)}
                                >
                                    <div className="d-flex align-items-center gap-3">
                                        <div
                                            className="rounded-circle bg-primary text-white d-flex align-items-center justify-content-center fw-bold flex-shrink-0"
                                            style={{ width: "38px", height: "38px", fontSize: "14px" }}
                                        >
                                            {(sub.full_name || "P").charAt(0).toUpperCase()}
                                        </div>
                                        <div>
                                            <div className="fw-bold text-dark">
                                                {sub.full_name}
                                                {sub.nip && <span className="text-muted fw-normal small ms-2">NIP: {sub.nip}</span>}
                                            </div>
                                            <div className="text-muted small">
                                                {sub.email}
                                                {sub.unit_kerja ? ` • ${sub.unit_kerja}` : ""}
                                            </div>
                                        </div>
                                    </div>

                                    <div className="d-flex flex-wrap align-items-center gap-2">
                                        <span className="badge bg-primary-subtle text-primary border border-primary-subtle">
                                            {sub.variant_item_title}
                                        </span>
                                        <span className="badge bg-success-subtle text-success border border-success-subtle">
                                            <i className="fas fa-check-circle me-1"></i>
                                            {(sub.answers || []).length} Jawaban
                                        </span>
                                        <span className="text-muted small">
                                            {sub.updated_at
                                                ? new Date(sub.updated_at).toLocaleString("id-ID", {
                                                      dateStyle: "medium",
                                                      timeStyle: "short",
                                                  })
                                                : "-"}
                                        </span>
                                        <i className={`fas fa-chevron-${isExpanded ? "up" : "down"} text-muted ms-1`}></i>
                                    </div>
                                </div>

                                {isExpanded && (
                                    <div className="p-3 bg-white border-top">
                                        <div className="d-flex flex-column gap-3">
                                            {(sub.answers || []).map((ans, aIdx) => (
                                                <div key={`${sub.submission_id}-${ans.question_id}`} className="p-3 rounded bg-light bg-opacity-50 border">
                                                    <div className="d-flex align-items-start justify-content-between gap-2 mb-2">
                                                        <div className="fw-semibold text-dark small">
                                                            <span className="text-primary me-1">P{ans.question_order || aIdx + 1}.</span>
                                                            {ans.question_text}
                                                        </div>
                                                        <div className="d-flex align-items-center gap-2 flex-shrink-0">
                                                            <span className="badge bg-secondary-subtle text-dark">
                                                                {ans.word_count} kata
                                                            </span>
                                                            {ans.ai_relevance_passed ? (
                                                                <span className="badge bg-success-subtle text-success" title={ans.ai_feedback || "Lolos validasi"}>
                                                                    <i className="fas fa-check me-1"></i>Valid
                                                                </span>
                                                            ) : (
                                                                <span className="badge bg-warning-subtle text-warning-emphasis" title={ans.ai_feedback || ""}>
                                                                    <i className="fas fa-exclamation-triangle me-1"></i>Perlu Tinjauan
                                                                </span>
                                                            )}
                                                        </div>
                                                    </div>
                                                    <div
                                                        className="p-2 bg-white rounded border text-dark"
                                                        style={{ whiteSpace: "pre-wrap", fontSize: "14px", lineHeight: "1.6" }}
                                                    >
                                                        {ans.answer_text || <em className="text-muted">(Tidak diisi)</em>}
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

export default OpenAssignmentResponsesPanel;
