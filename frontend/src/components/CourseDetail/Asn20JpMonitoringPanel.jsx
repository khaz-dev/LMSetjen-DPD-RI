import React, { useState, useMemo } from "react";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from "recharts";
import { INTERNAL_GROUP_OPTIONS, normalizeWhatsAppPhone } from "./InternalDpdMonitoringPanel";

export function computeAsn20JpStats(records = [], groupBy = "unit_organisasi") {
    const total = records.length;
    let compliant = 0;
    let inProgress = 0;
    let notStarted = 0;
    let totalJpSum = 0;

    const groupMap = {};
    records.forEach((r) => {
        const st = r.status;
        const jp = Number(r.total_jp || 0);
        totalJpSum += jp;

        if (st === "MEMENUHI_SYARAT") compliant += 1;
        else if (st === "SEDANG_BERJALAN") inProgress += 1;
        else notStarted += 1;

        const rawVal = r?.[groupBy];
        const groupKey =
            rawVal && String(rawVal).trim() !== "" && String(rawVal).trim() !== "-"
                ? String(rawVal).trim()
                : "Belum Diisi";

        if (!groupMap[groupKey]) {
            groupMap[groupKey] = {
                name: groupKey,
                total: 0,
                compliant: 0,
                inProgress: 0,
                notStarted: 0,
                totalJp: 0,
            };
        }
        groupMap[groupKey].total += 1;
        groupMap[groupKey].totalJp += jp;
        if (st === "MEMENUHI_SYARAT") groupMap[groupKey].compliant += 1;
        else if (st === "SEDANG_BERJALAN") groupMap[groupKey].inProgress += 1;
        else groupMap[groupKey].notStarted += 1;
    });

    const groups = Object.values(groupMap).map((g) => ({
        ...g,
        complianceRate: g.total > 0 ? Math.round((g.compliant / g.total) * 100) : 0,
        avgJp: g.total > 0 ? Number((g.totalJp / g.total).toFixed(1)) : 0,
        shareOfInternal: total > 0 ? Math.round((g.total / total) * 100) : 0,
    }));

    const pieData = [
        { name: "Sudah Memenuhi (≥ 20 JP)", value: compliant, color: "#10b981", statusKey: "memenuhi_syarat" },
        { name: "Sedang Progress (1–19 JP)", value: inProgress, color: "#f59e0b", statusKey: "sedang_berjalan" },
        { name: "Belum Memulai (0 JP)", value: notStarted, color: "#ef4444", statusKey: "belum_memulai" },
    ];

    return {
        total,
        compliant,
        inProgress,
        notStarted,
        avgJp: total > 0 ? Number((totalJpSum / total).toFixed(1)) : 0,
        complianceRate: total > 0 ? Math.round((compliant / total) * 100) : 0,
        inProgressRate: total > 0 ? Math.round((inProgress / total) * 100) : 0,
        notStartedRate: total > 0 ? Math.round((notStarted / total) * 100) : 0,
        pieData,
        groups,
    };
}

export function buildAsn20JpWhatsAppSingleUrl(record, year = new Date().getFullYear()) {
    const jp = Number(record?.total_jp || 0);
    const gap = Math.max(0, 20 - jp);
    const statusText =
        jp === 0
            ? `belum memulai pembelajaran sama sekali (0 JP) dari target minimal 20 JP Tahun ${year}`
            : `baru mencapai ${jp} JP (kurang ${gap} JP lagi) dari target minimal 20 JP Tahun ${year}`;
    const msg =
        `Yth. Bapak/Ibu ${record?.full_name || "Pegawai"},\n` +
        `Mengingatkan capaian pengembangan kompetensi ASN (Minimal 20 JP/Tahun) di LMS Setjen DPD RI: ` +
        `saat ini Anda ${statusText}. Mohon berkenan untuk mengikuti dan menyelesaikan pelatihan di LMS Setjen DPD RI.\nTerima kasih.`;
    const phone = normalizeWhatsAppPhone(record?.phone);
    return phone
        ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
        : `https://wa.me/?text=${encodeURIComponent(msg)}`;
}

