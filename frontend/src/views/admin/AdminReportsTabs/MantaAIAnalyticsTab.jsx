import React, { useState, useEffect, useCallback } from "react";
import apiInstance from "../../../utils/axios";

function MantaAIAnalyticsTab({ refreshTrigger }) {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [reindexing, setReindexing] = useState(false);
    const [reindexMsg, setReindexMsg] = useState("");
    const [error, setError] = useState("");

    const fetchAnalytics = useCallback(async () => {
        setLoading(true);
        setError("");
        try {
            const resp = await apiInstance.get("ai/admin/analytics/");
            if (resp.data?.status === "success") {
                setData(resp.data);
            }
        } catch (err) {
            setError(err?.response?.data?.message || "Gagal memuat analitik Manta AI.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchAnalytics();
    }, [fetchAnalytics, refreshTrigger]);

    const handleReindexRag = async () => {
        setReindexing(true);
        setReindexMsg("");
        try {
            const resp = await apiInstance.post("ai/rag/index/", { embed: true }, { timeout: 120000 });
            const count = resp.data?.indexed_chunks ?? 0;
            setReindexMsg(`Berhasil memproses indeks RAG (${count} chunk baru/diperbarui).`);
            await fetchAnalytics();
        } catch (err) {
            setReindexMsg(err?.response?.data?.message || "Gagal menjalankan re-index RAG.");
        } finally {
            setReindexing(false);
        }
    };

    if (loading) {
        return (
            <div className="p-4 text-center text-muted">
                <i className="fas fa-spinner fa-spin me-2"></i>Memuat analitik kualitas Manta AI...
            </div>
        );
    }

    if (error) {
        return <div className="alert alert-warning m-3">{error}</div>;
    }

    const fb = data?.feedback_summary || {};
    const rag = data?.rag_stats || {};
    const gaps = data?.content_gaps || [];
    const lowRated = data?.low_rated_messages || [];

    return (
        <div className="p-3">
            {/* Summary Cards */}
            <div className="row g-3 mb-4">
                <div className="col-md-3">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body">
                            <div className="text-muted small fw-semibold mb-1">Kepuasan Manta AI</div>
                            <div className="fs-3 fw-bold text-success">{fb.satisfaction_rate ?? 100}%</div>
                            <div className="small text-muted">
                                👍 {fb.thumbs_up_count || 0} &nbsp;|&nbsp; 👎 {fb.thumbs_down_count || 0}
                            </div>
                        </div>
                    </div>
                </div>
                <div className="col-md-3">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body">
                            <div className="text-muted small fw-semibold mb-1">Percakapan & Balasan</div>
                            <div className="fs-3 fw-bold text-primary">{fb.total_conversations || 0}</div>
                            <div className="small text-muted">{fb.total_bot_messages || 0} total balasan Manta</div>
                        </div>
                    </div>
                </div>
                <div className="col-md-3">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body">
                            <div className="text-muted small fw-semibold mb-1">Indeks Materi RAG</div>
                            <div className="fs-3 fw-bold text-info">{rag.total_chunks || 0}</div>
                            <div className="small text-muted mb-2">
                                {rag.chunks_with_embeddings || 0} ber-vektor • {rag.indexed_courses_count || 0} kursus
                            </div>
                            <button
                                type="button"
                                className="btn btn-sm btn-outline-primary"
                                onClick={handleReindexRag}
                                disabled={reindexing}
                            >
                                {reindexing ? (
                                    <><i className="fas fa-spinner fa-spin me-1"></i>Mengindeks...</>
                                ) : (
                                    <><i className="fas fa-sync-alt me-1"></i>Re-index RAG</>
                                )}
                            </button>
                        </div>
                    </div>
                </div>
                <div className="col-md-3">
                    <div className="card border-0 shadow-sm h-100">
                        <div className="card-body">
                            <div className="text-muted small fw-semibold mb-1">Content Gaps Terdeteksi</div>
                            <div className="fs-3 fw-bold text-warning">{gaps.length}</div>
                            <div className="small text-muted">Topik belum ada di katalog/RAG</div>
                        </div>
                    </div>
                </div>
            </div>

            {reindexMsg && <div className="alert alert-info py-2 mb-3">{reindexMsg}</div>}

            {/* Content Gaps Table */}
            <div className="card border-0 shadow-sm mb-4">
                <div className="card-header bg-white fw-semibold">
                    <i className="fas fa-search-minus me-2 text-warning"></i>
                    Topik Dicari / Ditanyakan ke Manta AI yang Belum Tersedia (Content Gaps)
                </div>
                <div className="table-responsive">
                    <table className="table table-hover align-middle mb-0">
                        <thead className="table-light">
                            <tr>
                                <th>Topik / Kata Kunci</th>
                                <th>Saran Judul Pelatihan</th>
                                <th className="text-center">Frekuensi</th>
                                <th className="text-center">Pengguna Unik</th>
                                <th className="text-center">Skor Prioritas</th>
                                <th>Terakhir Dicari</th>
                            </tr>
                        </thead>
                        <tbody>
                            {gaps.length === 0 ? (
                                <tr>
                                    <td colSpan="6" className="text-center text-muted py-3">
                                        Belum ada content gap tercatat.
                                    </td>
                                </tr>
                            ) : (
                                gaps.map((g) => (
                                    <tr key={g.id}>
                                        <td className="fw-semibold">{g.search_query}</td>
                                        <td>{g.suggested_course_title || "-"}</td>
                                        <td className="text-center">{g.attempt_count}</td>
                                        <td className="text-center">{g.unique_users}</td>
                                        <td className="text-center">
                                            <span className="badge bg-warning text-dark">{g.priority_score}</span>
                                        </td>
                                        <td className="small text-muted">{g.last_searched}</td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

            {/* Low-rated Feedback Table */}
            <div className="card border-0 shadow-sm">
                <div className="card-header bg-white fw-semibold">
                    <i className="fas fa-thumbs-down me-2 text-danger"></i>
                    Audit Balasan Manta AI dengan Rating 👎
                </div>
                <div className="table-responsive">
                    <table className="table table-hover align-middle mb-0">
                        <thead className="table-light">
                            <tr>
                                <th>Pengguna (Peran)</th>
                                <th>Pertanyaan Pengguna</th>
                                <th>Ringkasan Balasan Manta</th>
                                <th>Sumber</th>
                                <th>Waktu</th>
                            </tr>
                        </thead>
                        <tbody>
                            {lowRated.length === 0 ? (
                                <tr>
                                    <td colSpan="5" className="text-center text-muted py-3">
                                        Belum ada balasan dengan rating 👎.
                                    </td>
                                </tr>
                            ) : (
                                lowRated.map((item) => (
                                    <tr key={item.id}>
                                        <td>
                                            <div className="fw-semibold">{item.user_name}</div>
                                            <span className="badge bg-light text-dark border">{item.role}</span>
                                        </td>
                                        <td style={{ maxWidth: 240 }}>{item.user_query}</td>
                                        <td style={{ maxWidth: 300 }} className="small text-muted">{item.bot_reply}</td>
                                        <td><span className="badge bg-secondary">{item.source || "-"}</span></td>
                                        <td className="small text-muted">{item.created_at}</td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                    </table>
                </div>
            </div>
        </div>
    );
}

export default MantaAIAnalyticsTab;
