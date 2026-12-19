import React, { useState, useEffect, useMemo } from "react";
import apiInstance from "../../utils/axios";
import "./KirkpatrickLevel2AnalyticsView.css";

function KirkpatrickLevel2AnalyticsView({ courseId, courseTitle }) {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState("");
    const [debouncedSearch, setDebouncedSearch] = useState("");
    const [filterCategory, setFilterCategory] = useState("all"); // 'all' | 'high' | 'medium' | 'low' | 'pending'
    const [currentPage, setCurrentPage] = useState(1);
    const pageSize = 25;

    useEffect(() => {
        const timer = setTimeout(() => {
            const trimmed = searchTerm.trim();
            if (trimmed !== debouncedSearch) {
                setCurrentPage(1);
                setDebouncedSearch(trimmed);
            }
        }, 300);
        return () => clearTimeout(timer);
    }, [searchTerm, debouncedSearch]);

    useEffect(() => {
        let isMounted = true;
        const fetchLevel2Analytics = async () => {
            if (!courseId) return;
            try {
                if (!data) setLoading(true);
                const params = {
                    page: currentPage,
                    page_size: pageSize,
                };
                if (debouncedSearch) params.search = debouncedSearch;
                if (filterCategory && filterCategory !== "all") params.category = filterCategory;

                const res = await apiInstance.get(`course/kirkpatrick-level2-analytics/${courseId}/`, { params });
                if (isMounted && res.data) {
                    setData(res.data);
                }
            } catch (err) {
                console.error("Gagal memuat analitik evaluasi Kirkpatrick Level 2:", err);
            } finally {
                if (isMounted) setLoading(false);
            }
        };

        fetchLevel2Analytics();
        return () => {
            isMounted = false;
        };
    }, [courseId, currentPage, pageSize, debouncedSearch, filterCategory]);

    // Roster sudah terfilter & terpaginasi dari backend
    const filteredRoster = useMemo(() => {
        if (!data?.students_roster) return [];
        return data.students_roster;
    }, [data]);

    // Ekspor CSV Roster Lengkap (ambil seluruh baris terfilter tanpa paginasi)
    const handleExportCSV = async () => {
        let exportRows = filteredRoster;
        try {
            if ((data?.roster_total || 0) > filteredRoster.length) {
                const params = {};
                if (debouncedSearch) params.search = debouncedSearch;
                if (filterCategory && filterCategory !== "all") params.category = filterCategory;
                const fullRes = await apiInstance.get(`course/kirkpatrick-level2-analytics/${courseId}/`, { params });
                if (Array.isArray(fullRes.data?.students_roster)) {
                    exportRows = fullRes.data.students_roster;
                }
            }
        } catch (err) {
            console.error("Fallback ekspor CSV halaman aktif:", err);
        }
        if (!exportRows.length) return;
        const headers = ["No", "Nama Pegawai", "NIP", "Unit Kerja", "Progres Kursus", "Pre-Test", "Post-Test", "Delta (Poin)", "N-Gain (%)", "Status Efektivitas"];
        const rows = exportRows.map((s, idx) => [
            idx + 1,
            `"${s.full_name || "-"}"`,
            `"${s.nip || "-"}"`,
            `"${s.unit_kerja || "-"}"`,
            `${s.completion_percentage}%`,
            s.pre_test_score !== null ? s.pre_test_score : "-",
            s.post_test_score !== null ? s.post_test_score : "-",
            s.raw_gain !== null ? (s.raw_gain > 0 ? `+${s.raw_gain}` : s.raw_gain) : "-",
            s.normalized_gain !== null ? `${s.normalized_gain}%` : "-",
            `"${s.gain_status}"`
        ]);

        const csvContent = "data:text/csv;charset=utf-8," + [headers.join(","), ...rows.map(e => e.join(","))].join("\n");
        const encodedUri = encodeURI(csvContent);
        const link = document.createElement("a");
        link.setAttribute("href", encodedUri);
        link.setAttribute("download", `Rekap_Kirkpatrick_Level2_${courseId}_${new Date().toISOString().slice(0, 10)}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    };

    if (loading) {
        return (
            <div className="text-center py-5">
                <div className="spinner-border text-success mb-3"></div>
                <p className="text-muted small">Memuat Analisis Hasil Belajar & N-Gain Hake (Kirkpatrick Level 2)...</p>
            </div>
        );
    }

    const totalEnrolled = data?.total_enrolled || 0;
    const hasPrePost = data?.has_pre_post;
    const preAvg = data?.pre_test_stats?.avg_score || 0;
    const postAvg = data?.post_test_stats?.avg_score || 0;
    const rawGainAvg = data?.n_gain_stats?.avg_gain_score || 0;
    const nGainAvg = data?.n_gain_stats?.avg_normalized_gain || 0;
    const compIndex = data?.composite_learning_index || 0;
    const compPredicate = data?.composite_predicate || "Belum Ada Data";
    const classEffectiveness = data?.n_gain_stats?.class_effectiveness || "Belum Terukur";
    const highCount = data?.n_gain_stats?.high_count || 0;
    const mediumCount = data?.n_gain_stats?.medium_count || 0;
    const lowCount = data?.n_gain_stats?.low_count || 0;
    const pendingCount = data?.n_gain_stats?.pending_count || 0;

    const getEffectivenessBadge = (eff) => {
        if (eff.includes("Tinggi")) return "bg-success text-white";
        if (eff.includes("Sedang")) return "bg-primary text-white";
        if (eff.includes("Terbatas") || eff.includes("Rendah")) return "bg-warning text-dark";
        return "bg-secondary text-white";
    };

    const getPredicateBadge = (pred) => {
        if (pred.includes("Sangat Unggul")) return "bg-success text-white";
        if (pred.includes("Memuaskan")) return "bg-primary text-white";
        if (pred.includes("Cukup")) return "bg-warning text-dark";
        return "bg-danger text-white";
    };

    return (
        <div className="kirkpatrick-level2-container">
            {/* 1. Header Banner Standar SDM DPD RI & LAN RI */}
            <div className="kpa2-header-banner mb-3 d-flex flex-wrap justify-content-between align-items-center gap-2">
                <div className="d-flex align-items-center gap-2">
                    <i className="fas fa-brain fs-5 text-light"></i>
                    <div>
                        <h6 className="mb-0 fw-bold text-white">
                            Evaluasi Pelatihan Kirkpatrick Level 2: Capaian Hasil Belajar & Penguasaan Kompetensi
                        </h6>
                        <small className="text-white-50" style={{ fontSize: "0.75rem" }}>
                            Metodologi Baku Hake's Normalized Gain (N-Gain) • Standar Bagian Pengembangan SDM Setjen DPD RI & Lembaga Administrasi Negara (LAN RI)
                        </small>
                    </div>
                </div>
                <div className="d-flex align-items-center gap-2">
                    <span className="kpa2-badge-lan">
                        <i className="fas fa-certificate me-1"></i> LAN RI Standard
                    </span>
                    <button
                        className="btn btn-sm btn-light py-1 px-2 fw-semibold text-dark shadow-sm"
                        onClick={handleExportCSV}
                        title="Unduh rekapitulasi capaian hasil belajar ke CSV"
                    >
                        <i className="fas fa-file-csv text-success me-1"></i> Ekspor CSV
                    </button>
                </div>
            </div>

            {/* Warning jika modul kuis belum memiliki Pre & Post-Test */}
            {!hasPrePost && (
                <div className="alert alert-warning d-flex align-items-center gap-3 py-2 px-3 mb-4" role="alert" style={{ fontSize: "0.85rem" }}>
                    <i className="fas fa-exclamation-triangle fs-4 text-warning"></i>
                    <div>
                        <strong>Pemberitahuan Kurikulum:</strong> Kursus ini belum menyertakan Ujian Awal & Akhir (Pre-Test & Post-Test) dengan tipe <code>pre_post_test</code>.
                        Pengukuran N-Gain Hake memerlukan data baseline sebelum dan sesudah diklat untuk menghitung peningkatan kompetensi secara presisi.
                    </div>
                </div>
            )}

            {totalEnrolled === 0 ? (
                <div className="kpa2-empty-state text-center p-5">
                    <div className="kpa2-empty-icon-wrap mx-auto mb-3">
                        <i className="fas fa-users-slash fs-2"></i>
                    </div>
                    <h6 className="fw-bold text-dark">Belum Ada Peserta Terdaftar</h6>
                    <p className="text-muted small mb-0">
                        Belum ada pegawai atau aparatur Setjen DPD RI yang terdaftar pada pelatihan ini.
                    </p>
                </div>
            ) : (
                <>
                    {/* 2. Executive KPI Cards (Row 1) */}
                    <div className="row g-3 mb-3">
                        {/* Card 1: Komparasi Nilai Pre-Test vs Post-Test */}
                        <div className="col-12 col-md-6 col-lg-3">
                            <div className="kpa2-hero-card">
                                <div className="d-flex justify-content-between align-items-center">
                                    <span className="kpa2-card-subtitle">Baseline vs Ujian Akhir</span>
                                    <div className="kpa2-card-icon-pill" style={{ background: "#ecfdf5", color: "#059669" }}>
                                        <i className="fas fa-exchange-alt"></i>
                                    </div>
                                </div>
                                <div className="kpa2-pre-post-flow mt-2">
                                    <div className="kpa2-score-box flex-fill">
                                        <div className="kpa2-score-box-label">Pre-Test</div>
                                        <div className="kpa2-score-box-val">{preAvg.toFixed(1)}</div>
                                    </div>
                                    <i className="fas fa-arrow-right text-muted"></i>
                                    <div className="kpa2-score-box flex-fill">
                                        <div className="kpa2-score-box-label">Post-Test</div>
                                        <div className="kpa2-score-box-val text-success">{postAvg.toFixed(1)}</div>
                                    </div>
                                </div>
                                <div className="d-flex justify-content-between align-items-center pt-2 border-top border-dashed">
                                    <small className="text-muted" style={{ fontSize: "0.75rem" }}>Lonjakan Rerata</small>
                                    <span className={`kpa2-delta-badge ${rawGainAvg >= 0 ? "bg-success text-white" : "bg-danger text-white"}`}>
                                        {rawGainAvg >= 0 ? `+${rawGainAvg.toFixed(1)}` : rawGainAvg.toFixed(1)} Poin
                                    </span>
                                </div>
                            </div>
                        </div>

                        {/* Card 2: Skor N-Gain Hake & Efektivitas Kelas */}
                        <div className="col-12 col-md-6 col-lg-3">
                            <div className="kpa2-hero-card">
                                <div className="d-flex justify-content-between align-items-center">
                                    <span className="kpa2-card-subtitle">Indeks N-Gain Hake</span>
                                    <div className="kpa2-card-icon-pill" style={{ background: "#eff6ff", color: "#2563eb" }}>
                                        <i className="fas fa-chart-line"></i>
                                    </div>
                                </div>
                                <div className="my-2">
                                    <div className="kpa2-big-number text-primary">
                                        {nGainAvg.toFixed(1)}<span className="kpa2-max-num">%</span>
                                    </div>
                                    <div>
                                        <span className={`badge ${getEffectivenessBadge(classEffectiveness)} py-1 px-2`} style={{ fontSize: "0.74rem" }}>
                                            {classEffectiveness}
                                        </span>
                                    </div>
                                </div>
                                <div className="pt-2 border-top border-dashed">
                                    <small className="text-muted" style={{ fontSize: "0.73rem" }}>
                                        Efektif tinggi jika <i>g</i> ≥ 70%, sedang 30-70%
                                    </small>
                                </div>
                            </div>
                        </div>

                        {/* Card 3: Indeks Mutu Pembelajaran Komposit */}
                        <div className="col-12 col-md-6 col-lg-3">
                            <div className="kpa2-hero-card">
                                <div className="d-flex justify-content-between align-items-center">
                                    <span className="kpa2-card-subtitle">Indeks Mutu Belajar</span>
                                    <div className="kpa2-card-icon-pill" style={{ background: "#f5f3ff", color: "#7c3aed" }}>
                                        <i className="fas fa-award"></i>
                                    </div>
                                </div>
                                <div className="my-2">
                                    <div className="kpa2-big-number text-purple" style={{ color: "#7c3aed" }}>
                                        {compIndex.toFixed(1)}<span className="kpa2-max-num">/100</span>
                                    </div>
                                    <div>
                                        <span className={`badge ${getPredicateBadge(compPredicate)} py-1 px-2`} style={{ fontSize: "0.74rem" }}>
                                            {compPredicate}
                                        </span>
                                    </div>
                                </div>
                                <div className="pt-2 border-top border-dashed">
                                    <small className="text-muted" style={{ fontSize: "0.73rem" }}>
                                        Bobot: N-Gain (40%), Post (30%), Lulus (20%), Tuntas (10%)
                                    </small>
                                </div>
                            </div>
                        </div>

                        {/* Card 4: Tingkat Kelulusan & Ketuntasan */}
                        <div className="col-12 col-md-6 col-lg-3">
                            <div className="kpa2-hero-card">
                                <div className="d-flex justify-content-between align-items-center">
                                    <span className="kpa2-card-subtitle">Kelulusan & Ketuntasan</span>
                                    <div className="kpa2-card-icon-pill" style={{ background: "#fef3c7", color: "#d97706" }}>
                                        <i className="fas fa-user-graduate"></i>
                                    </div>
                                </div>
                                <div className="my-2">
                                    <div className="d-flex align-items-baseline gap-2">
                                        <div className="fs-3 fw-bold text-dark">{data?.post_test_stats?.passing_rate || 0}%</div>
                                        <small className="text-muted">Kelulusan Post-Test</small>
                                    </div>
                                    <div className="d-flex align-items-baseline gap-2 mt-1">
                                        <div className="fs-5 fw-bold text-success">{data?.completion_rate || 0}%</div>
                                        <small className="text-muted">Ketuntasan Materi Kursus</small>
                                    </div>
                                </div>
                                <div className="pt-2 border-top border-dashed">
                                    <small className="text-muted" style={{ fontSize: "0.73rem" }}>
                                        {data?.post_test_stats?.passed_count || 0} dari {data?.post_test_stats?.takers || 0} peserta lulus batas passing grade ({data?.passing_score || 70})
                                    </small>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* 3. Distribusi Efektivitas & Rekomendasi Kurikulum (Row 2) */}
                    <div className="row g-3 mb-3">
                        {/* Sebaran Kategori N-Gain */}
                        <div className="col-12 col-lg-7">
                            <div className="card border-0 shadow-sm p-3 h-100">
                                <h6 className="fw-bold text-dark mb-2" style={{ fontSize: "0.85rem" }}>
                                    <i className="fas fa-layer-group text-primary me-2"></i>
                                    Distribusi Efektivitas Belajar Peserta (Hake's Criteria)
                                </h6>
                                <div className="row g-2">
                                    <div className="col-6 col-sm-3">
                                        <div className="kpa2-dist-card">
                                            <div className="kpa2-dist-icon" style={{ background: "#dcfce7", color: "#15803d" }}>
                                                <i className="fas fa-arrow-up"></i>
                                            </div>
                                            <div className="kpa2-dist-content">
                                                <div className="kpa2-dist-label">Tinggi</div>
                                                <div className="kpa2-dist-count text-success">{highCount}</div>
                                                <div className="kpa2-dist-sub">g ≥ 70%</div>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="col-6 col-sm-3">
                                        <div className="kpa2-dist-card">
                                            <div className="kpa2-dist-icon" style={{ background: "#dbeafe", color: "#1d4ed8" }}>
                                                <i className="fas fa-check"></i>
                                            </div>
                                            <div className="kpa2-dist-content">
                                                <div className="kpa2-dist-label">Sedang</div>
                                                <div className="kpa2-dist-count text-primary">{mediumCount}</div>
                                                <div className="kpa2-dist-sub">30% ≤ g &lt; 70%</div>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="col-6 col-sm-3">
                                        <div className="kpa2-dist-card">
                                            <div className="kpa2-dist-icon" style={{ background: "#fef3c7", color: "#b45309" }}>
                                                <i className="fas fa-exclamation"></i>
                                            </div>
                                            <div className="kpa2-dist-content">
                                                <div className="kpa2-dist-label">Terbatas</div>
                                                <div className="kpa2-dist-count text-warning">{lowCount}</div>
                                                <div className="kpa2-dist-sub">g &lt; 30%</div>
                                            </div>
                                        </div>
                                    </div>
                                    <div className="col-6 col-sm-3">
                                        <div className="kpa2-dist-card">
                                            <div className="kpa2-dist-icon" style={{ background: "#f1f5f9", color: "#64748b" }}>
                                                <i className="fas fa-clock"></i>
                                            </div>
                                            <div className="kpa2-dist-content">
                                                <div className="kpa2-dist-label">Menunggu</div>
                                                <div className="kpa2-dist-count text-secondary">{pendingCount}</div>
                                                <div className="kpa2-dist-sub">Belum Ujian</div>
                                            </div>
                                        </div>
                                    </div>
                                </div>

                                {/* Progress Bar Visual Sebaran */}
                                {totalEnrolled > 0 && (
                                    <div className="mt-3">
                                        <div className="progress" style={{ height: "10px", borderRadius: "5px" }}>
                                            <div
                                                className="progress-bar bg-success"
                                                role="progressbar"
                                                style={{ width: `${(highCount / totalEnrolled) * 100}%` }}
                                                title={`Tinggi: ${highCount} orang`}
                                            ></div>
                                            <div
                                                className="progress-bar bg-primary"
                                                role="progressbar"
                                                style={{ width: `${(mediumCount / totalEnrolled) * 100}%` }}
                                                title={`Sedang: ${mediumCount} orang`}
                                            ></div>
                                            <div
                                                className="progress-bar bg-warning"
                                                role="progressbar"
                                                style={{ width: `${(lowCount / totalEnrolled) * 100}%` }}
                                                title={`Terbatas: ${lowCount} orang`}
                                            ></div>
                                            <div
                                                className="progress-bar bg-secondary"
                                                role="progressbar"
                                                style={{ width: `${(pendingCount / totalEnrolled) * 100}%` }}
                                                title={`Menunggu: ${pendingCount} orang`}
                                            ></div>
                                        </div>
                                        <div className="d-flex justify-content-between mt-1 text-muted" style={{ fontSize: "0.72rem" }}>
                                            <span>Hijau: Efektivitas Tinggi</span>
                                            <span>Biru: Sedang</span>
                                            <span>Kuning: Terbatas</span>
                                            <span>Abu-abu: Belum Lengkap</span>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Rekomendasi Kurikulum Otomatis */}
                        <div className="col-12 col-lg-5">
                            <div className="kpa2-recom-card h-100 d-flex flex-direction-column justify-content-between">
                                <div>
                                    <div className="d-flex align-items-center gap-2 mb-2">
                                        <i className="fas fa-lightbulb text-success fs-5"></i>
                                        <h6 className="fw-bold mb-0 text-success" style={{ fontSize: "0.88rem" }}>
                                            Rekomendasi Tindak Lanjut Kurikulum
                                        </h6>
                                    </div>
                                    <div className="mt-2">
                                        {data?.recommendations && data.recommendations.length > 0 ? (
                                            data.recommendations.map((rec, i) => (
                                                <div key={i} className="kpa2-recom-item">
                                                    <i className="fas fa-check-circle mt-1 flex-shrink-0" style={{ fontSize: "0.8rem" }}></i>
                                                    <span>{rec}</span>
                                                </div>
                                            ))
                                        ) : (
                                            <p className="text-muted small mb-0">Belum ada rekomendasi kurikulum.</p>
                                        )}
                                    </div>
                                </div>
                                <div className="mt-2 pt-2 border-top border-success-subtle">
                                    <small className="text-success-emphasis" style={{ fontSize: "0.72rem" }}>
                                        <i className="fas fa-info-circle me-1"></i> Dianalisis otomatis dari pola lonjakan nilai dan tingkat kelulusan peserta.
                                    </small>
                                </div>
                            </div>
                        </div>
                    </div>

                    {/* 4. Roster Komparasi Capaian Hasil Belajar Per Aparatur */}
                    <div className="kpa2-roster-card">
                        <div className="kpa2-roster-header d-flex flex-wrap justify-content-between align-items-center gap-2">
                            <div>
                                <h6 className="fw-bold text-dark mb-0" style={{ fontSize: "0.88rem" }}>
                                    <i className="fas fa-user-check text-success me-2"></i>
                                    Roster Komparasi Hasil Belajar Peserta ({data?.roster_total ?? filteredRoster.length} dari {totalEnrolled} pegawai)
                                </h6>
                                <small className="text-muted" style={{ fontSize: "0.74rem" }}>
                                    Pemantauan perolehan kompetensi individual aparatur Setjen DPD RI
                                </small>
                            </div>
                            <div className="d-flex flex-wrap align-items-center gap-2">
                                {/* Search box */}
                                <div className="input-group input-group-sm" style={{ width: "220px" }}>
                                    <span className="input-group-text bg-white border-end-0">
                                        <i className="fas fa-search text-muted"></i>
                                    </span>
                                    <input
                                        type="text"
                                        className="form-control border-start-0"
                                        placeholder="Cari nama, NIP, unit..."
                                        value={searchTerm}
                                        onChange={(e) => setSearchTerm(e.target.value)}
                                    />
                                    {searchTerm && (
                                        <button className="btn btn-outline-secondary" onClick={() => { setSearchTerm(""); setDebouncedSearch(""); setCurrentPage(1); }}>
                                            <i className="fas fa-times"></i>
                                        </button>
                                    )}
                                </div>

                                {/* Category filter */}
                                <select
                                    className="form-select form-select-sm"
                                    style={{ width: "170px" }}
                                    value={filterCategory}
                                    onChange={(e) => { setCurrentPage(1); setFilterCategory(e.target.value); }}
                                >
                                    <option value="all">Semua Efektivitas</option>
                                    <option value="high">Efektivitas Tinggi (g ≥ 70%)</option>
                                    <option value="medium">Efektivitas Sedang (30-70%)</option>
                                    <option value="low">Peningkatan Terbatas (&lt; 30%)</option>
                                    <option value="pending">Menunggu / Belum Ujian</option>
                                </select>
                            </div>
                        </div>

                        <div className="table-responsive">
                            <table className="table kpa2-table mb-0">
                                <thead>
                                    <tr>
                                        <th style={{ width: "40px" }} className="text-center">No</th>
                                        <th>Pegawai / Aparatur</th>
                                        <th>Unit Kerja</th>
                                        <th className="text-center">Ketuntasan</th>
                                        <th className="text-center">Pre-Test</th>
                                        <th className="text-center">Post-Test</th>
                                        <th className="text-center">Lonjakan (Δ)</th>
                                        <th className="text-center">N-Gain (Hake)</th>
                                        <th className="text-center">Status Kelulusan</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {filteredRoster.length > 0 ? (
                                        filteredRoster.map((st, idx) => (
                                            <tr key={st.user_id || idx}>
                                                <td className="text-center text-muted">{(currentPage - 1) * pageSize + idx + 1}</td>
                                                <td>
                                                    <div className="d-flex align-items-center gap-2">
                                                        {st.avatar ? (
                                                            <img src={st.avatar} alt={st.full_name} className="kpa2-avatar-sm" />
                                                        ) : (
                                                            <div className="kpa2-avatar-placeholder">
                                                                {st.full_name ? st.full_name.charAt(0).toUpperCase() : "P"}
                                                            </div>
                                                        )}
                                                        <div>
                                                            <div className="fw-bold text-dark">{st.full_name}</div>
                                                            <small className="text-muted" style={{ fontSize: "0.72rem" }}>
                                                                NIP: {st.nip || "-"}
                                                            </small>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td>
                                                    <span className="text-secondary small">{st.unit_kerja || "-"}</span>
                                                </td>
                                                <td className="text-center">
                                                    <div className="d-flex align-items-center justify-content-center gap-1">
                                                        <span className="fw-semibold small">{st.completion_percentage}%</span>
                                                        {st.is_completed ? (
                                                            <i className="fas fa-check-circle text-success" title="Selesai tuntas"></i>
                                                        ) : (
                                                            <i className="fas fa-spinner fa-spin text-muted" title="Sedang belajar"></i>
                                                        )}
                                                    </div>
                                                </td>
                                                <td className="text-center fw-semibold">
                                                    {st.has_pre ? (
                                                        <span>{st.pre_test_score?.toFixed(1)}</span>
                                                    ) : (
                                                        <span className="text-muted small">Belum</span>
                                                    )}
                                                </td>
                                                <td className="text-center fw-bold">
                                                    {st.has_post ? (
                                                        <span className={st.is_passed ? "text-success" : "text-danger"}>
                                                            {st.post_test_score?.toFixed(1)}
                                                        </span>
                                                    ) : (
                                                        <span className="text-muted small">Belum</span>
                                                    )}
                                                </td>
                                                <td className="text-center">
                                                    {st.raw_gain !== null ? (
                                                        <span className={`badge ${st.raw_gain >= 0 ? "bg-success-subtle text-success" : "bg-danger-subtle text-danger"}`}>
                                                            {st.raw_gain > 0 ? `+${st.raw_gain.toFixed(1)}` : st.raw_gain.toFixed(1)}
                                                        </span>
                                                    ) : (
                                                        <span className="text-muted">-</span>
                                                    )}
                                                </td>
                                                <td className="text-center">
                                                    {st.normalized_gain !== null ? (
                                                        <div>
                                                            <span className="fw-bold text-dark">{st.normalized_gain.toFixed(1)}%</span>
                                                            <div className="kpa2-gain-bar-wrap">
                                                                <div
                                                                    className={`kpa2-gain-bar ${
                                                                        st.normalized_gain >= 70
                                                                            ? "bg-success"
                                                                            : st.normalized_gain >= 30
                                                                            ? "bg-primary"
                                                                            : "bg-warning"
                                                                    }`}
                                                                    style={{ width: `${Math.min(100, st.normalized_gain)}%` }}
                                                                ></div>
                                                            </div>
                                                        </div>
                                                    ) : (
                                                        <span className="text-muted small">-</span>
                                                    )}
                                                </td>
                                                <td className="text-center">
                                                    <span className={`badge bg-${st.gain_badge} py-1 px-2`} style={{ fontSize: "0.72rem" }}>
                                                        {st.gain_status}
                                                    </span>
                                                </td>
                                            </tr>
                                        ))
                                    ) : (
                                        <tr>
                                            <td colSpan="9" className="text-center py-4 text-muted small">
                                                Tidak ada data aparatur yang cocok dengan filter pencarian.
                                            </td>
                                        </tr>
                                    )}
                                </tbody>
                            </table>
                        </div>
                        {(data?.roster_total_pages || 1) > 1 && (
                            <div className="d-flex justify-content-between align-items-center mt-3 pt-2 border-top flex-wrap gap-2">
                                <span className="text-muted small">
                                    Halaman <strong>{data?.roster_page || currentPage}</strong> dari <strong>{data?.roster_total_pages}</strong> ({data?.roster_total ?? filteredRoster.length} peserta)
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
                                        disabled={currentPage >= (data?.roster_total_pages || 1)}
                                        onClick={() => setCurrentPage((p) => Math.min(data?.roster_total_pages || 1, p + 1))}
                                    >
                                        Berikutnya <i className="fas fa-chevron-right ms-1"></i>
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>
                </>
            )}
        </div>
    );
}

export default KirkpatrickLevel2AnalyticsView;
