import React, { useState, useEffect, useCallback } from "react";
import useAxios from "../../utils/useAxios";

function CompetencyTable({ title, subtitle, iconClass, items }) {
    return (
        <div className="mb-4">
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center mb-2 gap-1">
                <div>
                    <h5 className="mb-0 fw-semibold d-flex align-items-center gap-2" style={{ fontSize: "1rem" }}>
                        <i className={iconClass}></i>
                        <span>{title}</span>
                    </h5>
                    {subtitle && <p className="text-muted small mb-0 mt-1">{subtitle}</p>}
                </div>
            </div>

            <div className="table-responsive border rounded-3 bg-white">
                <table className="table table-hover align-middle mb-0" style={{ fontSize: "0.875rem" }}>
                    <thead className="table-light">
                        <tr>
                            <th>Aspek Kompetensi</th>
                            <th className="text-center" style={{ width: "120px" }}>Nilai Pegawai</th>
                            <th className="text-center" style={{ width: "130px" }}>Standar Minimal</th>
                            <th className="text-center" style={{ width: "100px" }}>Gap</th>
                            <th className="text-center" style={{ width: "150px" }}>Status</th>
                        </tr>
                    </thead>
                    <tbody>
                        {items.map((item) => {
                            const hasScore = item.nilai !== null && item.nilai !== undefined;
                            const isMet = item.status === "memenuhi";
                            const isDeficit = item.status === "kurang";

                            let gapBadgeClass = "bg-secondary-subtle text-secondary";
                            let gapLabel = "-";
                            if (hasScore && item.gap !== null) {
                                if (item.gap > 0) {
                                    gapBadgeClass = "bg-success-subtle text-success";
                                    gapLabel = `+${item.gap}`;
                                } else if (item.gap === 0) {
                                    gapBadgeClass = "bg-success-subtle text-success";
                                    gapLabel = "0";
                                } else {
                                    gapBadgeClass = "bg-danger-subtle text-danger";
                                    gapLabel = `${item.gap}`;
                                }
                            }

                            return (
                                <tr key={item.id || item.nama}>
                                    <td>
                                        <div className="fw-medium text-dark">
                                            {item.nama}
                                            {item.kode && (
                                                <span className="ms-2 badge bg-light text-secondary border font-monospace">
                                                    {item.kode}
                                                </span>
                                            )}
                                        </div>
                                    </td>
                                    <td className="text-center">
                                        {hasScore ? (
                                            <span className="fw-semibold text-dark">
                                                {item.nilai} <span className="text-muted fw-normal">/ {item.max_nilai}</span>
                                            </span>
                                        ) : (
                                            <span className="text-muted fst-italic">-</span>
                                        )}
                                    </td>
                                    <td className="text-center">
                                        <span className="fw-medium text-secondary">
                                            {item.standar_minimal} <span className="text-muted fw-normal">/ {item.max_nilai}</span>
                                        </span>
                                    </td>
                                    <td className="text-center">
                                        <span className={`badge ${gapBadgeClass} px-2 py-1 font-monospace`}>
                                            {gapLabel}
                                        </span>
                                    </td>
                                    <td className="text-center">
                                        {isMet && (
                                            <span className="badge bg-success-subtle text-success border border-success-subtle">
                                                <i className="fas fa-check-circle me-1"></i>Memenuhi
                                            </span>
                                        )}
                                        {isDeficit && (
                                            <span className="badge bg-danger-subtle text-danger border border-danger-subtle">
                                                <i className="fas fa-exclamation-triangle me-1"></i>Perlu Peningkatan
                                            </span>
                                        )}
                                        {!isMet && !isDeficit && (
                                            <span className="badge bg-light text-muted border">
                                                Belum Dinilai
                                            </span>
                                        )}
                                    </td>
                                </tr>
                            );
                        })}
                        {items.length === 0 && (
                            <tr>
                                <td colSpan={5} className="text-center text-muted py-3">
                                    Tidak ada data aspek kompetensi.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}

/**
 * Displays SIMANTAP competency scores and PermenpanRB No. 38/2017 gap analysis
 * for internal Setjen DPD RI employees on the Student Profile page.
 */
function CompetencyGapSection({ userId }) {
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState("");
    const [data, setData] = useState(null);
    const [targetJenjang, setTargetJenjang] = useState("");

    const fetchCompetencyGap = useCallback(async (forceRefresh = false, targetOverride = targetJenjang) => {
        if (!userId) {
            setLoading(false);
            return;
        }
        if (forceRefresh) {
            setRefreshing(true);
        } else if (!data) {
            setLoading(true);
        } else {
            setRefreshing(true);
        }
        setError("");
        try {
            const params = new URLSearchParams();
            if (forceRefresh) params.set("refresh", "true");
            if (targetOverride) params.set("target_jenjang", targetOverride);
            const qs = params.toString();
            const url = qs ? `user/competency-gap/${userId}/?${qs}` : `user/competency-gap/${userId}/`;
            const res = await useAxios.get(url);
            setData(res.data || null);
        } catch (err) {
            const msg =
                err?.response?.data?.error ||
                err?.response?.data?.detail ||
                "Gagal memuat data standar dan gap kompetensi dari SIMANTAP.";
            setError(msg);
        } finally {
            setLoading(false);
            setRefreshing(false);
        }
    }, [userId, targetJenjang]);

    useEffect(() => {
        fetchCompetencyGap(false, targetJenjang);
    }, [userId, targetJenjang]);

    if (loading) {
        return (
            <div className="text-center py-5">
                <div className="spinner-border text-primary mb-2" role="status">
                    <span className="visually-hidden">Memuat...</span>
                </div>
                <p className="text-muted small mb-0">Mengambil data kompetensi dari SIMANTAP...</p>
            </div>
        );
    }

    if (error) {
        return (
            <div className="alert alert-warning d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-3">
                <div>
                    <i className="fas fa-triangle-exclamation me-2"></i>
                    <span>{error}</span>
                </div>
                <button
                    type="button"
                    className="btn btn-sm btn-outline-dark"
                    onClick={() => fetchCompetencyGap(true)}
                    disabled={refreshing}
                >
                    <i className="fas fa-rotate-right me-1"></i> Coba Lagi
                </button>
            </div>
        );
    }

    if (!data || !data.available) {
        return (
            <div className="alert alert-info mb-0">
                <i className="fas fa-info-circle me-2"></i>
                {data?.reason || "Data gap kompetensi tidak tersedia untuk akun ini."}
            </div>
        );
    }

    const summary = data.summary || { total_aspek: 0, dinilai: 0, memenuhi: 0, kurang: 0 };
    const jenjangOptions = Array.isArray(data.jenjang_options) ? data.jenjang_options : [];

    return (
        <div className="tab-pane-content fade-in">
            <div className="section-intro-bar d-flex flex-column flex-md-row justify-content-between align-items-md-center gap-2">
                <div>
                    <h4 className="section-heading">
                        <i className="fas fa-chart-bar me-2 text-teal"></i>
                        Standar &amp; Gap Kompetensi Pegawai
                    </h4>
                    <p className="section-subtext mb-0">
                        Perbandingan nilai kompetensi SIMANTAP terhadap standar minimal Jenjang Jabatan (PermenpanRB No. 38/2017) dan nilai tengah potensi talenta.
                    </p>
                </div>
                <button
                    type="button"
                    className="btn btn-sm btn-outline-secondary align-self-start align-self-md-center"
                    onClick={() => fetchCompetencyGap(true)}
                    disabled={refreshing}
                >
                    <i className={`fas fa-rotate-right me-1 ${refreshing ? "fa-spin" : ""}`}></i>
                    {refreshing ? "Menyegarkan..." : "Segarkan Data"}
                </button>
            </div>

            <div className="p-3 rounded-3 border bg-light mb-3">
                <div className="row g-2 align-items-center">
                    <div className="col-md-5 col-12">
                        <label htmlFor="targetJenjangSelect" className="compact-label mb-1">
                            <i className="fas fa-bullseye me-1 text-teal"></i>
                            Bandingkan dengan Jenjang Jabatan
                        </label>
                        <div className="text-muted" style={{ fontSize: "0.78rem" }}>
                            Pilih jenjang jabatan yang ingin dituju untuk melihat simulasi gap kompetensinya.
                        </div>
                    </div>
                    <div className="col-md-7 col-12 d-flex gap-2 align-items-center">
                        <select
                            id="targetJenjangSelect"
                            className="form-select form-select-sm"
                            value={targetJenjang}
                            onChange={(e) => setTargetJenjang(e.target.value)}
                            disabled={refreshing}
                        >
                            <option value="">
                                Jenjang Jabatan Saat Ini ({data.jenjang_jabatan || "Belum disinkronkan"})
                            </option>
                            {jenjangOptions.map((opt) => (
                                <option key={opt.key} value={opt.key}>
                                    {opt.label}
                                </option>
                            ))}
                        </select>
                        {targetJenjang && (
                            <button
                                type="button"
                                className="btn btn-sm btn-outline-secondary text-nowrap"
                                onClick={() => setTargetJenjang("")}
                                disabled={refreshing}
                                title="Kembali ke jenjang jabatan saat ini"
                            >
                                Reset
                            </button>
                        )}
                    </div>
                </div>
                {data.is_target_simulation && (
                    <div className="mt-2 pt-2 border-top small text-primary d-flex align-items-center gap-2">
                        <i className="fas fa-flask"></i>
                        <span>
                            Mode simulasi target: menampilkan gap terhadap standar <strong>{data.standar_jenjang_label}</strong>.
                        </span>
                    </div>
                )}
            </div>

            {!data.found_in_simantap && (
                <div className="alert alert-warning mb-3">
                    <i className="fas fa-user-slash me-2"></i>
                    Data penilaian pegawai dengan NIP <strong>{data.nip}</strong> belum ditemukan di SIMANTAP. Standar minimal tetap ditampilkan sebagai acuan.
                </div>
            )}

            <div className="row g-2 mb-3">
                <div className="col-md-4 col-12">
                    <div className="p-3 rounded-3 border bg-light h-100">
                        <div className="text-muted small">Acuan Jenjang Jabatan</div>
                        <div className="fw-semibold text-dark mt-1">
                            {data.jenjang_jabatan || "Belum disinkronkan"}
                        </div>
                        <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                            Standar: {data.standar_jenjang_label}
                        </div>
                    </div>
                </div>
                <div className="col-md-4 col-6">
                    <div className="p-3 rounded-3 border bg-success-subtle h-100">
                        <div className="text-success small">Memenuhi Standar</div>
                        <div className="fs-4 fw-bold text-success mt-1">
                            {summary.memenuhi} <span className="fs-6 fw-normal">/ {summary.total_aspek}</span>
                        </div>
                        <div className="text-success small">Aspek kompetensi</div>
                    </div>
                </div>
                <div className="col-md-4 col-6">
                    <div className="p-3 rounded-3 border bg-danger-subtle h-100">
                        <div className="text-danger small">Perlu Peningkatan (Gap &lt; 0)</div>
                        <div className="fs-4 fw-bold text-danger mt-1">
                            {summary.kurang} <span className="fs-6 fw-normal">/ {summary.total_aspek}</span>
                        </div>
                        <div className="text-danger small">Prioritas pengembangan</div>
                    </div>
                </div>
            </div>

            {data.kinerja_talenta && (
                <div className="row g-2 mb-4">
                    <div className="col-md-4 col-12">
                        <div className="p-3 rounded-3 border bg-info-subtle h-100">
                            <div className="text-info-emphasis small">Predikat SKP &amp; Nilai Kinerja (SIMANTAP)</div>
                            <div className="fw-bold text-dark mt-1">
                                {data.kinerja_talenta.skp?.predikat || "Belum Dinilai"}
                                {data.kinerja_talenta.skp?.nilai !== null && data.kinerja_talenta.skp?.nilai !== undefined
                                    ? ` (${data.kinerja_talenta.skp.nilai})`
                                    : ""}
                            </div>
                            <div className="text-info-emphasis" style={{ fontSize: "0.75rem" }}>
                                Nilai Kinerja Total: <strong>{data.kinerja_talenta.nilai_kinerja ?? "-"}</strong>
                                {data.kinerja_talenta.kinerja_level ? ` (${data.kinerja_talenta.kinerja_level})` : ""}
                            </div>
                        </div>
                    </div>
                    <div className="col-md-4 col-6">
                        <div className={`p-3 rounded-3 border h-100 ${data.kinerja_talenta.is_mapped ? "bg-success-subtle" : "bg-warning-subtle"}`}>
                            <div className={`small ${data.kinerja_talenta.is_mapped ? "text-success" : "text-warning-emphasis"}`}>
                                Status Pemetaan SIMANTAP
                            </div>
                            <div className="fw-bold text-dark mt-1">
                                {data.kinerja_talenta.is_mapped ? "Sudah Pemetaan" : "Belum Pemetaan"}
                            </div>
                            <div className="text-muted" style={{ fontSize: "0.75rem" }}>
                                {data.kinerja_talenta.status_pemetaan}
                            </div>
                        </div>
                    </div>
                    <div className="col-md-4 col-6">
                        <div className="p-3 rounded-3 border bg-primary-subtle h-100">
                            <div className="text-primary small">Kotak Talenta (9-Box SIMANTAP)</div>
                            <div className="fw-bold text-primary mt-1">
                                {data.kinerja_talenta.kotak_talenta
                                    ? `Kotak ${data.kinerja_talenta.kotak_talenta}`
                                    : "Belum Dipetakan"}
                            </div>
                            <div className="text-dark" style={{ fontSize: "0.75rem" }}>
                                {data.kinerja_talenta.kotak_label}
                                {data.kinerja_talenta.nilai_potensial !== null && data.kinerja_talenta.nilai_potensial !== undefined
                                    ? ` • Pot: ${data.kinerja_talenta.nilai_potensial} / Kin: ${data.kinerja_talenta.nilai_kinerja ?? "-"}`
                                    : ""}
                            </div>
                        </div>
                    </div>
                </div>
            )}

            <CompetencyTable
                title="Kompetensi Manajerial dan Sosial Kultural"
                subtitle="Standar minimal mengacu pada PermenpanRB No. 38/2017 sesuai jenjang jabatan pegawai."
                iconClass="fas fa-shield-halved text-primary"
                items={data.manajerial_soskul || []}
            />

            <CompetencyTable
                title="Penilaian Potensi Talenta"
                subtitle="Aspek tanpa standar PermenpanRB menggunakan nilai tengah skala maksimal sebagai standar minimal (2,5 dari 5)."
                iconClass="fas fa-star text-warning"
                items={data.potensi_talenta || []}
            />
        </div>
    );
}

export default CompetencyGapSection;
