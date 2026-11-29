import React, { useState, useEffect, useCallback, useRef } from "react";
import apiInstance from "../../utils/axios";
import Toast from "../plugin/Toast";
import Swal from "sweetalert2";
import {
    FaServer,
    FaMicrochip,
    FaMemory,
    FaDatabase,
    FaTachometerAlt,
    FaUsers,
    FaPlay,
    FaCheckCircle,
    FaExclamationTriangle,
    FaInfoCircle,
    FaRedo,
    FaShieldAlt,
    FaChartLine,
    FaBookReader,
    FaStopwatch,
    FaVideo,
    FaBell,
    FaVolumeUp,
    FaVolumeMute,
    FaSlidersH,
    FaClock,
    FaBolt,
    FaBroom,
    FaLayerGroup,
    FaHdd,
    FaLock,
    FaBan,
    FaUserShield,
    FaTrash,
    FaPlus
} from "react-icons/fa";
import "./SystemCapacityBenchmark.css";

/**
 * ✨ PHASE 4.211 - 4.213: System Capacity, Auto Alert & Dynamic Rate Limiting Console
 * Measures live hardware specs, runs safe in-app stress diagnostics,
 * calculates concurrent user capacities based on Little's Law, triggers early
 * warning alerts, manages L2 caching, and enforces dynamic IP/User rate limits.
 */
