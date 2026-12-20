import React, { useState, useMemo } from "react";
import { PieChart, Pie, Cell, Tooltip, ResponsiveContainer } from "recharts";

export const INTERNAL_GROUP_OPTIONS = [
    { key: "pangkat_golongan", label: "Pangkat / Golongan Ruang", icon: "fa-layer-group" },
    { key: "unit_langsung", label: "Unit Langsung", icon: "fa-sitemap" },
    { key: "unit_organisasi", label: "Unit Organisasi", icon: "fa-building" },
    { key: "jabatan", label: "Jabatan Saat Ini", icon: "fa-id-badge" },
    { key: "jenjang_jabatan", label: "Jenjang Jabatan", icon: "fa-stairs" },
];

export const getParticipantProgressStatus = (student) => {
    if (student?.completion_stats?.is_enrolled === false) {
        return "not_enrolled";
    }
    if (student?.integrity_check?.has_certificate === true) {
        return "completed";
    }
    const hasStarted = Boolean(
        student?.completion_stats?.has_started ||
        (student?.completion_stats?.completion_percentage || 0) > 0 ||
        student?.learning_stats?.has_pre ||
        student?.learning_stats?.has_post ||
        (student?.quiz_stats?.passed_quizzes || 0) > 0 ||
        (student?.gamification_stats?.completed_games || 0) > 0
    );
    return hasStarted ? "in_progress" : "not_started";
};

export const normalizeWhatsAppPhone = (rawPhone) => {
    if (!rawPhone) return "";
    let digits = String(rawPhone).replace(/[^\d+]/g, "");
    if (digits.startsWith("+")) digits = digits.slice(1);
    if (digits.startsWith("0")) digits = "62" + digits.slice(1);
    return digits.length >= 9 ? digits : "";
};

export const buildWhatsAppSingleUrl = (student, courseTitle = "Pelatihan LMS Setjen DPD RI") => {
    const st = getParticipantProgressStatus(student);
    const statusText =
        st === "not_enrolled"
            ? "tercatat belum mendaftar pada pelatihan ini"
            : st === "not_started"
            ? "sudah terdaftar namun belum memulai pembelajaran"
            : "masih dalam proses penyelesaian menuju sertifikat";
    const msg =
        `Yth. Bapak/Ibu ${student?.full_name || "Pegawai"},\n` +
        `Mengingatkan untuk pelatihan *"${courseTitle}"* di LMS Setjen DPD RI, status Anda saat ini ${statusText}. ` +
        `Mohon berkenan untuk segera mengakses LMS Setjen DPD RI dan menyelesaikannya hingga memperoleh sertifikat.\nTerima kasih.`;
    const phone = normalizeWhatsAppPhone(student?.employee_info?.phone);
    return phone
        ? `https://wa.me/${phone}?text=${encodeURIComponent(msg)}`
        : `https://wa.me/?text=${encodeURIComponent(msg)}`;
};

export const buildWhatsAppGroupText = (students = [], courseTitle = "Pelatihan LMS Setjen DPD RI", groupLabel = "") => {
    const pending = students.filter((s) => getParticipantProgressStatus(s) !== "completed");
    const lines = pending.slice(0, 100).map((s, idx) => {
        const emp = s.employee_info || {};
        const st = getParticipantProgressStatus(s);
        const stLabel =
            st === "not_enrolled"
                ? "Belum Daftar"
                : st === "not_started"
                ? "Terdaftar Belum Mulai"
                : `Progress ${Math.round(s.completion_stats?.completion_percentage ?? 0)}%`;
        return `${idx + 1}. ${s.full_name}${emp.nip && emp.nip !== "-" ? ` (${emp.nip})` : ""} — ${stLabel}`;
    });
    const extraNote = pending.length > 100 ? `\n...dan ${pending.length - 100} pegawai lainnya.` : "";
    return (
        `*Pengingat Penyelesaian Pelatihan — LMS Setjen DPD RI*\n` +
        `Pelatihan: *${courseTitle}*\n` +
        (groupLabel ? `Kelompok/Unit: *${groupLabel}*\n` : "") +
        `Daftar pegawai yang belum memperoleh sertifikat (${pending.length} orang):\n\n` +
        lines.join("\n") +
        extraNote +
        `\n\nMohon koordinasinya untuk segera menyelesaikan pelatihan tersebut. Terima kasih.`
    );
};

