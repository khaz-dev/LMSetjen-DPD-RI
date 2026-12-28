import React, { useState, useContext, useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { logout } from "../../../utils/auth";
import api from "../../../utils/useAxios";
import Toast, { LogoutConfirmation } from "../../plugin/Toast";
import UserData from "../../plugin/UserData";
import { ProfileContext } from "../../plugin/Context";
import { triggerSidebarCollapseEvent } from "./useSidebarCollapse";
import "./Sidebar.css";

function Sidebar() {
    const location = useLocation();
    const userData = UserData();
    const [profile] = useContext(ProfileContext) || [null];
    const isInternalUser = Boolean(
        profile?.is_internal ||
        profile?.user_type === "INTERNAL" ||
        userData?.is_internal ||
        userData?.user_type === "INTERNAL"
    );
    const [isCollapsed, setIsCollapsed] = useState(() => {
        const saved = localStorage.getItem("studentSidebarCollapsed");
        return saved === "true";
    });
    const [hasCorpuAccess, setHasCorpuAccess] = useState(false);
    const [idpAlerts, setIdpAlerts] = useState({ needs_own_idp: false, needs_skp_activation: false, own_idp_status: 'NONE', subordinate_pending_count: 0 });
    const [forumUnreadCount, setForumUnreadCount] = useState(0);

    useEffect(() => {
        if (!userData?.user_id) return;
        let mounted = true;
        const fetchForumUnread = () => {
            api.get("forum/stats/")
                .then((res) => {
                    if (!mounted) return;
                    setForumUnreadCount(Number(res.data?.unread_notifications || 0));
                })
                .catch(() => {});
        };
        fetchForumUnread();
        window.addEventListener("notificationUpdated", fetchForumUnread);
        window.addEventListener("refreshNotifications", fetchForumUnread);
        return () => {
            mounted = false;
            window.removeEventListener("notificationUpdated", fetchForumUnread);
            window.removeEventListener("refreshNotifications", fetchForumUnread);
        };
    }, [userData?.user_id]);

    useEffect(() => {
        if (!isInternalUser) return;
        let mounted = true;
        const fetchAlerts = () => {
            api.get("corpu/my-roles/")
                .then((res) => {
                    if (!mounted) return;
                    const d = res.data || {};
                    const hasRole = Boolean(d.is_super_admin || (d.role_codes && d.role_codes.length > 0));
                    setHasCorpuAccess(hasRole);
                    if (d.idp_alerts) setIdpAlerts(d.idp_alerts);
                })
                .catch(() => {});
        };
        fetchAlerts();
        window.addEventListener("corpu-alerts-updated", fetchAlerts);
        window.addEventListener("studentProgressUpdated", fetchAlerts);
        return () => {
            mounted = false;
            window.removeEventListener("corpu-alerts-updated", fetchAlerts);
            window.removeEventListener("studentProgressUpdated", fetchAlerts);
        };
    }, [isInternalUser]);

    const toggleSidebarCollapse = () => {
        const newState = !isCollapsed;
        setIsCollapsed(newState);
        localStorage.setItem("studentSidebarCollapsed", newState.toString());
        // Trigger event for all pages to adapt their layout
        triggerSidebarCollapseEvent();
    };

    // Accurate active path checking
    const isActive = (path) => {
        const current = location.pathname;
        if (path === "/student/dashboard/" || path === "/student/dashboard") {
            return current === "/student/dashboard/" || current === "/student/dashboard";
        }
        if (path === "/student/courses/" || path === "/student/courses") {
            return (
                current === "/student/courses/" ||
                current === "/student/courses" ||
                current.startsWith("/student/courses/")
            );
        }
        return current === path || current.startsWith(path);
    };

    const handleComingSoon = (e) => {
        e.preventDefault();
        Toast().fire({
            title: "Akan segera datang",
            icon: "info",
            timer: 3500,
        });
    };

    const handleLogout = () => {
        LogoutConfirmation().then((result) => {
            if (result.isConfirmed) {
                Toast().fire({
                    icon: "success",
                    title: "Logout Berhasil! Terima kasih telah menggunakan platform kami.",
                });

                // Small delay for better UX
                setTimeout(() => {
                    logout();
                }, 1500);
            }
        });
    };

    return (
        <div className="col-lg-3 col-md-4 col-12 student-sidebar-column">
            <nav className={`student-sidebar modern-sidebar ${isCollapsed ? "collapsed" : ""}`}>
                {/* Mobile Header */}
                <div className="d-md-none">
                    <div className="student-sidebar-header sidebar-header">
                        <div className="sidebar-header-brand-wrap">
                            <div className="sidebar-header-icon-box">
                                <i className="fas fa-graduation-cap"></i>
                            </div>
                            <div className="sidebar-header-text">
                                <h6 className="sidebar-header-title">Panel Pembelajar</h6>
                                <span className="sidebar-header-badge">LMSetjen DPD RI</span>
                            </div>
                        </div>
                    </div>
                    <button
                        className="student-mobile-toggle mobile-toggle w-100"
                        type="button"
                        data-bs-toggle="collapse"
                        data-bs-target="#studentSidenav"
                        aria-controls="studentSidenav"
                        aria-expanded="false"
                        aria-label="Toggle navigation"
                    >
                        <i className="bi bi-grid me-2"></i>Menu Navigasi
                    </button>
                </div>

                {/* Desktop Header - Expanded State */}
                {!isCollapsed && (
                    <div className="d-none d-md-flex student-sidebar-header sidebar-header">
                        <div className="sidebar-header-brand-wrap">
                            <div className="sidebar-header-icon-box">
                                <i className="fas fa-graduation-cap"></i>
                            </div>
                            <div className="sidebar-header-text">
                                <h6 className="sidebar-header-title">Menu Peserta</h6>
                                <span className="sidebar-header-badge">LMSetjen DPD RI</span>
                            </div>
                        </div>
                        <button
                            className="sidebar-toggle-btn d-flex"
                            onClick={toggleSidebarCollapse}
                            title="Ciutkan bilah sisi"
                            aria-label="Ciutkan bilah sisi"
                        >
                            <i className="bi bi-chevron-left"></i>
                        </button>
                    </div>
                )}

                {/* Desktop Header - Collapsed State */}
                {isCollapsed && (
                    <div className="d-none d-md-flex student-sidebar-header-collapsed sidebar-header-collapsed">
                        <button
                            className="sidebar-expand-btn d-flex"
                            onClick={toggleSidebarCollapse}
                            title="Perluas bilah sisi"
                            aria-label="Perluas bilah sisi"
                        >
                            <i className="bi bi-chevron-right"></i>
                        </button>
                    </div>
                )}

                <div className="collapse navbar-collapse" id="studentSidenav">
                    <div className="sidebar-content">
                        {/* Main Navigation */}
                        <div className="nav-section-title section-title">Pembelajaran</div>
                        <div className="d-flex flex-column nav-items-group">
                            <Link
                                className={`student-nav-link modern-nav-link ${isActive("/student/dashboard") ? "active" : ""}`}
                                to="/student/dashboard/"
                                data-tooltip="Dasbor"
                            >
                                <div className="student-nav-icon nav-icon">
                                    <i className="bi bi-grid-fill"></i>
                                </div>
                                <span className="nav-text">Dasbor</span>
                            </Link>

                            <Link
                                className={`student-nav-link modern-nav-link ${isActive("/student/courses") ? "active" : ""}`}
                                to="/student/courses/"
                                data-tooltip="Kursus Saya"
                            >
                                <div className="student-nav-icon nav-icon">
                                    <i className="fas fa-book-open"></i>
                                </div>
                                <span className="nav-text">Kursus Saya</span>
                            </Link>

                            <Link
                                className={`student-nav-link modern-nav-link ${isActive("/student/forum") ? "active" : ""}`}
                                to="/student/forum/"
                                data-tooltip={forumUnreadCount > 0 ? `Forum (${forumUnreadCount} notifikasi baru)` : "Forum"}
                            >
                                <div className="student-nav-icon nav-icon position-relative">
                                    <i className="fas fa-comments"></i>
                                    {isCollapsed && forumUnreadCount > 0 && (
                                        <span
                                            className="position-absolute top-0 start-100 translate-middle p-1 rounded-circle bg-danger"
                                            style={{ width: "8px", height: "8px" }}
                                        />
                                    )}
                                </div>
                                <span className="nav-text d-flex align-items-center justify-content-between flex-grow-1 gap-1">
                                    <span>Forum</span>
                                    {!isCollapsed && forumUnreadCount > 0 && (
                                        <span
                                            className="badge rounded-pill bg-danger"
                                            style={{ fontSize: "0.68rem", lineHeight: 1.2 }}
                                            title={`${forumUnreadCount} notifikasi forum belum dibaca`}
                                        >
                                            {forumUnreadCount > 99 ? "99+" : forumUnreadCount}
                                        </span>
                                    )}
                                </span>
                            </Link>

                            {isInternalUser && (
                                <Link
                                    className={`student-nav-link modern-nav-link ${isActive("/student/idp") || isActive("/student/team-idp") ? "active" : ""}`}
                                    to="/student/idp/"
                                    data-tooltip={
                                        idpAlerts.subordinate_pending_count > 0
                                            ? `IDP (${idpAlerts.subordinate_pending_count} pengajuan bawahan)`
                                            : idpAlerts.needs_own_idp
                                                ? "IDP (Belum diajukan)"
                                                : (idpAlerts.needs_skp_activation || idpAlerts.own_idp_status === 'APPROVED_CLO')
                                                    ? "IDP (Perlu Aktivasi SKP)"
                                                    : "IDP (Individual Development Plan)"
                                    }
                                >
                                    <div className="student-nav-icon nav-icon position-relative">
                                        <i className="fas fa-chart-line"></i>
                                        {isCollapsed && (idpAlerts.subordinate_pending_count > 0 || idpAlerts.needs_own_idp || idpAlerts.needs_skp_activation || idpAlerts.own_idp_status === 'APPROVED_CLO') && (
                                            <span
                                                className={`position-absolute top-0 start-100 translate-middle p-1 rounded-circle ${idpAlerts.subordinate_pending_count > 0 ? "bg-danger" : idpAlerts.needs_own_idp ? "bg-warning" : "bg-info"}`}
                                                style={{ width: "8px", height: "8px" }}
                                            />
                                        )}
                                    </div>
                                    <span className="nav-text d-flex align-items-center justify-content-between flex-grow-1 gap-1">
                                        <span>IDP</span>
                                        {!isCollapsed && (
                                            <span className="d-flex align-items-center gap-1">
                                                {idpAlerts.subordinate_pending_count > 0 && (
                                                    <span className="badge bg-danger rounded-pill" style={{ fontSize: "0.65rem" }} title="Pengajuan IDP Bawahan">
                                                        {idpAlerts.subordinate_pending_count}
                                                    </span>
                                                )}
                                                {idpAlerts.needs_own_idp && (
                                                    <span className="badge bg-warning text-dark" style={{ fontSize: "0.62rem" }} title="Anda belum mengajukan IDP">
                                                        Belum
                                                    </span>
                                                )}
                                                {(idpAlerts.needs_skp_activation || idpAlerts.own_idp_status === 'APPROVED_CLO') && (
                                                    <span className="badge bg-info text-dark" style={{ fontSize: "0.62rem" }} title="IDP sudah disetujui CLO. Klik Tandai Aktif di SKP pada Langkah 5.">
                                                        Aktivasi SKP
                                                    </span>
                                                )}
                                                {!idpAlerts.needs_own_idp && !idpAlerts.needs_skp_activation && idpAlerts.own_idp_status !== 'APPROVED_CLO' && (
                                                    <span
                                                        className={`badge ${(idpAlerts.own_realized_jp || 0) >= 20 ? "bg-success" : "bg-primary-subtle text-primary"}`}
                                                        style={{ fontSize: "0.62rem" }}
                                                        title={`Realisasi Sah ${idpAlerts.active_year || ''}: ${idpAlerts.own_realized_jp || 0} / 20 JP`}
                                                    >
                                                        {idpAlerts.own_realized_jp || 0}/20 JP
                                                    </span>
                                                )}
                                            </span>
                                        )}
                                    </span>
                                </Link>
                            )}

                            {isInternalUser && hasCorpuAccess && (() => {
                                const corpuTotalPending =
                                    (idpAlerts.corpu_verify_pending_count || 0) +
                                    (idpAlerts.hcdp_eval_pending_count || 0);
                                return (
                                    <Link
                                        className={`student-nav-link modern-nav-link ${isActive("/student/corpu") ? "active" : ""}`}
                                        to="/student/corpu/"
                                        data-tooltip={
                                            corpuTotalPending > 0
                                                ? `HCDP & Corpu (${idpAlerts.corpu_verify_pending_count || 0} verifikasi, ${idpAlerts.hcdp_eval_pending_count || 0} evaluasi Form 7–9)`
                                                : "HCDP & Verifikasi Corpu"
                                        }
                                    >
                                        <div className="student-nav-icon nav-icon position-relative">
                                            <i className="fas fa-university"></i>
                                            {isCollapsed && corpuTotalPending > 0 && (
                                                <span
                                                    className="position-absolute top-0 start-100 translate-middle p-1 rounded-circle bg-danger"
                                                    style={{ width: "8px", height: "8px" }}
                                                />
                                            )}
                                        </div>
                                        <span className="nav-text d-flex align-items-center justify-content-between flex-grow-1 gap-1">
                                            <span>HCDP &amp; Corpu</span>
                                            {!isCollapsed && corpuTotalPending > 0 && (
                                                <span
                                                    className="badge bg-danger rounded-pill"
                                                    style={{ fontSize: "0.65rem" }}
                                                    title={`${idpAlerts.corpu_verify_pending_count || 0} verifikasi IDP • ${idpAlerts.hcdp_eval_pending_count || 0} Form 7–9 HCDP belum dievaluasi`}
                                                >
                                                    {corpuTotalPending}
                                                </span>
                                            )}
                                        </span>
                                    </Link>
                                );
                            })()}

                            <Link
                                className={`student-nav-link modern-nav-link ${isActive("/student/catatan") ? "active" : ""}`}
                                to="/student/catatan/"
                                data-tooltip="Catatan"
                            >
                                <div className="student-nav-icon nav-icon">
                                    <i className="fas fa-sticky-note"></i>
                                </div>
                                <span className="nav-text">Catatan</span>
                            </Link>

                            <Link
                                className={`student-nav-link modern-nav-link ${isActive("/student/wishlist") ? "active" : ""}`}
                                to="/student/wishlist/"
                                data-tooltip="Kursus yang Ingin Dipelajari"
                            >
                                <div className="student-nav-icon nav-icon">
                                    <i className="fas fa-bookmark"></i>
                                </div>
                                <span className="nav-text">Kursus yang Ingin Dipelajari</span>
                            </Link>

                            <Link
                                className={`student-nav-link modern-nav-link ${isActive("/student/sertifikat") ? "active" : ""}`}
                                to="/student/sertifikat/"
                                data-tooltip="Sertifikat Kursus"
                            >
                                <div className="student-nav-icon nav-icon">
                                    <i className="fas fa-certificate"></i>
                                </div>
                                <span className="nav-text">Sertifikat Kursus</span>
                            </Link>

                            <Link
                                className={`student-nav-link modern-nav-link ${isActive("/student/activities") ? "active" : ""}`}
                                to="/student/activities/"
                                data-tooltip="Riwayat Aktivitas"
                            >
                                <div className="student-nav-icon nav-icon">
                                    <i className="fas fa-clock-rotate-left"></i>
                                </div>
                                <span className="nav-text">Riwayat Aktivitas</span>
                            </Link>
                        </div>

                        <div className="student-divider sidebar-divider"></div>

                        {/* Account Settings */}
                        <div className="nav-section-title section-title">Pengaturan Akun</div>
                        <div className="d-flex flex-column nav-items-group">
                            <Link
                                className={`student-nav-link modern-nav-link ${isActive("/student/profile") ? "active" : ""}`}
                                to="/student/profile/"
                                data-tooltip="Edit Profil"
                            >
                                <div className="student-nav-icon nav-icon">
                                    <i className="fas fa-user-gear"></i>
                                </div>
                                <span className="nav-text">Edit Profil</span>
                            </Link>

                            <Link
                                className={`student-nav-link modern-nav-link ${isActive("/student/testimonials") ? "active" : ""}`}
                                to="/student/testimonials/"
                                data-tooltip="Testimoni"
                            >
                                <div className="student-nav-icon nav-icon">
                                    <i className="fas fa-quote-left"></i>
                                </div>
                                <span className="nav-text">Testimoni</span>
                            </Link>
                        </div>

                        {/* Logout Button */}
                        <button
                            onClick={handleLogout}
                            className={`student-logout-btn modern-logout-btn ${isCollapsed ? "collapsed" : ""}`}
                            data-tooltip="Keluar"
                            type="button"
                        >
                            <div className="student-nav-icon nav-icon logout-icon">
                                <i className="fas fa-right-from-bracket"></i>
                            </div>
                            <span className="nav-text">Keluar Akun</span>
                        </button>

                        {/* Compact Branding Pill */}
                        {!isCollapsed && (
                            <div className="sidebar-footer-brand">
                                <span className="sidebar-brand-dot"></span>
                                <span className="sidebar-brand-text">Setjen DPD RI</span>
                            </div>
                        )}
                    </div>
                </div>
            </nav>
        </div>
    );
}

export default React.memo(Sidebar);