function SystemCapacityBenchmark({ refreshTrigger = 0 }) {
    const [data, setData] = useState(null);
    const [loading, setLoading] = useState(false);
    const [isRunning, setIsRunning] = useState(false);
    const [runProgress, setRunProgress] = useState(0);
    const [runStepText, setRunStepText] = useState("");
    const [selectedMode, setSelectedMode] = useState("standard"); // 'quick' | 'standard' | 'deep'
    const [lastRunTime, setLastRunTime] = useState(null);

    // Auto Capacity Alert & Live Polling Settings
    const [autoPolling, setAutoPolling] = useState(false);
    const [soundEnabled, setSoundEnabled] = useState(true);
    const [simulatedUsers, setSimulatedUsers] = useState(null);
    const [pollCountdown, setPollCountdown] = useState(30);
    const lastAlertLevelRef = useRef("normal");

    // L2 Cache Telemetry & Benchmark State
    const [cacheTelemetry, setCacheTelemetry] = useState(null);
    const [cacheBenchmark, setCacheBenchmark] = useState(null);
    const [cacheLoading, setCacheLoading] = useState(false);

    // Dynamic Rate Limiting State
    const [rateTelemetry, setRateTelemetry] = useState(null);
    const [rateLoading, setRateLoading] = useState(false);
    const [showIpManager, setShowIpManager] = useState(false);
    const [blockIpInput, setBlockIpInput] = useState("");
    const [blockDurationInput, setBlockDurationInput] = useState("60");
    const [blockReasonInput, setBlockReasonInput] = useState("Aktivitas lonjakan mencurigakan");
    const [whitelistIpInput, setWhitelistIpInput] = useState("");
    const [whitelistLabelInput, setWhitelistLabelInput] = useState("Gateway Ruang Sidang DPD RI");

    // Play subtle synthesized audio chime via Web Audio API
    const playAlertChime = useCallback((level) => {
        if (!soundEnabled) return;
        try {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (!AudioContext) return;
            const ctx = new AudioContext();
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);

            if (level === "critical") {
                osc.type = "sawtooth";
                osc.frequency.setValueAtTime(880, ctx.currentTime);
                osc.frequency.setValueAtTime(659.25, ctx.currentTime + 0.12);
                gain.gain.setValueAtTime(0.18, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
                osc.start(ctx.currentTime);
                osc.stop(ctx.currentTime + 0.35);
            } else if (level === "warning") {
                osc.type = "sine";
                osc.frequency.setValueAtTime(587.33, ctx.currentTime);
                osc.frequency.setValueAtTime(880, ctx.currentTime + 0.1);
                gain.gain.setValueAtTime(0.14, ctx.currentTime);
                gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.28);
                osc.start(ctx.currentTime);
                osc.stop(ctx.currentTime + 0.28);
            }
        } catch (e) {
            console.warn("Notice: Audio chime prevented by browser autoplay policy:", e?.message || e);
        }
    }, [soundEnabled]);

    // Fetch hardware & capacity telemetry (optionally with simulation)
    const fetchCapacityData = useCallback(async (simUsers = null) => {
        try {
            setLoading(true);
            const params = {};
            if (simUsers !== null) {
                params.simulate_users = simUsers;
            }
            const res = await apiInstance.get("/admin/server-capacity-benchmark/", { params });
            if (res.data) {
                setData(res.data);
                if (res.data.cache_telemetry) {
                    setCacheTelemetry(res.data.cache_telemetry);
                }
                if (res.data.throttling_telemetry) {
                    setRateTelemetry(res.data.throttling_telemetry);
                }
                const alertLevel = res.data.auto_capacity_alert?.alert_level || "normal";
                if (alertLevel !== "normal" && alertLevel !== lastAlertLevelRef.current) {
                    playAlertChime(alertLevel);
                }
                lastAlertLevelRef.current = alertLevel;
            }
        } catch (err) {
            console.warn("Notice: Fetching capacity telemetry:", err?.message || err);
        } finally {
            setLoading(false);
        }
    }, [playAlertChime]);

    // Fetch dedicated rate limiting telemetry
    const fetchRateTelemetry = useCallback(async () => {
        try {
            setRateLoading(true);
            const res = await apiInstance.get("/admin/rate-limiting/");
            if (res.data?.telemetry) {
                setRateTelemetry(res.data.telemetry);
            }
        } catch (err) {
            console.warn("Notice: Fetching rate limiting telemetry:", err?.message || err);
        } finally {
            setRateLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchCapacityData(simulatedUsers);
        fetchRateTelemetry();
    }, [fetchCapacityData, fetchRateTelemetry, refreshTrigger, simulatedUsers]);

    // Auto-polling interval timer
    useEffect(() => {
        if (!autoPolling) return;

        setPollCountdown(30);
        const timer = setInterval(() => {
            setPollCountdown((prev) => {
                if (prev <= 1) {
                    fetchCapacityData(simulatedUsers);
                    fetchRateTelemetry();
                    return 30;
                }
                return prev - 1;
            });
        }, 1000);

        return () => clearInterval(timer);
    }, [autoPolling, fetchCapacityData, fetchRateTelemetry, simulatedUsers]);

    // Handle running active diagnostic stress benchmark
    const handleRunBenchmark = async () => {
        if (isRunning) return;

        setIsRunning(true);
        setRunProgress(5);
        setRunStepText("Menginisialisasi diagnostic probe dan membaca telemetri hardware...");

        try {
            const progressTimer = setInterval(() => {
                setRunProgress((prev) => {
                    if (prev < 30) {
                        setRunStepText("Menguji throughput query basis data PostgreSQL (SELECT count)...");
                        return prev + 12;
                    } else if (prev < 65) {
                        setRunStepText("Menjalankan simulasi konkurensi request & serialisasi JSON...");
                        return prev + 10;
                    } else if (prev < 90) {
                        setRunStepText("Mengukur latensi P95 dan kalkulasi kapasitas Hukum Little...");
                        return prev + 8;
                    }
                    return prev;
                });
            }, 300);

            const payload = {
                mode: selectedMode,
                step: 1
            };
            if (simulatedUsers !== null) {
                payload.simulate_users = simulatedUsers;
            }

            const res = await apiInstance.post("/admin/server-capacity-benchmark/", payload);

            clearInterval(progressTimer);
            setRunProgress(100);
            setRunStepText("Diagnostik kapasitas berhasil diselesaikan!");

            if (res.data && res.data.capacity) {
                setData(res.data);
                setLastRunTime(new Date());

                const alertLevel = res.data.auto_capacity_alert?.alert_level || "normal";
                if (alertLevel !== "normal") {
                    playAlertChime(alertLevel);
                }

                Toast().fire({
                    icon: "success",
                    title: "Diagnostik Selesai",
                    text: `Server terukur mampu menangani ~${res.data.capacity.safe_concurrent_users.toLocaleString()} pengguna aktif bersamaan.`
                });
            }
        } catch (err) {
            console.error("Benchmark execution error:", err);
            Swal.fire({
                icon: "error",
                title: "Diagnostik Terkendala",
                text: err?.response?.data?.error || "Gagal menjalankan pengujian kapasitas server."
            });
        } finally {
            setTimeout(() => {
                setIsRunning(false);
                setRunProgress(0);
                setRunStepText("");
            }, 1200);
        }
    };

    // Run L2 Cache Benchmark vs PostgreSQL
    const handleRunCacheBenchmark = async () => {
        try {
            setCacheLoading(true);
            const res = await apiInstance.get("/admin/cache-management/");
            if (res.data) {
                setCacheTelemetry(res.data.telemetry);
                setCacheBenchmark(res.data.benchmark);
                Toast().fire({
                    icon: "success",
                    title: "Uji Latensi Cache Selesai",
                    text: res.data.benchmark?.comparison_text || "Cache L2 aktif dan mereduksi beban database."
                });
            }
        } catch (err) {
            console.error("Cache benchmark error:", err);
            Toast().fire({
                icon: "error",
                title: "Gagal Menguji Cache",
                text: err?.response?.data?.error || "Gagal menghubungi endpoint cache."
            });
        } finally {
            setCacheLoading(false);
        }
    };

    // Purge / Flush L2 Cache
    const handleFlushL2Cache = (domain = "all") => {
        Swal.fire({
            title: "Bersihkan Cache Lapisan Kedua?",
            html: `
                <div class="text-start small">
                    <p>Tindakan ini akan mengosongkan cache in-memory/Redis (<strong>domain: ${domain}</strong>) agar data terbaru dimuat ulang dari PostgreSQL.</p>
                    <div class="alert alert-info py-2 px-3 small mb-0">
                        <i class="fas fa-info-circle me-1"></i> Data di database PostgreSQL <strong>tetap aman</strong> dan tidak akan terhapus.
                    </div>
                </div>
            `,
            icon: "warning",
            iconColor: "#0d9488",
            showCancelButton: true,
            confirmButtonText: "<i class='fas fa-trash me-1'></i> Ya, Bersihkan Cache",
            cancelButtonText: "Batal",
            confirmButtonColor: "#0d9488",
            cancelButtonColor: "#64748b",
            reverseButtons: true
        }).then(async (result) => {
            if (result.isConfirmed) {
                try {
                    setCacheLoading(true);
                    const res = await apiInstance.post("/admin/cache-management/", { domain });
                    if (res.data?.success) {
                        Toast().fire({
                            icon: "success",
                            title: "Cache Berhasil Dikosongkan",
                            text: res.data.message
                        });
                        fetchCapacityData(simulatedUsers);
                    }
                } catch (err) {
                    Swal.fire({
                        icon: "error",
                        title: "Gagal Mengosongkan Cache",
                        text: err?.response?.data?.error || "Terjadi kendala saat membersihkan cache."
                    });
                } finally {
                    setCacheLoading(false);
                }
            }
        });
    };

    // Switch Rate Limiting Policy
    const handleChangePolicy = async (policyKey) => {
        try {
            setRateLoading(true);
            const res = await apiInstance.post("/admin/rate-limiting/", {
                action: "set_policy",
                policy: policyKey
            });
            if (res.data?.success) {
                Toast().fire({
                    icon: "success",
                    title: "Kebijakan Berhasil Diubah",
                    text: res.data.message
                });
                fetchRateTelemetry();
            }
        } catch (err) {
            Swal.fire({
                icon: "error",
                title: "Gagal Mengubah Kebijakan",
                text: err?.response?.data?.error || "Gagal memperbarui rate limit."
            });
        } finally {
            setRateLoading(false);
        }
    };

    // Block IP handler
    const handleBlockIp = async (e) => {
        e.preventDefault();
        if (!blockIpInput.trim()) return;
        try {
            setRateLoading(true);
            const res = await apiInstance.post("/admin/rate-limiting/", {
                action: "block_ip",
                ip: blockIpInput.trim(),
                duration_minutes: parseInt(blockDurationInput, 10),
                reason: blockReasonInput.trim()
            });
            if (res.data?.success) {
                Toast().fire({
                    icon: "success",
                    title: "IP Berhasil Diblokir",
                    text: res.data.message
                });
                setBlockIpInput("");
                fetchRateTelemetry();
            }
        } catch (err) {
            Swal.fire({
                icon: "error",
                title: "Gagal Memblokir IP",
                text: err?.response?.data?.error || "Terjadi kesalahan."
            });
        } finally {
            setRateLoading(false);
        }
    };

    // Unblock IP handler
    const handleUnblockIp = async (ip) => {
        try {
            setRateLoading(true);
            const res = await apiInstance.post("/admin/rate-limiting/", {
                action: "unblock_ip",
                ip
            });
            if (res.data?.success) {
                Toast().fire({
                    icon: "success",
                    title: "Blokir Dicabut",
                    text: res.data.message
                });
                fetchRateTelemetry();
            }
        } catch (err) {
            Toast().fire({
                icon: "error",
                title: "Gagal Membuka Blokir",
                text: err?.response?.data?.error || "Terjadi kesalahan."
            });
        } finally {
            setRateLoading(false);
        }
    };

    // Whitelist IP handler
    const handleWhitelistIp = async (e) => {
        e.preventDefault();
        if (!whitelistIpInput.trim()) return;
        try {
            setRateLoading(true);
            const res = await apiInstance.post("/admin/rate-limiting/", {
                action: "whitelist_ip",
                ip: whitelistIpInput.trim(),
                label: whitelistLabelInput.trim()
            });
            if (res.data?.success) {
                Toast().fire({
                    icon: "success",
                    title: "IP Masuk Whitelist",
                    text: res.data.message
                });
                setWhitelistIpInput("");
                fetchRateTelemetry();
            }
        } catch (err) {
            Swal.fire({
                icon: "error",
                title: "Gagal Menambahkan Whitelist",
                text: err?.response?.data?.error || "Terjadi kesalahan."
            });
        } finally {
            setRateLoading(false);
        }
    };

    // Remove Whitelist IP handler
    const handleRemoveWhitelist = async (ip) => {
        try {
            setRateLoading(true);
            const res = await apiInstance.post("/admin/rate-limiting/", {
                action: "remove_whitelist",
                ip
            });
            if (res.data?.success) {
                Toast().fire({
                    icon: "success",
                    title: "Whitelist Dihapus",
                    text: res.data.message
                });
                fetchRateTelemetry();
            }
        } catch (err) {
            Toast().fire({
                icon: "error",
                title: "Gagal Menghapus Whitelist",
                text: err?.response?.data?.error || "Terjadi kesalahan."
            });
        } finally {
            setRateLoading(false);
        }
    };

    const hardware = data?.hardware || {};
    const db = data?.database || {};
    const capacity = data?.capacity || {};
    const alert = data?.auto_capacity_alert || {};
    const diagnostic = data?.diagnostic_result || null;
    const scenarios = capacity?.scenarios || [];
    const bottlenecks = capacity?.bottlenecks || [];

    const getScenarioIcon = (id) => {
        if (id === "self_paced") return <FaBookReader className="scenario-icon text-teal" />;
        if (id === "video_notes") return <FaVideo className="scenario-icon text-blue" />;
        return <FaStopwatch className="scenario-icon text-amber" />;
    };

    const userUtilPct = alert.user_utilization_pct || 0;
    const alertLevel = alert.alert_level || "normal";

    const getUtilizationColor = (pct) => {
        if (pct >= 90) return "#f43f5e";
        if (pct >= 75) return "#f59e0b";
        return "#10b981";
    };

    const activePolicy = rateTelemetry?.active_policy || {};
    const allPolicies = rateTelemetry?.all_policies || {};
    const blockedList = rateTelemetry?.blocked_ips || [];
    const whitelistList = rateTelemetry?.whitelisted_ips || [];
    const recentThrottleEvents = rateTelemetry?.recent_events || [];

    return (
        <div className="capacity-benchmark-wrapper mb-4 no-print">
            {/* Main Header Strip */}
            <div className="capacity-header-card">
                <div className="capacity-header-info">
                    <div className="d-flex align-items-center gap-2 mb-1 flex-wrap">
                        <span className="badge bg-teal-subtle text-teal border border-teal-subtle px-2 py-1 rounded-pill">
                            <FaTachometerAlt className="me-1" /> Uji Kapasitas &amp; Beban Server
                        </span>
                        {lastRunTime && (
                            <span className="badge bg-light text-muted border px-2 py-1 rounded-pill">
                                Terakhir Diuji: {lastRunTime.toLocaleTimeString("id-ID")} WIB
                            </span>
                        )}
                        {autoPolling && (
                            <span className="badge bg-emerald-subtle text-emerald border border-emerald-subtle px-2 py-1 rounded-pill">
                                <FaClock className="me-1 fa-spin" /> Auto-Monitor Aktif ({pollCountdown}s)
                            </span>
                        )}
                    </div>
                    <h3 className="capacity-card-title">
                        Kapasitas Beban &amp; Pengguna Aktif Bersamaan (Concurrent Users)
                    </h3>
                    <p className="capacity-card-subtitle">
                        Menganalisis spesifikasi infrastruktur server LMSetjen DPD RI, memantau utilisasi beban real-time,
                        dan membunyikan peringatan dini otomatis ketika aktivitas pengguna mendekati kapasitas aman.
                    </p>
                </div>

                <div className="capacity-header-controls">
                    {/* Auto-Monitoring Switch & Sound Toggles */}
                    <div className="alert-utility-controls d-flex align-items-center gap-2 me-2">
                        <button
                            type="button"
                            className={`btn btn-sm ${autoPolling ? "btn-success" : "btn-outline-secondary"}`}
                            onClick={() => setAutoPolling(!autoPolling)}
                            title="Nyalakan pembaruan otomatis setiap 30 detik"
                        >
                            <FaClock className="me-1" /> {autoPolling ? "Monitoring: ON" : "Auto-Monitor"}
                        </button>

                        <button
                            type="button"
                            className={`btn btn-sm ${soundEnabled ? "btn-outline-teal" : "btn-outline-secondary"}`}
                            onClick={() => setSoundEnabled(!soundEnabled)}
                            title={soundEnabled ? "Alarm audio aktif" : "Alarm audio dinonaktifkan"}
                        >
                            {soundEnabled ? <FaVolumeUp className="text-teal" /> : <FaVolumeMute className="text-muted" />}
                        </button>
                    </div>

                    <div className="btn-group mode-selector me-2" role="group">
                        <button
                            type="button"
                            className={`btn btn-sm ${selectedMode === "quick" ? "btn-teal active" : "btn-outline-secondary"}`}
                            onClick={() => setSelectedMode("quick")}
                            disabled={isRunning}
                            title="10 Probe Cepat (~3 detik)"
                        >
                            Quick (10)
                        </button>
                        <button
                            type="button"
                            className={`btn btn-sm ${selectedMode === "standard" ? "btn-teal active" : "btn-outline-secondary"}`}
                            onClick={() => setSelectedMode("standard")}
                            disabled={isRunning}
                            title="25 Probe Standar (~6 detik)"
                        >
                            Standar (25)
                        </button>
                        <button
                            type="button"
                            className={`btn btn-sm ${selectedMode === "deep" ? "btn-teal active" : "btn-outline-secondary"}`}
                            onClick={() => setSelectedMode("deep")}
                            disabled={isRunning}
                            title="50 Probe Intensif (~12 detik)"
                        >
                            Deep (50)
                        </button>
                    </div>

                    <button
                        type="button"
                        className={`btn btn-teal-primary btn-run-benchmark ${isRunning ? "loading" : ""}`}
                        onClick={handleRunBenchmark}
                        disabled={isRunning || loading}
                    >
                        {isRunning ? (
                            <>
                                <i className="fas fa-spinner fa-spin me-2"></i> Menguji Server...
                            </>
                        ) : (
                            <>
                                <FaPlay className="me-2" /> Jalankan Diagnostik
                            </>
                        )}
                    </button>
                </div>
            </div>

            {/* Diagnostic Running Progress Bar */}
            {isRunning && (
                <div className="capacity-progress-panel p-3 mb-3 bg-white border rounded shadow-sm">
                    <div className="d-flex justify-content-between align-items-center mb-1">
                        <span className="fw-bold small text-teal">
                            <i className="fas fa-cogs fa-spin me-2"></i> {runStepText}
                        </span>
                        <span className="badge bg-teal text-white">{runProgress}%</span>
                    </div>
                    <div className="progress progress-teal" style={{ height: "8px" }}>
                        <div
                            className="progress-bar progress-bar-striped progress-bar-animated bg-teal"
                            role="progressbar"
                            style={{ width: `${runProgress}%` }}
                            aria-valuenow={runProgress}
                            aria-valuemin="0"
                            aria-valuemax="100"
                        ></div>
                    </div>
                </div>
            )}

            {/* ✨ AUTO CAPACITY ALERT BANNER (Early Warning System) */}
            <div className={`auto-capacity-alert-banner alert-status-${alertLevel} mb-3 p-3 rounded-3 border shadow-sm`}>
                <div className="d-flex align-items-start justify-content-between flex-wrap gap-2 mb-2">
                    <div className="d-flex align-items-center gap-2">
                        <div className={`alert-indicator-badge badge-${alertLevel}`}>
                            {alertLevel === "critical" ? (
                                <FaExclamationTriangle className="alert-pulse-icon" />
                            ) : alertLevel === "warning" ? (
                                <FaBell className="alert-pulse-icon" />
                            ) : (
                                <FaShieldAlt />
                            )}
                            <span className="ms-1 fw-bold">{alert.status_text || "NORMAL"}</span>
                        </div>
                        <h5 className="mb-0 fw-bold alert-title-text text-dark">
                            {alert.title || "Infrastruktur Berjalan Optimal"}
                        </h5>
                    </div>

                    {/* Simulation / Testing Presets */}
                    <div className="d-flex align-items-center gap-1 alert-simulation-bar">
                        <span className="small text-muted me-1">
                            <FaSlidersH className="me-1" /> Uji Alarm:
                        </span>
                        <button
                            type="button"
                            className={`btn btn-xs ${simulatedUsers === null ? "btn-dark" : "btn-outline-secondary"}`}
                            onClick={() => setSimulatedUsers(null)}
                            title="Kembali ke aktivitas data aktual"
                        >
                            Real ({alert.live_active_users || 1})
                        </button>
                        <button
                            type="button"
                            className={`btn btn-xs ${simulatedUsers === Math.round((capacity.safe_concurrent_users || 100) * 0.8) ? "btn-warning" : "btn-outline-warning"}`}
                            onClick={() => setSimulatedUsers(Math.round((capacity.safe_concurrent_users || 100) * 0.8))}
                            title="Simulasikan 80% beban (Siaga)"
                        >
                            Siaga (80%)
                        </button>
                        <button
                            type="button"
                            className={`btn btn-xs ${simulatedUsers === Math.round((capacity.safe_concurrent_users || 100) * 1.08) ? "btn-danger" : "btn-outline-danger"}`}
                            onClick={() => setSimulatedUsers(Math.round((capacity.safe_concurrent_users || 100) * 1.08))}
                            title="Simulasikan 108% beban (Kritis Overload)"
                        >
                            Kritis (108%)
                        </button>
                    </div>
                </div>

                <p className="alert-message-text mb-2 text-dark small">
                    {alert.message}
                </p>

                {/* Utilization Gauge Meter Bar */}
                <div className="capacity-gauge-wrap mb-2">
                    <div className="d-flex justify-content-between align-items-center small mb-1">
                        <span className="text-muted">
                            Pengguna Aktif Saat Ini: <strong>{(alert.active_users || 1).toLocaleString()} Pegawai</strong> {alert.is_simulated && <span className="badge bg-secondary ms-1">Simulasi</span>}
                        </span>
                        <span className="fw-bold" style={{ color: getUtilizationColor(userUtilPct) }}>
                            Utilisasi Kapasitas: {userUtilPct}%
                        </span>
                    </div>
                    <div className="progress gauge-progress-bar" style={{ height: "10px", backgroundColor: "#e2e8f0" }}>
                        <div
                            className={`progress-bar ${alertLevel === "critical" ? "bg-danger" : alertLevel === "warning" ? "bg-warning" : "bg-success"}`}
                            role="progressbar"
                            style={{
                                width: `${Math.min(100, userUtilPct)}%`,
                                transition: "width 0.5s ease"
                            }}
                            aria-valuenow={userUtilPct}
                            aria-valuemin="0"
                            aria-valuemax="100"
                        ></div>
                    </div>
                    <div className="d-flex justify-content-between text-muted" style={{ fontSize: "0.72rem", marginTop: "3px" }}>
                        <span>0 Pegawai</span>
                        <span>Ambang Siaga: ~{Math.round((capacity.safe_concurrent_users || 100) * 0.75).toLocaleString()} User (75%)</span>
                        <span>Batas Aman: {(capacity.safe_concurrent_users || 100).toLocaleString()} User (100%)</span>
                    </div>
                </div>

                {/* Actionable recommendations for Alert */}
                {alert.recommended_actions && alert.recommended_actions.length > 0 && (
                    <div className="alert-actions-checklist pt-2 border-top">
                        <span className="fw-bold small d-block mb-1 text-dark">
                            <FaInfoCircle className="me-1 text-teal" /> Tindakan Mitigasi Terjadwal untuk IT DPD RI:
                        </span>
                        <div className="row g-1">
                            {alert.recommended_actions.map((act, i) => (
                                <div key={i} className="col-md-6">
                                    <div className="small text-muted d-flex align-items-start gap-1">
                                        <FaCheckCircle className="text-teal mt-1 flex-shrink-0" style={{ fontSize: "0.75rem" }} />
                                        <span>{act}</span>
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>
                )}
            </div>

            {/* Key Capacity Outputs Banner */}
            <div className="row g-3 mb-3">
                {/* 1. Safe Capacity */}
                <div className="col-md-4">
                    <div className="capacity-tier-card card-safe">
                        <div className="tier-header">
                            <span className="tier-badge bg-emerald-subtle text-emerald">
                                <FaCheckCircle className="me-1" /> Rekomendasi Beban Aman
                            </span>
                            <span className="tier-sla">SLA Latensi &lt; 350 ms</span>
                        </div>
                        <div className="tier-number-wrap">
                            <h2 className="tier-number text-emerald">
                                {loading ? "..." : (capacity.safe_concurrent_users || 0).toLocaleString()}
                            </h2>
                            <span className="tier-unit">User Bersamaan</span>
                        </div>
                        <p className="tier-desc">
                            Batas aman operasional harian. Pengguna merasakan respons instan tanpa hambatan antrean request.
                        </p>
                    </div>
                </div>

                {/* 2. Peak Capacity */}
                <div className="col-md-4">
                    <div className="capacity-tier-card card-peak">
                        <div className="tier-header">
                            <span className="tier-badge bg-amber-subtle text-amber">
                                <FaTachometerAlt className="me-1" /> Kapasitas Beban Puncak
                            </span>
                            <span className="tier-sla">SLA Latensi ~1.000 ms</span>
                        </div>
                        <div className="tier-number-wrap">
                            <h2 className="tier-number text-amber">
                                {loading ? "..." : (capacity.peak_concurrent_users || 0).toLocaleString()}
                            </h2>
                            <span className="tier-unit">User Bersamaan</span>
                        </div>
                        <p className="tier-desc">
                            Kemampuan maksimum server saat terjadi lonjakan aktivitas tinggi. Sistem tetap stabil tanpa crash.
                        </p>
                    </div>
                </div>

                {/* 3. Saturation Threshold */}
                <div className="col-md-4">
                    <div className="capacity-tier-card card-saturation">
                        <div className="tier-header">
                            <span className="tier-badge bg-rose-subtle text-rose">
                                <FaExclamationTriangle className="me-1" /> Ambang Batas Kritis
                            </span>
                            <span className="tier-sla">Risiko 504 Timeout</span>
                        </div>
                        <div className="tier-number-wrap">
                            <h2 className="tier-number text-rose">
                                &gt; {loading ? "..." : (capacity.saturation_threshold_users || 0).toLocaleString()}
                            </h2>
                            <span className="tier-unit">User Bersamaan</span>
                        </div>
                        <p className="tier-desc">
                            Titik jenuh infrastruktur. Jika terlampaui berisiko kehabisan connection pool database atau memory swap.
                        </p>
                    </div>
                </div>
            </div>

            {/* Scenarios Grid & Live Hardware Telemetry */}
            <div className="row g-3 mb-3">
                {/* Real-world LMS Scenarios */}
                <div className="col-lg-7">
                    <div className="card h-100 border shadow-sm">
                        <div className="card-header bg-white py-2 px-3 d-flex justify-content-between align-items-center">
                            <h6 className="mb-0 fw-bold text-dark">
                                <FaUsers className="me-2 text-teal" /> Matriks Skenario Penggunaan LMS Setjen DPD RI
                            </h6>
                            <span className="badge bg-light text-muted border">Hukum Little (Little's Law)</span>
                        </div>
                        <div className="card-body p-3">
                            <div className="scenario-list">
                                {scenarios.map((sc) => (
                                    <div key={sc.id} className="scenario-item-row p-2 mb-2 rounded border">
                                        <div className="d-flex align-items-center justify-content-between mb-1">
                                            <div className="d-flex align-items-center gap-2">
                                                {getScenarioIcon(sc.id)}
                                                <div>
                                                    <div className="fw-bold text-dark small">{sc.title}</div>
                                                    <span className="text-muted" style={{ fontSize: "0.75rem" }}>
                                                        Jeda Aksi (Think Time): <strong>{sc.think_time}</strong>
                                                    </span>
                                                </div>
                                            </div>
                                            <div className="text-end">
                                                <span className="badge bg-teal-subtle text-teal fw-bold fs-6">
                                                    ~{(sc.capacity || 0).toLocaleString()} Pegawai
                                                </span>
                                            </div>
                                        </div>
                                        <p className="text-muted mb-0 small" style={{ fontSize: "0.78rem" }}>
                                            {sc.description}
                                        </p>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>

                {/* Hardware Telemetry & Throughput */}
                <div className="col-lg-5">
                    <div className="card h-100 border shadow-sm">
                        <div className="card-header bg-white py-2 px-3 d-flex justify-content-between align-items-center">
                            <h6 className="mb-0 fw-bold text-dark">
                                <FaMicrochip className="me-2 text-blue" /> Telemetri Mesin &amp; Throughput
                            </h6>
                            <button
                                type="button"
                                className="btn btn-sm btn-link text-decoration-none p-0 text-teal"
                                onClick={() => fetchCapacityData(simulatedUsers)}
                                title="Segarkan Data"
                            >
                                <FaRedo className={loading ? "fa-spin" : ""} />
                            </button>
                        </div>
                        <div className="card-body p-3">
                            <div className="telemetry-grid">
                                <div className="telemetry-row">
                                    <span className="text-muted small">
                                        <FaMicrochip className="me-1 text-teal" /> CPU Cores:
                                    </span>
                                    <span className="fw-bold small">
                                        {hardware.cpu_logical || "-"} Logical Cores
                                    </span>
                                </div>
                                <div className="telemetry-row">
                                    <span className="text-muted small">
                                        <FaServer className="me-1 text-blue" /> Rekomendasi Worker Gunicorn:
                                    </span>
                                    <span className="fw-bold small text-blue">
                                        {capacity.recommended_gunicorn_workers || "-"} Workers
                                    </span>
                                </div>
                                <div className="telemetry-row">
                                    <span className="text-muted small">
                                        <FaMemory className="me-1 text-purple" /> Memori RAM Server:
                                    </span>
                                    <span className="fw-bold small">
                                        {hardware.ram_total_gb || "0"} GB ({hardware.ram_used_percent || "0"}% Terpakai)
                                    </span>
                                </div>
                                <div className="telemetry-row">
                                    <span className="text-muted small">
                                        <FaDatabase className="me-1 text-amber" /> PostgreSQL Pool Limit:
                                    </span>
                                    <span className="fw-bold small text-amber">
                                        {db.max_connections || "100"} Max Connections (Aktif: {db.active_connections || 1})
                                    </span>
                                </div>
                                <div className="telemetry-row">
                                    <span className="text-muted small">
                                        <FaChartLine className="me-1 text-emerald" /> Throughput Terukur:
                                    </span>
                                    <span className="fw-bold small text-emerald">
                                        ~{capacity.estimated_throughput_rps || "0"} Requests / Detik
                                    </span>
                                </div>
                                <div className="telemetry-row border-0">
                                    <span className="text-muted small">
                                        <FaStopwatch className="me-1 text-teal" /> Latensi Rata-rata:
                                    </span>
                                    <span className="fw-bold small">
                                        {diagnostic?.avg_latency_ms || capacity.measured_latency_ms || "25.0"} ms
                                    </span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* ✨ SECOND-LEVEL (L2) CACHE & IN-MEMORY SESSION ENGINE */}
            <div className="card border shadow-sm mb-3 l2-cache-card">
                <div className="card-header bg-white py-2 px-3 d-flex justify-content-between align-items-center flex-wrap gap-2">
                    <div className="d-flex align-items-center gap-2">
                        <span className="badge bg-teal text-white rounded-pill px-2 py-1">
                            <FaBolt className="me-1" /> Lapisan Caching Kedua (L2)
                        </span>
                        <h6 className="mb-0 fw-bold text-dark">
                            In-Memory Session Engine &amp; L2 Cache Acceleration
                        </h6>
                    </div>
                    <div className="d-flex align-items-center gap-2">
                        <button
                            type="button"
                            className="btn btn-sm btn-outline-teal"
                            onClick={handleRunCacheBenchmark}
                            disabled={cacheLoading}
                            title="Uji perbandingan latensi Cache L2 vs PostgreSQL"
                        >
                            {cacheLoading ? (
                                <span><i className="fas fa-spinner fa-spin me-1"></i> Menguji...</span>
                            ) : (
                                <span><FaBolt className="me-1" /> Uji Latensi L2 vs DB</span>
                            )}
                        </button>
                        <button
                            type="button"
                            className="btn btn-sm btn-outline-danger"
                            onClick={() => handleFlushL2Cache('all')}
                            disabled={cacheLoading}
                            title="Kosongkan cache L2 agar data terbaru dimuat ulang"
                        >
                            <FaBroom className="me-1" /> Purge Cache L2
                        </button>
                    </div>
                </div>
                <div className="card-body p-3">
                    <div className="row g-3">
                        <div className="col-md-3">
                            <div className="l2-metric-box p-2 rounded border bg-light h-100">
                                <span className="text-muted small d-block">Backend Caching Aktif:</span>
                                <div className="fw-bold small text-dark d-flex align-items-center gap-1 mt-1">
                                    <FaServer className="text-teal" />
                                    <span>{data?.cache_telemetry?.backend_name || cacheTelemetry?.backend_name || "In-Memory LocMem Cache (Local)"}</span>
                                </div>
                                <span className="badge bg-success-subtle text-success border border-success-subtle mt-1" style={{ fontSize: "0.7rem" }}>
                                    ✓ Aktif &amp; Terhubung
                                </span>
                            </div>
                        </div>

                        <div className="col-md-3">
                            <div className="l2-metric-box p-2 rounded border bg-light h-100">
                                <span className="text-muted small d-block">Session Storage Engine:</span>
                                <div className="fw-bold small text-dark d-flex align-items-center gap-1 mt-1">
                                    <FaHdd className="text-blue" />
                                    <span>{data?.cache_telemetry?.session_engine || cacheTelemetry?.session_engine || "cached_db"}</span>
                                </div>
                                <span className="badge bg-blue-subtle text-blue border border-blue-subtle mt-1" style={{ fontSize: "0.7rem" }}>
                                    In-Memory Read + DB Persist
                                </span>
                            </div>
                        </div>

                        <div className="col-md-3">
                            <div className="l2-metric-box p-2 rounded border bg-light h-100">
                                <span className="text-muted small d-block">Efisiensi Query Database:</span>
                                <div className="fw-bold fs-6 text-emerald mt-1">
                                    ~{data?.cache_telemetry?.estimated_query_reduction_pct || cacheTelemetry?.estimated_query_reduction_pct || 85}% Beban Dieliminasi
                                </div>
                                <span className="text-muted" style={{ fontSize: "0.72rem" }}>
                                    Kueri session &amp; katalog dilayani dari memori
                                </span>
                            </div>
                        </div>

                        <div className="col-md-3">
                            <div className="l2-metric-box p-2 rounded border bg-light h-100">
                                <span className="text-muted small d-block">Perbandingan Kecepatan (Benchmark):</span>
                                <div className="fw-bold small text-teal mt-1">
                                    L2: <strong>{cacheBenchmark?.cache_latency_ms || data?.cache_telemetry?.cache_latency_ms || "0.05"} ms</strong> vs DB: <strong>{cacheBenchmark?.db_latency_ms || "9.5"} ms</strong>
                                </div>
                                <span className="badge bg-teal-subtle text-teal border border-teal-subtle mt-1" style={{ fontSize: "0.7rem" }}>
                                    ⚡ {cacheBenchmark?.speedup_ratio ? `${cacheBenchmark.speedup_ratio}x Lebih Cepat` : "Hingga 180x Lebih Cepat"}
                                </span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* ✨ DYNAMIC RATE LIMITING & SECURITY THROTTLING CONTROL */}
            <div className="card border shadow-sm mb-3 rate-limit-card">
                <div className="card-header bg-white py-2 px-3 d-flex justify-content-between align-items-center flex-wrap gap-2">
                    <div className="d-flex align-items-center gap-2">
                        <span className="badge bg-dark text-white rounded-pill px-2 py-1">
                            <FaLock className="me-1" /> Dynamic Rate Limiting
                        </span>
                        <h6 className="mb-0 fw-bold text-dark">
                            Integrasi Rate Limiting Dinamis per IP &amp; Pengguna
                        </h6>
                    </div>
                    <div className="d-flex align-items-center gap-2">
                        <span className={`badge bg-${activePolicy.badge_color || 'success'}-subtle text-${activePolicy.badge_color || 'success'} border border-${activePolicy.badge_color || 'success'}-subtle px-2 py-1 rounded-pill`}>
                            Kebijakan Aktif: {activePolicy.name || 'Normal'}
                        </span>
                        <span className="badge bg-light text-muted border px-2 py-1 rounded-pill">
                            {rateTelemetry?.total_throttled_events || 0} Insiden 429
                        </span>
                        <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary"
                            onClick={() => setShowIpManager(!showIpManager)}
                        >
                            <FaUserShield className="me-1 text-teal" /> {showIpManager ? "Tutup Kelola IP" : "Kelola IP Block / Whitelist"}
                        </button>
                    </div>
                </div>

                <div className="card-body p-3">
                    {/* Policy Switcher Bar */}
                    <div className="policy-switcher-container mb-3 p-2 rounded bg-light border">
                        <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-2">
                            <span className="small fw-bold text-dark">
                                <FaSlidersH className="me-1 text-teal" /> Pilih Kebijakan Pembatasan Trafik (Tanpa Restart Server):
                            </span>
                            <span className="text-muted small" style={{ fontSize: "0.75rem" }}>
                                *Perubahan langsung berlaku ke seluruh endpoint API
                            </span>
                        </div>
                        <div className="row g-2">
                            {Object.entries(allPolicies).map(([k, pol]) => {
                                const isCurrent = activePolicy.key === k;
                                return (
                                    <div key={k} className="col-md-3">
                                        <div
                                            className={`policy-card p-2 rounded border cursor-pointer h-100 ${isCurrent ? "policy-card-active border-teal" : "bg-white"}`}
                                            onClick={() => handleChangePolicy(k)}
                                        >
                                            <div className="d-flex justify-content-between align-items-center mb-1">
                                                <span className={`badge bg-${pol.badge_color}-subtle text-${pol.badge_color} fw-bold`}>
                                                    {pol.name.split(' ')[0]}
                                                </span>
                                                {isCurrent && <span className="badge bg-teal text-white" style={{ fontSize: '0.65rem' }}>AKTIF</span>}
                                            </div>
                                            <div className="fw-bold small text-dark mb-1" style={{ fontSize: "0.78rem" }}>
                                                {pol.name}
                                            </div>
                                            <div className="small text-muted" style={{ fontSize: "0.7rem", lineHeight: 1.3 }}>
                                                Anon: <strong>{pol.rates?.anon}</strong> &bull; User: <strong>{pol.rates?.user}</strong> &bull; Burst: <strong>{pol.rates?.burst}</strong>
                                            </div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* Collapsible IP Blocklist & Whitelist Manager */}
                    {showIpManager && (
                        <div className="ip-manager-panel p-3 mb-3 bg-white border rounded shadow-sm">
                            <h6 className="fw-bold small text-dark mb-3">
                                <FaBan className="me-2 text-danger" /> Manajemen Daftar Hitam (Blocklist) &amp; Daftar Putih (Whitelist) IP
                            </h6>
                            <div className="row g-3">
                                {/* Block IP Form */}
                                <div className="col-md-6 border-end">
                                    <form onSubmit={handleBlockIp}>
                                        <span className="fw-bold small d-block mb-2 text-danger">
                                            <FaBan className="me-1" /> Blokir Alamat IP (Kembalikan HTTP 429 Seketika):
                                        </span>
                                        <div className="mb-2">
                                            <input
                                                type="text"
                                                className="form-control form-control-sm"
                                                placeholder="Contoh: 192.168.1.150 atau IP publik"
                                                value={blockIpInput}
                                                onChange={(e) => setBlockIpInput(e.target.value)}
                                                required
                                            />
                                        </div>
                                        <div className="row g-2 mb-2">
                                            <div className="col-6">
                                                <select
                                                    className="form-select form-select-sm"
                                                    value={blockDurationInput}
                                                    onChange={(e) => setBlockDurationInput(e.target.value)}
                                                >
                                                    <option value="15">15 Menit</option>
                                                    <option value="60">1 Jam</option>
                                                    <option value="1440">24 Jam</option>
                                                    <option value="0">Permanen</option>
                                                </select>
                                            </div>
                                            <div className="col-6">
                                                <input
                                                    type="text"
                                                    className="form-control form-control-sm"
                                                    placeholder="Alasan (opsional)"
                                                    value={blockReasonInput}
                                                    onChange={(e) => setBlockReasonInput(e.target.value)}
                                                />
                                            </div>
                                        </div>
                                        <button type="submit" className="btn btn-sm btn-danger w-100" disabled={rateLoading}>
                                            <FaBan className="me-1" /> Terapkan Blokir IP
                                        </button>
                                    </form>

                                    {/* Blocked List Table */}
                                    <div className="mt-3">
                                        <span className="small text-muted fw-bold d-block mb-1">
                                            IP yang Sedang Diblokir ({blockedList.length}):
                                        </span>
                                        {blockedList.length === 0 ? (
                                            <div className="alert alert-light py-2 px-3 small text-muted mb-0 border">
                                                Tidak ada alamat IP yang sedang diblokir.
                                            </div>
                                        ) : (
                                            <div className="table-responsive" style={{ maxHeight: "150px" }}>
                                                <table className="table table-sm table-bordered small mb-0">
                                                    <thead className="table-light">
                                                        <tr>
                                                            <th>IP</th>
                                                            <th>Sisa</th>
                                                            <th>Alasan</th>
                                                            <th>Aksi</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {blockedList.map((item, idx) => (
                                                            <tr key={idx}>
                                                                <td className="fw-bold text-danger">{item.ip}</td>
                                                                <td>{item.remaining_minutes ? `${item.remaining_minutes} m` : 'Permanen'}</td>
                                                                <td className="text-truncate" style={{ maxWidth: '120px' }}>{item.reason}</td>
                                                                <td>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-xs btn-outline-success"
                                                                        onClick={() => handleUnblockIp(item.ip)}
                                                                        title="Cabut blokir"
                                                                    >
                                                                        Unblock
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                {/* Whitelist IP Form */}
                                <div className="col-md-6">
                                    <form onSubmit={handleWhitelistIp}>
                                        <span className="fw-bold small d-block mb-2 text-success">
                                            <FaCheckCircle className="me-1" /> Daftar Putih IP Kedinasan (Bypass Rate-Limit):
                                        </span>
                                        <div className="mb-2">
                                            <input
                                                type="text"
                                                className="form-control form-control-sm"
                                                placeholder="Contoh: 10.10.20.1 atau Subnet DPD RI"
                                                value={whitelistIpInput}
                                                onChange={(e) => setWhitelistIpInput(e.target.value)}
                                                required
                                            />
                                        </div>
                                        <div className="mb-2">
                                            <input
                                                type="text"
                                                className="form-control form-control-sm"
                                                placeholder="Label / Keterangan (e.g. Gateway Ruang Sidang)"
                                                value={whitelistLabelInput}
                                                onChange={(e) => setWhitelistLabelInput(e.target.value)}
                                            />
                                        </div>
                                        <button type="submit" className="btn btn-sm btn-success w-100" disabled={rateLoading}>
                                            <FaPlus className="me-1" /> Tambah ke Whitelist
                                        </button>
                                    </form>

                                    {/* Whitelisted List Table */}
                                    <div className="mt-3">
                                        <span className="small text-muted fw-bold d-block mb-1">
                                            IP Kedinasan Terdaftar ({whitelistList.length}):
                                        </span>
                                        {whitelistList.length === 0 ? (
                                            <div className="alert alert-light py-2 px-3 small text-muted mb-0 border">
                                                Belum ada IP khusus dalam daftar putih.
                                            </div>
                                        ) : (
                                            <div className="table-responsive" style={{ maxHeight: "150px" }}>
                                                <table className="table table-sm table-bordered small mb-0">
                                                    <thead className="table-light">
                                                        <tr>
                                                            <th>IP</th>
                                                            <th>Label</th>
                                                            <th>Aksi</th>
                                                        </tr>
                                                    </thead>
                                                    <tbody>
                                                        {whitelistList.map((item, idx) => (
                                                            <tr key={idx}>
                                                                <td className="fw-bold text-success">{item.ip}</td>
                                                                <td>{item.label}</td>
                                                                <td>
                                                                    <button
                                                                        type="button"
                                                                        className="btn btn-xs btn-outline-danger"
                                                                        onClick={() => handleRemoveWhitelist(item.ip)}
                                                                        title="Hapus dari whitelist"
                                                                    >
                                                                        <FaTrash />
                                                                    </button>
                                                                </td>
                                                            </tr>
                                                        ))}
                                                    </tbody>
                                                </table>
                                            </div>
                                        )}
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}

                    {/* Recent Throttled Events List */}
                    {recentThrottleEvents && recentThrottleEvents.length > 0 && (
                        <div className="recent-throttle-events pt-2 border-top">
                            <span className="fw-bold small text-dark d-block mb-1">
                                <FaShieldAlt className="me-1 text-danger" /> Log Insiden Throttling Terakhir (HTTP 429):
                            </span>
                            <div className="d-flex flex-wrap gap-2">
                                {recentThrottleEvents.slice(0, 4).map((ev, i) => (
                                    <div key={i} className="badge bg-light text-dark border p-2 small text-start">
                                        <span className="text-danger fw-bold">{ev.ip}</span> ({ev.timestamp}) &bull; Scope: <em>{ev.scope}</em>
                                        <div className="text-muted" style={{ fontSize: '0.68rem' }}>{ev.reason}</div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    )}
                </div>
            </div>

            {/* Bottlenecks & Recommendations Alert */}
            {bottlenecks && bottlenecks.length > 0 && (
                <div className="capacity-recommendation-box p-3 bg-white border rounded shadow-sm">
                    <h6 className="fw-bold small text-dark mb-2">
                        <FaShieldAlt className="me-2 text-teal" /> Hasil Analisis &amp; Rekomendasi Kapasitas IT DPD RI:
                    </h6>
                    <div className="row g-2">
                        {bottlenecks.map((item, idx) => (
                            <div key={idx} className="col-md-12">
                                <div className={`p-2 rounded border small d-flex align-items-start gap-2 ${item.severity === "danger" ? "bg-danger-subtle border-danger text-danger" : (item.severity === "warning" ? "bg-warning-subtle border-warning text-dark" : "bg-success-subtle border-success text-success")}`}>
                                    {item.severity === "danger" ? (
                                        <FaExclamationTriangle className="mt-1 flex-shrink-0" />
                                    ) : (item.severity === "warning" ? (
                                        <FaInfoCircle className="mt-1 flex-shrink-0 text-warning" />
                                    ) : (
                                        <FaCheckCircle className="mt-1 flex-shrink-0 text-success" />
                                    ))}
                                    <div>
                                        <strong>{item.component}:</strong> {item.description}
                                    </div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}

export default SystemCapacityBenchmark;
