import React, { useState, useEffect, useCallback } from "react";
import { Link } from "react-router-dom";
import apiInstance from "../../utils/axios";
import Toast from "../../views/plugin/Toast";

function CorpuLearningCalendarPanel() {
    const [year, setYear] = useState(2027);
    const [quarterFilter, setQuarterFilter] = useState("ALL");
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);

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
                        Jadwal program pengembangan kompetensi tahunan dan paket kurikulum wajib (*Onboarding* &amp; *Learning Path*) Setjen DPD RI.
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
                        <h6 className="fw-bold text-dark mb-2">
                            <i className="fas fa-layer-group text-success me-2" />
                            Paket Kurikulum Wajib &amp; Learning Path ASN
                        </h6>
                        <div className="row g-3">
                            {(data?.mandatory_paths || []).map((path) => (
                                <div key={path.code} className="col-md-4">
                                    <div className="card border-0 shadow-sm h-100 border-top border-3 border-success">
                                        <div className="card-body d-flex flex-column justify-content-between">
                                            <div>
                                                <div className="d-flex justify-content-between align-items-center mb-1">
                                                    <span className="badge bg-success-subtle text-success border border-success-subtle" style={{ fontSize: "0.7rem" }}>
                                                        Target {path.target_jp} JP
                                                    </span>
                                                    <span className="text-muted" style={{ fontSize: "0.7rem" }}>
                                                        {path.courses?.length || 0} Kursus LMS
                                                    </span>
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
                                {["ALL", "Triwulan I", "Triwulan II", "Triwulan III", "Triwulan IV"].map((q) => (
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
                                        <th style={{ width: "100px" }}>Jadwal</th>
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
                                                    <span className="badge bg-info-subtle text-dark border border-info-subtle">
                                                        {it.quarter}
                                                    </span>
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
