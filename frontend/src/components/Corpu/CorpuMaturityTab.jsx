import React, { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import apiInstance from "../../utils/axios";
import Toast from "../../views/plugin/Toast";

function CorpuMaturityTab({ refreshTrigger = 0 }) {
    const [year, setYear] = useState(2027);
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [exporting, setExporting] = useState(false);

    const fetchMaturity = useCallback(async () => {
        try {
            setLoading(true);
            const res = await apiInstance.get(`corpu/maturity-assessment/?year=${year}`);
            setData(res.data);
        } catch (err) {
            console.error("Gagal memuat Maturitas Corpu:", err);
            Toast().fire({
                icon: "error",
                title: "Gagal memuat data Maturitas Corpu.",
            });
        } finally {
            setLoading(false);
        }
    }, [year]);

    useEffect(() => {
        fetchMaturity();
    }, [fetchMaturity, refreshTrigger]);

    const handleExportXlsx = async () => {
        try {
            setExporting(true);
            const res = await apiInstance.get(
                `corpu/maturity-assessment/?year=${year}&export=xlsx`,
                { responseType: "blob" }
            );
            const url = window.URL.createObjectURL(new Blob([res.data]));
            const link = document.createElement("a");
            link.href = url;
            link.setAttribute("download", `Maturitas_Corpu_7_Pilar_${year}.xlsx`);
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.URL.revokeObjectURL(url);
        } catch (err) {
            console.error("Gagal ekspor Maturitas Corpu:", err);
            Toast().fire({
                icon: "error",
                title: "Gagal mengunduh file Excel Maturitas Corpu.",
            });
        } finally {
            setExporting(false);
        }
    };

    const getScoreColor = (score) => {
        if (score >= 4.5) return "success";
        if (score >= 4.0) return "primary";
        if (score >= 3.0) return "warning";
        return "danger";
    };

    return (
        <div className="py-2">
            {/* Header & Controls */}
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-3">
                <div>
                    <h5 className="fw-bold mb-1 text-dark">
                        <i className="fas fa-shield-alt text-primary me-2" />
                        Audit Kesiapan & Maturitas Corporate University (7 Pilar ASN Corpu)
                    </h5>
                    <p className="text-muted small mb-0">
                        Evaluasi otomatis real-time terhadap standar ASN Corporate University (LAN RI, 70–20–10, Kirkpatrick L1–L4 &amp; RoTI) berdasarkan bukti data sistem.
                    </p>
                </div>
                <div className="d-flex flex-wrap align-items-center gap-2 ms-auto">
                    <div className="d-flex align-items-center gap-2">
                        <label htmlFor="maturity-year-select" className="small fw-semibold text-muted mb-0">
                            Siklus:
                        </label>
                        <select
                            id="maturity-year-select"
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
                        className="btn btn-outline-secondary btn-sm d-inline-flex align-items-center gap-1"
                        onClick={fetchMaturity}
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
                        <span>{exporting ? "Menyiapkan..." : "Unduh Matriks (.xlsx)"}</span>
                    </button>
                </div>
            </div>

            {loading && !data ? (
                <div className="text-center py-5">
                    <div className="spinner-border text-primary" role="status" />
                    <div className="text-muted small mt-2">Menghitung skor maturitas 7 Pilar Corpu...</div>
                </div>
            ) : data ? (
                <>
                    {/* Overall Score Card */}
                    <div className="card border-0 shadow-sm mb-3 border-start border-4 border-primary">
                        <div className="card-body py-3">
                            <div className="row align-items-center g-3">
                                <div className="col-md-4">
                                    <div className="text-uppercase text-muted fw-bold" style={{ fontSize: "0.72rem" }}>
                                        Indeks Kesiapan Setjen DPD RI Corpu ({data.year})
                                    </div>
                                    <div className="d-flex align-items-baseline gap-2 mt-1">
                                        <span className="display-6 fw-bold text-primary mb-0">
                                            {data.overall_score}
                                        </span>
                                        <span className="text-muted fw-semibold">/ 5.0</span>
                                    </div>
                                    <span className={`badge bg-${getScoreColor(data.overall_score)} mt-1`}>
                                        {data.maturity_level}
                                    </span>
                                </div>
                                <div className="col-md-8">
                                    <div className="row g-2">
                                        {data.pillars?.map((p) => (
                                            <div key={p.code} className="col-6 col-lg-4">
                                                <div className="p-2 rounded bg-light border h-100">
                                                    <div className="d-flex justify-content-between align-items-center mb-1">
                                                        <span className="fw-semibold text-dark" style={{ fontSize: "0.73rem" }}>
                                                            Pilar {p.number}
                                                        </span>
                                                        <span className={`badge bg-${getScoreColor(p.score)}`} style={{ fontSize: "0.7rem" }}>
                                                            {p.score}/5
                                                        </span>
                                                    </div>
                                                    <div className="progress" style={{ height: "5px" }}>
                                                        <div
                                                            className={`progress-bar bg-${getScoreColor(p.score)}`}
                                                            style={{ width: `${(p.score / 5) * 100}%` }}
                                                        />
                                                    </div>
                                                    <div className="text-muted text-truncate mt-1" style={{ fontSize: "0.68rem" }} title={p.title}>
                                                        {p.title}
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* Deteksi Otomatis Gap Kursus HCDP */}
                    {data.empty_linked_courses && data.empty_linked_courses.length > 0 ? (
                        <div className="alert alert-warning border-warning-subtle py-2 px-3 mb-3 small">
                            <div className="d-flex flex-wrap justify-content-between align-items-center gap-2 mb-1">
                                <strong>
                                    <i className="fas fa-exclamation-triangle me-1" />
                                    Deteksi Otomatis: {data.empty_linked_courses.length} Program HCDP Tertaut Kursus Belum Memiliki Data L1 / Pre-Post Lengkap
                                </strong>
                                <Link
                                    to="/admin/hcdp/"
                                    className="btn btn-warning btn-sm py-1 px-2 fw-semibold d-inline-flex align-items-center justify-content-center"
                                    style={{ lineHeight: 1.2 }}
                                >
                                    Kelola di HCDP &amp; Form 7–9
                                </Link>
                            </div>
                            <ul className="mb-0 ps-3">
                                {data.empty_linked_courses.map((item) => (
                                    <li key={item.program_id}>
                                        <strong>{item.program_name}</strong> (Kursus #{item.course_id}: {item.course_title}) —{" "}
                                        <span className="text-danger fw-semibold">{item.missing_summary}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ) : (
                        <div className="alert alert-success border-success-subtle py-2 px-3 mb-3 small d-flex flex-wrap justify-content-between align-items-center gap-2">
                            <span>
                                <i className="fas fa-check-circle me-1" />
                                <strong>Seluruh program HCDP yang tertaut kursus LMS telah memiliki peserta dan data evaluasi L1 / Pre-Post.</strong>
                            </span>
                            <Link
                                to="/admin/hcdp/"
                                className="btn btn-outline-success btn-sm py-1 px-2 d-inline-flex align-items-center justify-content-center"
                                style={{ lineHeight: 1.2 }}
                            >
                                Buka HCDP
                            </Link>
                        </div>
                    )}

                    {/* 7-Pillar Detailed Audit Matrix Table */}
                    <div className="card border-0 shadow-sm">
                        <div className="card-header bg-white py-2 px-3 border-bottom d-flex justify-content-between align-items-center">
                            <span className="fw-bold text-dark small">
                                Matriks Audit 7 Pilar ASN Corporate University ({data.year})
                            </span>
                            <span className="text-muted" style={{ fontSize: "0.75rem" }}>
                                Data dihitung langsung dari database produksi/staging
                            </span>
                        </div>
                        <div className="table-responsive">
                            <table className="table table-hover align-middle mb-0 small">
                                <thead className="table-light">
                                    <tr>
                                        <th style={{ width: "45px" }} className="text-center">No</th>
                                        <th style={{ minWidth: "200px" }}>Pilar Corporate University</th>
                                        <th style={{ minWidth: "220px" }}>Standar Ideal</th>
                                        <th style={{ minWidth: "240px" }}>Bukti Implementasi Aktual</th>
                                        <th style={{ width: "90px" }} className="text-center">Skor</th>
                                        <th style={{ minWidth: "220px" }}>Gap &amp; Rekomendasi</th>
                                        <th style={{ width: "150px" }} className="text-end">Tindakan</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {data.pillars?.map((p) => (
                                        <tr key={p.code}>
                                            <td className="text-center fw-bold text-muted">{p.number}</td>
                                            <td className="fw-semibold text-dark">{p.title}</td>
                                            <td className="text-muted">{p.ideal_standard}</td>
                                            <td>{p.actual_evidence}</td>
                                            <td className="text-center">
                                                <span className={`badge bg-${getScoreColor(p.score)}`}>
                                                    {p.score} / 5
                                                </span>
                                            </td>
                                            <td className="text-muted">{p.gap}</td>
                                            <td className="text-end">
                                                {String(p.action_url || "").startsWith("/api/") ? (
                                                    <button
                                                        type="button"
                                                        className="btn btn-outline-success btn-sm d-inline-flex align-items-center justify-content-center py-1 px-2"
                                                        style={{ fontSize: "0.74rem" }}
                                                        onClick={async () => {
                                                            try {
                                                                const relPath = p.action_url.replace(/^\/api\/v1\//, "");
                                                                const res = await apiInstance.get(`${relPath}?export=xlsx`, { responseType: "blob" });
                                                                const url = window.URL.createObjectURL(new Blob([res.data]));
                                                                const link = document.createElement("a");
                                                                link.href = url;
                                                                link.setAttribute("download", "Katalog_Pengetahuan_Corpu_KMSetjen.xlsx");
                                                                document.body.appendChild(link);
                                                                link.click();
                                                                link.remove();
                                                                window.URL.revokeObjectURL(url);
                                                            } catch (err) {
                                                                Toast().fire({ icon: "error", title: "Gagal mengunduh Katalog KMSetjen." });
                                                            }
                                                        }}
                                                    >
                                                        <i className="fas fa-file-excel me-1" />
                                                        Ekspor KM (.xlsx)
                                                    </button>
                                                ) : (
                                                    <Link
                                                        to={p.action_url}
                                                        className="btn btn-outline-primary btn-sm d-inline-flex align-items-center justify-content-center py-1 px-2"
                                                        style={{ fontSize: "0.74rem" }}
                                                    >
                                                        {p.action_label}
                                                    </Link>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </div>
                </>
            ) : null}
        </div>
    );
}

export default CorpuMaturityTab;