export function computeInternalMonitoringStats(students = [], groupBy = "unit_organisasi") {
    const internalStudents = students.filter(
        (s) => (s.employee_info?.user_type || "UMUM").toUpperCase() === "INTERNAL"
    );
    const total = internalStudents.length;
    let completed = 0;
    let inProgress = 0;
    let notStarted = 0;
    let notEnrolled = 0;

    const groupMap = {};
    internalStudents.forEach((s) => {
        const st = getParticipantProgressStatus(s);
        if (st === "completed") completed += 1;
        else if (st === "in_progress") inProgress += 1;
        else if (st === "not_started") notStarted += 1;
        else notEnrolled += 1;

        const rawVal = s.employee_info?.[groupBy];
        const groupKey =
            rawVal && String(rawVal).trim() !== "" && String(rawVal).trim() !== "-"
                ? String(rawVal).trim()
                : "Belum Diisi";

        if (!groupMap[groupKey]) {
            groupMap[groupKey] = {
                name: groupKey,
                total: 0,
                completed: 0,
                inProgress: 0,
                notStarted: 0,
                notEnrolled: 0,
            };
        }
        groupMap[groupKey].total += 1;
        if (st === "completed") groupMap[groupKey].completed += 1;
        else if (st === "in_progress") groupMap[groupKey].inProgress += 1;
        else if (st === "not_started") groupMap[groupKey].notStarted += 1;
        else groupMap[groupKey].notEnrolled += 1;
    });

    const enrolledCount = total - notEnrolled;
    const groups = Object.values(groupMap).map((g) => ({
        ...g,
        completionRate: g.total > 0 ? Math.round((g.completed / g.total) * 100) : 0,
        shareOfInternal: total > 0 ? Math.round((g.total / total) * 100) : 0,
    }));

    const pieData = [
        { name: "Sudah Menyelesaikan (Sertifikat)", value: completed, color: "#10b981", statusKey: "completed" },
        { name: "Sedang Progress", value: inProgress, color: "#f59e0b", statusKey: "in_progress" },
        { name: "Terdaftar, Belum Mulai", value: notStarted, color: "#f97316", statusKey: "not_started" },
        { name: "Belum Mendaftar", value: notEnrolled, color: "#64748b", statusKey: "not_enrolled" },
    ];

    return {
        total,
        enrolledCount,
        completed,
        inProgress,
        notStarted,
        notEnrolled,
        participationRate: total > 0 ? Math.round((enrolledCount / total) * 100) : 0,
        completionRate: total > 0 ? Math.round((completed / total) * 100) : 0,
        inProgressRate: total > 0 ? Math.round((inProgress / total) * 100) : 0,
        notStartedRate: total > 0 ? Math.round((notStarted / total) * 100) : 0,
        notEnrolledRate: total > 0 ? Math.round((notEnrolled / total) * 100) : 0,
        pieData,
        groups,
    };
}

/**
 * Shared Dashboard Monitoring & Evaluasi Internal Setjen DPD RI
 * Digunakan di halaman Evaluasi Instruktur & Evaluasi Admin.
 */