export function buildAsn20JpWhatsAppGroupText(records = [], year = new Date().getFullYear(), groupLabel = "") {
    const pending = records.filter((r) => r.status !== "MEMENUHI_SYARAT");
    const lines = pending.slice(0, 100).map((r, idx) => {
        const stLabel = Number(r.total_jp || 0) === 0 ? "Belum Memulai (0 JP)" : `Progress ${r.total_jp} / 20 JP`;
        return `${idx + 1}. ${r.full_name}${r.nip && r.nip !== "-" ? ` (${r.nip})` : ""} — ${stLabel}`;
    });
    const extraNote = pending.length > 100 ? `\n...dan ${pending.length - 100} pegawai lainnya.` : "";
    return (
        `*Monitoring Capaian Minimal 20 JP/Tahun (${year}) — Setjen DPD RI*\n` +
        (groupLabel ? `Kelompok/Unit: *${groupLabel}*\n` : "") +
        `Daftar pegawai yang belum mencapai 20 JP (${pending.length} orang):\n\n` +
        lines.join("\n") +
        extraNote +
        `\n\nMohon koordinasinya untuk mendorong penyelesaian pelatihan di LMS Setjen DPD RI. Terima kasih.`
    );
}

function Asn20JpMonitoringPanel({
    records = [],
    year,
    groupBy,
    onChangeGroupBy,
    selectedGroupValue,
    onSelectGroupValue,
    statusFilter,
    onChangeStatusFilter,
}) {
    const [groupSearchQuery, setGroupSearchQuery] = useState("");
    const [groupSortBy, setGroupSortBy] = useState("compliant_desc");

    const stats = useMemo(() => computeAsn20JpStats(records, groupBy), [records, groupBy]);

    const filteredAndSortedGroups = useMemo(() => {
        const q = groupSearchQuery.trim().toLowerCase();
        let list = q ? stats.groups.filter((g) => g.name.toLowerCase().includes(q)) : [...stats.groups];

        list.sort((a, b) => {
            if (groupSortBy === "rate_desc") {
                if (b.complianceRate !== a.complianceRate) return b.complianceRate - a.complianceRate;
                return b.total - a.total;
            }
            if (groupSortBy === "rate_asc") {
                if (a.complianceRate !== b.complianceRate) return a.complianceRate - b.complianceRate;
                return b.total - a.total;
            }
            if (groupSortBy === "total_desc") {
                if (b.total !== a.total) return b.total - a.total;
                return b.compliant - a.compliant;
            }
            if (groupSortBy === "avg_jp_desc") {
                if (b.avgJp !== a.avgJp) return b.avgJp - a.avgJp;
                return b.compliant - a.compliant;
            }
            if (groupSortBy === "name_asc") {
                return a.name.localeCompare(b.name);
            }
            if (b.compliant !== a.compliant) return b.compliant - a.compliant;
            if (b.total !== a.total) return b.total - a.total;
            return a.name.localeCompare(b.name);
        });

        return list;
    }, [stats.groups, groupSearchQuery, groupSortBy]);

    return (
        <div className="icl-internal-dashboard mb-3" style={{ borderRadius: "12px", border: "1px solid #ccfbf1" }}>
            <div className="icl-internal-dash-header">
                <div>
                    <h5 className="icl-internal-dash-title">
                        <i className="fas fa-chart-pie text-teal me-2"></i>
                        Dashboard Monitoring & Evaluasi Capaian 20 JP ({year}) — Internal Setjen DPD RI
                    </h5>
                    <p className="icl-internal-dash-subtitle">
                        Pembanding terhadap total <strong>{stats.total}</strong> pegawai aktif Internal Setjen DPD RI:{" "}
                        <span className="badge bg-success-subtle text-success border border-success-subtle me-1">
                            Memenuhi (≥ 20 JP): {stats.compliant} / {stats.total} ({stats.complianceRate}%)
                        </span>
                        <span className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle me-1">
                            Sedang Progress (1–19 JP): {stats.inProgress} ({stats.inProgressRate}%)
                        </span>
                        <span className="badge bg-danger-subtle text-danger border border-danger-subtle">
                            Belum Memulai (0 JP): {stats.notStarted} ({stats.notStartedRate}%)
                        </span>
                    </p>
                </div>
                {selectedGroupValue !== null && (
                    <button
                        type="button"
                        className="btn btn-sm btn-outline-teal fw-semibold"
                        onClick={() => onSelectGroupValue(null)}
                    >
                        <i className="fas fa-filter-circle-xmark me-1"></i>
                        Reset Filter Kelompok: {selectedGroupValue}
                    </button>
                )}
            </div>

            {stats.total === 0 ? (
                <div className="alert alert-light border text-muted mb-0">
                    <i className="fas fa-info-circle me-2"></i>
                    Belum ada data pegawai aktif Internal Setjen DPD RI.
                </div>
            ) : (
                <div className="icl-internal-grid">
                    {/* Left: Pie Chart & 3-Status Legend */}
                    <div className="icl-internal-pie-card">
                        <div className="icl-pie-wrapper">
                            <ResponsiveContainer width="100%" height={210}>
                                <PieChart>
                                    <Pie
                                        data={stats.pieData.filter((d) => d.value > 0)}
                                        cx="50%"
                                        cy="50%"
                                        innerRadius={52}
                                        outerRadius={82}
                                        paddingAngle={3}
                                        dataKey="value"
                                        onClick={(entry) => {
                                            if (entry?.statusKey && onChangeStatusFilter) {
                                                onChangeStatusFilter(
                                                    statusFilter === entry.statusKey ? "all" : entry.statusKey
                                                );
                                            }
                                        }}
                                        style={{ cursor: "pointer" }}
                                    >
                                        {stats.pieData
                                            .filter((d) => d.value > 0)
                                            .map((entry) => (
                                                <Cell key={entry.statusKey} fill={entry.color} />
                                            ))}
                                    </Pie>
                                    <Tooltip
                                        formatter={(value, name) => [
                                            `${value} pegawai (${Math.round((value / stats.total) * 100)}%)`,
                                            name,
                                        ]}
                                    />
                                </PieChart>
                            </ResponsiveContainer>
                            <div className="icl-pie-center-label">
                                <div className="icl-pie-center-val">{stats.complianceRate}%</div>
                                <div className="icl-pie-center-sub">Capai 20 JP</div>
                            </div>
                        </div>

                        <div className="icl-pie-legend-list">
                            {[
                                { key: "memenuhi_syarat", label: "Sudah Menyelesaikan (≥ 20 JP)", color: "#10b981", count: stats.compliant, rate: stats.complianceRate },
                                { key: "sedang_berjalan", label: "Sedang Progress (1–19 JP)", color: "#f59e0b", count: stats.inProgress, rate: stats.inProgressRate },
                                { key: "belum_memulai", label: "Belum Memulai (0 JP)", color: "#ef4444", count: stats.notStarted, rate: stats.notStartedRate },
                            ].map((item) => (
                                <button
                                    key={item.key}
                                    type="button"
                                    className={`icl-pie-legend-item ${statusFilter === item.key ? "active" : ""}`}
                                    onClick={() =>
                                        onChangeStatusFilter &&
                                        onChangeStatusFilter(statusFilter === item.key ? "all" : item.key)
                                    }
                                >
                                    <span className="icl-dot" style={{ backgroundColor: item.color }}></span>
                                    <span className="icl-legend-name">{item.label}</span>
                                    <span className="icl-legend-val">
                                        {item.count} / {stats.total} ({item.rate}%)
                                    </span>
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* Right: Grouping Dropdown, Search/Sort & Group Breakdown List */}
                    <div className="icl-internal-group-card">
                        <div className="icl-group-controls">
                            <select
                                className="form-select form-select-sm icl-group-sort-select"
                                value={groupBy}
                                onChange={(e) => {
                                    onChangeGroupBy(e.target.value);
                                    onSelectGroupValue(null);
                                    setGroupSearchQuery("");
                                }}
                                aria-label="Kelompokkan berdasarkan"
                            >
                                {INTERNAL_GROUP_OPTIONS.map((grp) => (
                                    <option key={grp.key} value={grp.key}>
                                        Kelompok: {grp.label}
                                    </option>
                                ))}
                            </select>

                            <div className="icl-group-search-wrap">
                                <i className="fas fa-search icl-group-search-icon"></i>
                                <input
                                    type="text"
                                    className="form-control form-control-sm icl-group-search-input"
                                    placeholder={`Cari ${INTERNAL_GROUP_OPTIONS.find((o) => o.key === groupBy)?.label || "kelompok"}...`}
                                    value={groupSearchQuery}
                                    onChange={(e) => setGroupSearchQuery(e.target.value)}
                                />
                                {groupSearchQuery && (
                                    <button
                                        type="button"
                                        className="icl-search-clear"
                                        onClick={() => setGroupSearchQuery("")}
                                        title="Hapus pencarian kelompok"
                                    >
                                        <i className="fas fa-times"></i>
                                    </button>
                                )}
                            </div>

                            <select
                                className="form-select form-select-sm icl-group-sort-select"
                                value={groupSortBy}
                                onChange={(e) => setGroupSortBy(e.target.value)}
                            >
                                <option value="compliant_desc">Urut: Capai 20 JP Terbanyak</option>
                                <option value="rate_desc">Urut: Kepatuhan Tertinggi (%)</option>
                                <option value="rate_asc">Urut: Kepatuhan Terendah (%)</option>
                                <option value="avg_jp_desc">Urut: Rata-rata JP Tertinggi</option>
                                <option value="total_desc">Urut: Total Pegawai Terbanyak</option>
                                <option value="name_asc">Urut: Nama A-Z</option>
                            </select>
                        </div>

                        <div className="icl-group-list">
                            {filteredAndSortedGroups.length === 0 ? (
                                <div className="text-center text-muted small py-3">
                                    Tidak ada kelompok yang sesuai dengan pencarian "{groupSearchQuery}".
                                </div>
                            ) : (
                                filteredAndSortedGroups.map((g) => {
                                    const isSelected = selectedGroupValue === g.name;
                                    const compPct = g.total > 0 ? (g.compliant / g.total) * 100 : 0;
                                    const progPct = g.total > 0 ? (g.inProgress / g.total) * 100 : 0;
                                    const notStartedPct = g.total > 0 ? (g.notStarted / g.total) * 100 : 0;

                                    return (
                                        <button
                                            key={g.name}
                                            type="button"
                                            className={`icl-group-row ${isSelected ? "active" : ""}`}
                                            onClick={() => onSelectGroupValue(isSelected ? null : g.name)}
                                            title="Klik untuk memfilter daftar pegawai pada kelompok ini"
                                        >
                                            <div className="icl-group-row-top">
                                                <div className="icl-group-name">
                                                    <span className="fw-semibold">{g.name}</span>
                                                    <span className="icl-group-share">
                                                        {g.shareOfInternal}% dari Internal • Rerata {g.avgJp} JP
                                                    </span>
                                                </div>
                                                <div className="icl-group-ratio">
                                                    <span className="badge bg-success-subtle text-success border border-success-subtle">
                                                        {g.compliant} / {g.total} Memenuhi 20 JP ({g.complianceRate}%)
                                                    </span>
                                                </div>
                                            </div>
                                            <div className="icl-stacked-bar">
                                                {compPct > 0 && (
                                                    <div
                                                        className="icl-bar-seg bg-emerald"
                                                        style={{ width: `${compPct}%` }}
                                                        title={`Memenuhi ≥ 20 JP: ${g.compliant}`}
                                                    ></div>
                                                )}
                                                {progPct > 0 && (
                                                    <div
                                                        className="icl-bar-seg bg-amber"
                                                        style={{ width: `${progPct}%` }}
                                                        title={`Sedang Progress (1-19 JP): ${g.inProgress}`}
                                                    ></div>
                                                )}
                                                {notStartedPct > 0 && (
                                                    <div
                                                        className="icl-bar-seg bg-rose"
                                                        style={{ width: `${notStartedPct}%` }}
                                                        title={`Belum Memulai (0 JP): ${g.notStarted}`}
                                                    ></div>
                                                )}
                                            </div>
                                            <div className="icl-group-row-meta">
                                                <span className="text-success">
                                                    <i className="fas fa-check-circle me-1"></i>{g.compliant} Capai 20 JP
                                                </span>
                                                <span className="text-warning-emphasis">
                                                    <i className="fas fa-spinner me-1"></i>{g.inProgress} Progress (1–19 JP)
                                                </span>
                                                <span className="text-danger">
                                                    <i className="fas fa-clock me-1"></i>{g.notStarted} Belum Mulai (0 JP)
                                                </span>
                                            </div>
                                        </button>
                                    );
                                })
                            )}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

export default Asn20JpMonitoringPanel;