function InternalDpdMonitoringPanel({
    students = [],
    internalGroupBy,
    onChangeGroupBy,
    selectedGroupValue,
    onSelectGroupValue,
    progressStatusFilter,
    onChangeProgressStatusFilter,
}) {
    const [groupSearchQuery, setGroupSearchQuery] = useState("");
    const [groupSortBy, setGroupSortBy] = useState("completed_desc"); // completed_desc | rate_desc | rate_asc | total_desc | name_asc

    const stats = useMemo(
        () => computeInternalMonitoringStats(students, internalGroupBy),
        [students, internalGroupBy]
    );

    const filteredAndSortedGroups = useMemo(() => {
        const q = groupSearchQuery.trim().toLowerCase();
        let list = stats.groups;
        if (q) {
            list = list.filter((g) => g.name.toLowerCase().includes(q));
        } else {
            list = [...list];
        }

        list.sort((a, b) => {
            if (groupSortBy === "rate_desc") {
                if (b.completionRate !== a.completionRate) return b.completionRate - a.completionRate;
                return b.total - a.total;
            }
            if (groupSortBy === "rate_asc") {
                if (a.completionRate !== b.completionRate) return a.completionRate - b.completionRate;
                return b.total - a.total;
            }
            if (groupSortBy === "total_desc") {
                if (b.total !== a.total) return b.total - a.total;
                return b.completed - a.completed;
            }
            if (groupSortBy === "name_asc") {
                return a.name.localeCompare(b.name);
            }
            // default: completed_desc
            if (b.completed !== a.completed) return b.completed - a.completed;
            if (b.total !== a.total) return b.total - a.total;
            return a.name.localeCompare(b.name);
        });

        return list;
    }, [stats.groups, groupSearchQuery, groupSortBy]);

    return (
        <div className="icl-internal-dashboard">
            <div className="icl-internal-dash-header">
                <div>
                    <h5 className="icl-internal-dash-title">
                        <i className="fas fa-chart-pie text-teal me-2"></i>
                        Dashboard Monitoring & Evaluasi — Keseluruhan Pegawai Internal Setjen DPD RI
                    </h5>
                    <p className="icl-internal-dash-subtitle">
                        Pembanding terhadap total <strong>{stats.total}</strong> pegawai aktif Internal DPD RI:{" "}
                        <span className="badge bg-info-subtle text-info-emphasis border border-info-subtle me-1">
                            Partisipasi: {stats.enrolledCount} / {stats.total} ({stats.participationRate}%)
                        </span>
                        <span className="badge bg-success-subtle text-success border border-success-subtle">
                            Ketuntasan Sertifikat: {stats.completed} / {stats.total} ({stats.completionRate}%)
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
                    Belum ada data pegawai aktif bertipe <strong>Internal DPD RI</strong> di sistem.
                </div>
            ) : (
                <div className="icl-internal-grid">
                    {/* Left: Pie Chart & Summary Metrics */}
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
                                            if (entry?.statusKey && onChangeProgressStatusFilter) {
                                                onChangeProgressStatusFilter(
                                                    progressStatusFilter === entry.statusKey ? "ALL" : entry.statusKey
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
                                <div className="icl-pie-center-val">{stats.completionRate}%</div>
                                <div className="icl-pie-center-sub">Bersertifikat</div>
                            </div>
                        </div>

                        <div className="icl-pie-legend-list">
                            {[
                                { key: "completed", label: "Sudah Menyelesaikan (Sertifikat)", color: "#10b981", count: stats.completed, rate: stats.completionRate },
                                { key: "in_progress", label: "Sedang Progress", color: "#f59e0b", count: stats.inProgress, rate: stats.inProgressRate },
                                { key: "not_started", label: "Terdaftar, Belum Mulai", color: "#f97316", count: stats.notStarted, rate: stats.notStartedRate },
                                { key: "not_enrolled", label: "Belum Mendaftar", color: "#64748b", count: stats.notEnrolled, rate: stats.notEnrolledRate },
                            ].map((item) => (
                                <button
                                    key={item.key}
                                    type="button"
                                    className={`icl-pie-legend-item ${progressStatusFilter === item.key ? "active" : ""}`}
                                    onClick={() =>
                                        onChangeProgressStatusFilter &&
                                        onChangeProgressStatusFilter(progressStatusFilter === item.key ? "ALL" : item.key)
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
                                value={internalGroupBy}
                                onChange={(e) => {
                                    onChangeGroupBy(e.target.value);
                                    onSelectGroupValue(null);
                                    setGroupSearchQuery("");
                                }}
                                title="Kelompokkan data pegawai berdasarkan"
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
                                    placeholder={`Cari ${INTERNAL_GROUP_OPTIONS.find((o) => o.key === internalGroupBy)?.label || "kelompok"}...`}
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
                                title="Urutkan daftar kelompok"
                            >
                                <option value="completed_desc">Urut: Selesai Terbanyak</option>
                                <option value="rate_desc">Urut: Ketuntasan Tertinggi (%)</option>
                                <option value="rate_asc">Urut: Ketuntasan Terendah (%)</option>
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
                                    const completedPct = g.total > 0 ? (g.completed / g.total) * 100 : 0;
                                    const inProgPct = g.total > 0 ? (g.inProgress / g.total) * 100 : 0;
                                    const notStartedPct = g.total > 0 ? (g.notStarted / g.total) * 100 : 0;
                                    const notEnrolledPct = g.total > 0 ? (g.notEnrolled / g.total) * 100 : 0;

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
                                                        {g.shareOfInternal}% dari Pegawai Internal
                                                    </span>
                                                </div>
                                                <div className="icl-group-ratio">
                                                    <span className="badge bg-success-subtle text-success border border-success-subtle">
                                                        {g.completed} / {g.total} Selesai ({g.completionRate}%)
                                                    </span>
                                                </div>
                                            </div>
                                            <div className="icl-stacked-bar">
                                                {completedPct > 0 && (
                                                    <div
                                                        className="icl-bar-seg bg-emerald"
                                                        style={{ width: `${completedPct}%` }}
                                                        title={`Selesai (Sertifikat): ${g.completed}`}
                                                    ></div>
                                                )}
                                                {inProgPct > 0 && (
                                                    <div
                                                        className="icl-bar-seg bg-amber"
                                                        style={{ width: `${inProgPct}%` }}
                                                        title={`Sedang Progress: ${g.inProgress}`}
                                                    ></div>
                                                )}
                                                {notStartedPct > 0 && (
                                                    <div
                                                        className="icl-bar-seg bg-orange"
                                                        style={{ width: `${notStartedPct}%` }}
                                                        title={`Terdaftar, Belum Mulai: ${g.notStarted}`}
                                                    ></div>
                                                )}
                                                {notEnrolledPct > 0 && (
                                                    <div
                                                        className="icl-bar-seg bg-slate"
                                                        style={{ width: `${notEnrolledPct}%` }}
                                                        title={`Belum Mendaftar: ${g.notEnrolled}`}
                                                    ></div>
                                                )}
                                            </div>
                                            <div className="icl-group-row-meta">
                                                <span className="text-success">
                                                    <i className="fas fa-award me-1"></i>{g.completed} Sertifikat
                                                </span>
                                                <span className="text-warning-emphasis">
                                                    <i className="fas fa-spinner me-1"></i>{g.inProgress} Progress
                                                </span>
                                                <span style={{ color: "#ea580c" }}>
                                                    <i className="fas fa-hourglass-start me-1"></i>{g.notStarted} Terdaftar Belum Mulai
                                                </span>
                                                <span className="text-secondary">
                                                    <i className="fas fa-user-plus me-1"></i>{g.notEnrolled} Belum Daftar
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

export default InternalDpdMonitoringPanel;
