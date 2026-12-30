import React, { useContext, useState, useEffect, memo, useRef } from "react";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { WishlistContext, RolesContext, ProfileContext } from '../plugin/Context';
import { useAuthStore } from "../../store/auth";
import UserData from "../plugin/UserData";
import apiInstance from "../../utils/axios";
import api from "../../utils/useAxios";
import logoWebP from "../../assets/logo/logo-192.webp";
import logoPNG from "../../assets/logo/logo-192.png";
import { logout } from "../../utils/auth";
import Toast, { LogoutConfirmation } from "../plugin/Toast";
import { getImageUrl } from "../../utils/courseUtils";  // ✨ PHASE 4.77: Image URL utility
import RoleIndicator from "../../components/RoleIndicator";
import InAppNotificationBell from "../../components/Notification/InAppNotificationBell";
import UserAvatar from "../../components/Common/UserAvatar";
import './BaseHeader.css';
import './adminProfileDropdown.css';
import { getAdminMenuConfig } from './adminProfileMenu';

// Module-level cache for trending searches across page navigations
let cachedTrendingSearches = null;
let lastTrendingFetchTime = 0;
const TRENDING_CACHE_TTL = 15 * 60 * 1000; // 15 minutes

function BaseHeader() {
    const [wishlistCount, setWishlistCount] = useContext(WishlistContext);
    // ✨ PHASE 4.20: Import RolesContext to track role changes for menu updates
    const { currentRole } = useContext(RolesContext) || {};
    // ✨ PHASE 11.2: Use ProfileContext to get profile data (avatar updates from Profile page)
    const [profile] = useContext(ProfileContext) || [null];

    const [searchQuery, setSearchQuery] = useState("");
    const [typingComplete, setTypingComplete] = useState(false);
    const [animationSkipped, setAnimationSkipped] = useState(false);
    const [dropdownOpen, setDropdownOpen] = useState(false);
    const [hoverTimeout, setHoverTimeout] = useState(null);
    const [searchResults, setSearchResults] = useState([]);
    const [showSearchModal, setShowSearchModal] = useState(false);
    const [isSearching, setIsSearching] = useState(false);
    const [searchTimeout, setSearchTimeout] = useState(null);
    const [selectedResultIndex, setSelectedResultIndex] = useState(-1);  // ✨ Track keyboard navigation
    const [searchHistory, setSearchHistory] = useState([]);  // ✨ PHASE 3: Search history
    const [showSearchSuggestions, setShowSearchSuggestions] = useState(false);  // ✨ Show unified history & trending suggestions
    const [trendingSearches, setTrendingSearches] = useState(() => {
        if (cachedTrendingSearches && Date.now() - lastTrendingFetchTime < TRENDING_CACHE_TTL) {
            return cachedTrendingSearches;
        }
        return [];
    });  // ✨ PHASE 3: Trending searches (cached)
    const [avatarLoadFailed, setAvatarLoadFailed] = useState(false);

    const navigate = useNavigate();
    const location = useLocation();
    const isSearchPage = location.pathname.includes('/search');
    const [isLoggedIn, user, allUserData] = useAuthStore((state) => [state.isLoggedIn, state.user, state.allUserData]);
    const userData = UserData();
    // ✨ PHASE 4.20: Re-compute menu role checks based on currentRole dependency to update menu on role change
    const hasTeacherId = !!(userData?.teacher_id && userData?.teacher_id !== null && userData?.teacher_id !== undefined && userData?.teacher_id !== 0);
    const isAdmin = userData?.role === 'admin';
    const isSuperAdmin = userData?.is_super_admin || false;  // ✨ PHASE X: Check if user is super admin for menu filtering
    const isInternalUser = Boolean(
        profile?.is_internal ||
        profile?.user_type === "INTERNAL" ||
        userData?.is_internal ||
        userData?.user_type === "INTERNAL"
    );
    const [hasCorpuAccess, setHasCorpuAccess] = useState(false);
    const [idpAlerts, setIdpAlerts] = useState({ needs_own_idp: false, needs_skp_activation: false, own_idp_status: 'NONE', subordinate_pending_count: 0 });

    useEffect(() => {
        if (!isInternalUser || !isLoggedIn()) {
            setHasCorpuAccess(false);
            setIdpAlerts({ needs_own_idp: false, needs_skp_activation: false, own_idp_status: 'NONE', subordinate_pending_count: 0 });
            return;
        }
        let mounted = true;
        const fetchAlerts = () => {
            api.get("corpu/my-roles/")
                .then((res) => {
                    if (!mounted) return;
                    const d = res.data || {};
                    setHasCorpuAccess(Boolean(d.is_super_admin || (d.role_codes && d.role_codes.length > 0)));
                    if (d.idp_alerts) setIdpAlerts(d.idp_alerts);
                })
                .catch(() => { });
        };
        fetchAlerts();
        window.addEventListener("corpu-alerts-updated", fetchAlerts);
        return () => {
            mounted = false;
            window.removeEventListener("corpu-alerts-updated", fetchAlerts);
        };
    }, [isInternalUser, isLoggedIn]);

    // ✨ PHASE 4.21: Determine menu to show based on currentRole, not hasTeacherId
    // hasTeacherId is a permanent user attribute that doesn't change with role switches
    // currentRole reflects the actual current role the user is in
    const determineMenuType = () => {
        const normalizedRole = currentRole?.toLowerCase?.().trim();

        switch (normalizedRole) {
            case 'admin':
                return 'admin';
            case 'teacher':
            case 'instructor':
                return 'instructor';
            case 'student':
            default:
                return 'student';
        }
    };

    const currentMenuType = determineMenuType();

    // ✨ PHASE 4.177: Fetch guards to prevent duplicate API calls
    const hasFetchedTrendingRef = React.useRef(false);
    const searchContainerRef = useRef(null);

    // ✨ Close search modal & suggestions when clicking outside
    useEffect(() => {
        const handleClickOutside = (e) => {
            if (searchContainerRef.current && !searchContainerRef.current.contains(e.target)) {
                setShowSearchModal(false);
                setShowSearchSuggestions(false);
                setSelectedResultIndex(-1);
            }
        };

        if (showSearchModal || showSearchSuggestions) {
            document.addEventListener('mousedown', handleClickOutside);
            document.addEventListener('touchstart', handleClickOutside);
        }

        return () => {
            document.removeEventListener('mousedown', handleClickOutside);
            document.removeEventListener('touchstart', handleClickOutside);
        };
    }, [showSearchModal, showSearchSuggestions]);

    // Animation effect
    useEffect(() => {
        const timer = setTimeout(() => setTypingComplete(true), 4000);
        return () => clearTimeout(timer);
    }, []);

    useEffect(() => {
        // Reset avatar error state when profile image changes.
        setAvatarLoadFailed(false);
    }, [profile?.image]);

    // ✨ PHASE 3: Load search history from localStorage and fetch trending searches on component mount
    useEffect(() => {
        // Load search history
        const savedHistory = localStorage.getItem('searchHistory');
        if (savedHistory) {
            try {
                setSearchHistory(JSON.parse(savedHistory));
            } catch (e) {
                setSearchHistory([]);
            }
        }

        // If already cached and valid, use cached data
        if (cachedTrendingSearches && Date.now() - lastTrendingFetchTime < TRENDING_CACHE_TTL) {
            setTrendingSearches(cachedTrendingSearches);
            return;
        }

        // ✨ PHASE 3: Fetch trending searches on component mount
        // ✨ PHASE 4.177: Add fetch guard + data check to prevent duplicate calls in React Strict Mode
        if (!hasFetchedTrendingRef.current) {
            hasFetchedTrendingRef.current = true;
            const fetchTrendingSearches = async () => {
                try {
                    const response = await apiInstance.get('course/trending-searches/');
                    const data = response.data?.trending || [];
                    cachedTrendingSearches = data;
                    lastTrendingFetchTime = Date.now();
                    setTrendingSearches(data);
                } catch (error) {
                    setTrendingSearches(cachedTrendingSearches || []);
                }
            };
            fetchTrendingSearches();
        }
    }, []);

    // ✨ PHASE 3: Sync search param from URL if navigating to search page
    useEffect(() => {
        const searchParams = new URLSearchParams(location.search);
        const queryParam = searchParams.get('search');
        if (queryParam && isSearchPage) {
            setSearchQuery(queryParam);
        }
    }, [isSearchPage, location.search]);

    // ✨ PHASE 11.2: Avatar is now managed via ProfileContext from App.jsx
    // It updates automatically when user changes avatar on Profile page
    // No separate fetch needed - just render from profile?.image

    const addToSearchHistory = (query) => {
        if (!query || query.trim().length < 2) return;

        const trimmedQuery = query.trim();
        // Remove if already exists (so it goes to top)
        const filtered = searchHistory.filter(item => item !== trimmedQuery);
        // Add to beginning
        const updated = [trimmedQuery, ...filtered].slice(0, 5); // Keep only last 5
        setSearchHistory(updated);
        localStorage.setItem('searchHistory', JSON.stringify(updated));
    };

    // Search API call with debounce
    useEffect(() => {
        // Clear previous timeout
        if (searchTimeout) {
            clearTimeout(searchTimeout);
        }

        // ✨ IMPROVEMENT: Require minimum 2 characters and trim whitespace
        const trimmedQuery = searchQuery.trim();
        if (!trimmedQuery || trimmedQuery.length < 2) {
            // ALWAYS hide modal and clear results if query is too short
            setSearchResults([]);
            setShowSearchModal(false);
            setShowSearchSuggestions(false);  // Hide suggestions
            setSelectedResultIndex(-1);  // Reset keyboard navigation
            setIsSearching(false);  // Ensure loading state is cleared
            return;
        }

        // Set new timeout for debounce
        const timeout = setTimeout(async () => {
            setIsSearching(true);
            setSelectedResultIndex(-1);  // Reset keyboard navigation on new search
            try {
                const response = await apiInstance.get(`course/search/?search=${encodeURIComponent(trimmedQuery)}`);
                const courses = response.data?.results || response.data || [];
                const courseArray = Array.isArray(courses) ? courses.slice(0, 5) : [];
                setSearchResults(courseArray);
                // ✨ FIX: ALWAYS show modal even with 0 results so user gets clear feedback
                // The modal component handles empty state display internally
                setShowSearchModal(true);  // Show modal regardless of result count
                setShowSearchSuggestions(false);  // Hide suggestions when we have results
            } catch (error) {
                setSearchResults([]);
                // ✨ FIX: Show modal on error too so user knows search was attempted
                setShowSearchModal(true);
            } finally {
                setIsSearching(false);
            }
        }, 200);  // ✨ IMPROVEMENT: Increased debounce from 150ms to 200ms for better performance

        setSearchTimeout(timeout);
        return () => clearTimeout(timeout);
    }, [searchQuery]);

    // Cleanup hover timeout
    useEffect(() => {
        return () => {
            if (hoverTimeout) {
                clearTimeout(hoverTimeout);
            }
            if (searchTimeout) {
                clearTimeout(searchTimeout);
            }
        };
    }, [hoverTimeout, searchTimeout]);

    const handleBrandHover = () => {
        if (!typingComplete && !animationSkipped) {
            setAnimationSkipped(true);
            setTypingComplete(true);
        }
    };

    // Search functionality
    const handleSearchSubmit = () => {
        const trimmedQuery = searchQuery.trim();
        if (trimmedQuery && trimmedQuery.length >= 2) {
            addToSearchHistory(trimmedQuery);  // ✨ PHASE 3: Add to history
        }
        setShowSearchModal(false);
        setShowSearchSuggestions(false);  // ✨ Hide suggestions
        if (trimmedQuery) {
            navigate(`/search/?search=${encodeURIComponent(trimmedQuery)}`);
        } else {
            navigate('/search/');
        }
    };

    const handleCourseSelect = (courseSlug) => {
        addToSearchHistory(searchQuery);  // ✨ PHASE 3: Add to history
        setShowSearchModal(false);
        setShowSearchSuggestions(false);  // ✨ Hide suggestions
        setSearchQuery("");
        navigate(`/course-detail/${courseSlug}/`);
    };

    // ✨ PHASE 3: Handle search history item click
    const handleHistoryItemClick = (item) => {
        setSearchQuery(item);
        setShowSearchSuggestions(false);
        setSelectedResultIndex(-1);
        // The debounce in useEffect will trigger the search automatically
    };

    // ✨ Remove single search history item
    const removeSearchHistoryItem = (itemToRemove, e) => {
        if (e) e.stopPropagation();
        const updated = searchHistory.filter(item => item !== itemToRemove);
        setSearchHistory(updated);
        try {
            localStorage.setItem('searchHistory', JSON.stringify(updated));
        } catch (err) {
            console.error('Failed to update search history:', err);
        }
        if (updated.length === 0 && trendingSearches.length === 0) {
            setShowSearchSuggestions(false);
        }
        setSelectedResultIndex(-1);
    };

    // ✨ PHASE 3: Clear search history
    const clearSearchHistory = (e) => {
        if (e) e.stopPropagation();
        setSearchHistory([]);
        localStorage.removeItem('searchHistory');
        if (trendingSearches.length === 0) {
            setShowSearchSuggestions(false);
        }
        setSelectedResultIndex(-1);
    };

    // ✨ PHASE 3: Handle trending item click
    const handleTrendingItemClick = (query) => {
        setSearchQuery(query);
        setShowSearchSuggestions(false);
        addToSearchHistory(query);  // Add to history when clicked
        setSelectedResultIndex(-1);
        // The debounce in useEffect will trigger the search automatically
    };

    // ✨ PHASE 3: Handle input focus - show suggestions if query is short
    const handleSearchInputFocus = () => {
        // Show unified suggestions (history + trending) if query is short
        if (searchQuery.trim().length < 2) {
            if (searchHistory.length > 0 || trendingSearches.length > 0) {
                setShowSearchSuggestions(true);
                return;
            }
        }
        // Show results modal if query is valid and we have results
        if (searchQuery.trim().length >= 2 && searchResults.length > 0) {
            setShowSearchModal(true);
        }
    };

    const handleKeyPress = (e) => {
        // ✨ IMPROVEMENT: Enhanced keyboard navigation
        if (e.key === 'Enter') {
            if (selectedResultIndex >= 0) {
                // If suggestions modal is shown (history + trending)
                if (showSearchSuggestions) {
                    if (selectedResultIndex < searchHistory.length) {
                        handleHistoryItemClick(searchHistory[selectedResultIndex]);
                        return;
                    } else {
                        const trendingIdx = selectedResultIndex - searchHistory.length;
                        if (trendingSearches[trendingIdx]) {
                            handleTrendingItemClick(trendingSearches[trendingIdx]);
                            return;
                        }
                    }
                }
                // If results are shown, navigate to the course
                else if (searchResults[selectedResultIndex]) {
                    handleCourseSelect(searchResults[selectedResultIndex].slug);
                    return;
                }
            }
            // Otherwise, do full search
            handleSearchSubmit();
        } else if (e.key === 'ArrowDown') {
            // Navigate down through suggestions/results
            e.preventDefault();
            let maxIndex = -1;
            if (showSearchSuggestions) {
                maxIndex = searchHistory.length + trendingSearches.length - 1;
            } else {
                maxIndex = searchResults.length - 1;
            }
            setSelectedResultIndex(prev =>
                prev < maxIndex ? prev + 1 : prev
            );
        } else if (e.key === 'ArrowUp') {
            // Navigate up through suggestions/results
            e.preventDefault();
            setSelectedResultIndex(prev => prev > 0 ? prev - 1 : -1);
        } else if (e.key === 'Escape') {
            // Close modals
            setShowSearchModal(false);
            setShowSearchSuggestions(false);
            setSelectedResultIndex(-1);
        }
    };

    // Dropdown handlers
    const handleMouseEnter = () => {
        if (hoverTimeout) {
            clearTimeout(hoverTimeout);
            setHoverTimeout(null);
        }
        setDropdownOpen(true);
    };

    const handleMouseLeave = () => {
        const timeout = setTimeout(() => {
            setDropdownOpen(false);
        }, 150); // Small delay to allow mouse to move to dropdown
        setHoverTimeout(timeout);
    };

    // Logout functionality
    const handleLogout = () => {
        LogoutConfirmation().then((result) => {
            if (result.isConfirmed) {
                Toast().fire({
                    icon: "success",
                    title: "Logout Berhasil! Terima kasih telah menggunakan platform kami.",
                });
                setTimeout(() => logout(), 1500);
            }
        });
    };

    // Utility functions
    const getFirstTwoWords = (fullName) => {
        if (!fullName || typeof fullName !== 'string') return '';
        const words = fullName.trim().split(/\s+/);

        if (words.length === 0) return '';
        if (words.length === 1) return words[0];
        return `${words[0]} ${words[1]}`;
    };

    const getDisplayName = () => {
        // Try to get full_name from multiple sources in order of preference:
        // 1. allUserData (from Zustand store) - most reliable for SSO
        // 2. userData (from decoded JWT token)
        // 3. user().full_name (from auth store user function)
        const fullName = allUserData?.full_name || userData?.full_name || user()?.full_name || '';

        // Clean up the full name - remove any trailing commas, extra spaces, special characters, and trim
        const cleanedFullName = fullName
            .replace(/,+/g, '') // Remove all commas
            .replace(/[^\w\s]/g, '') // Remove special characters except spaces and word characters
            .replace(/\s+/g, ' ') // Normalize multiple spaces to single space
            .trim();
        const displayName = getFirstTwoWords(cleanedFullName);

        if (isAdmin) return displayName || 'Admin';
        return displayName || (hasTeacherId ? 'Instruktur' : 'Peserta');
    };

    // ✨ PHASE X: Render admin avatar in navigation - same as student/instructor
    // ✨ Shows avatar image from ProfileContext or fallback to deterministic initials
    const renderAdminAvatarInNav = () => {
        const fullName = allUserData?.full_name || userData?.full_name || profile?.full_name || "Admin";
        return (
            <div className="nav-avatar-wrapper">
                <UserAvatar
                    src={profile?.image}
                    name={fullName}
                    userId={userData?.user_id}
                    size={34}
                    previewable={false}
                    className="nav-avatar-image"
                />
            </div>
        );
    };

    // ✨ PHASE 4.X: Render student profile avatar in navigation
    // ✨ PHASE 11.2: Render profile avatar from ProfileContext (updated when user changes profile picture)
    const renderProfileAvatarInNav = () => {
        const fullName = allUserData?.full_name || userData?.full_name || profile?.full_name || "Pengguna";
        return (
            <div className="nav-avatar-wrapper">
                <UserAvatar
                    src={profile?.image}
                    name={fullName}
                    userId={userData?.user_id}
                    size={34}
                    previewable={false}
                    className="nav-avatar-image"
                />
            </div>
        );
    };

    // ✨ PHASE 11.2: Render instructor avatar - same as student, from ProfileContext
    const renderInstructorAvatarInNav = () => {
        const fullName = allUserData?.full_name || userData?.full_name || profile?.full_name || "Instruktur";
        return (
            <div className="nav-avatar-wrapper">
                <UserAvatar
                    src={profile?.image}
                    name={fullName}
                    userId={userData?.user_id}
                    size={34}
                    previewable={false}
                    className="nav-avatar-image"
                />
            </div>
        );
    };

    const isActive = (path) => {
        if (path === "/logout/") return false;
        return location.pathname === path || location.pathname.startsWith(path);
    };

    const handleComingSoon = (e) => {
        e.preventDefault();
        setDropdownOpen(false);
        Toast().fire({
            title: "Akan segera datang",
            icon: "info",
            timer: 3500
        });
    };

    // Menu data
    const instructorMenuItems = [
        { to: "/instructor/dashboard/", icon: "bi bi-grid-fill", text: "Dashboard" },
        { to: "/instructor/courses/", icon: "fas fa-book-open", text: "Kursus Saya" },
        { to: "/instructor/create-course/", icon: "fas fa-circle-plus", text: "Buat Kursus" },
        { to: "/instructor/question-answer/", icon: "fas fa-comments", text: "Forum Kursus" },
        { to: "/instructor/profile/", icon: "fas fa-user", text: "Profil" },
        { to: "/logout/", icon: "fas fa-sign-out-alt", text: "Keluar" }
    ];

    const studentMenuItems = [
        { to: "/student/dashboard/", icon: "bi bi-grid-fill", text: "Dashboard" },
        { to: "/student/courses/", icon: "fas fa-book-open", text: "Kursus Saya" },
        { to: "/student/forum/", icon: "fas fa-comments", text: "Forum Pembelajaran" },
        ...(isInternalUser ? [{
            to: "/student/idp/",
            icon: "fas fa-chart-line",
            text: "IDP",
            idpAlerts,
        }] : []),
        ...(isInternalUser && hasCorpuAccess ? [{
            to: "/student/corpu/",
            icon: "fas fa-university",
            text: "HCDP & Corpu",
            corpuAlerts: idpAlerts,
        }] : []),
        { to: "/student/wishlist/", icon: "fas fa-bookmark", text: "Kursus ingin dipelajari" },
        { to: "/student/profile/", icon: "fas fa-user", text: "Profil" },
        { to: "/logout/", icon: "fas fa-sign-out-alt", text: "Keluar" }
    ];

    const { adminMenuItems } = getAdminMenuConfig(isSuperAdmin);
    const filteredAdminMenuItems = adminMenuItems;

    const renderAdminProfileDropdownItems = (items) => (
        items.map((item, index) => {
            if (item.to === "/logout/") {
                return (
                    <li key={index} className="admin-profile-li">
                        <button
                            className="dropdown-item admin-profile-item admin-profile-logout"
                            onClick={() => {
                                setDropdownOpen(false);
                                handleLogout();
                            }}
                        >
                            <span className="admin-profile-icon">
                                <i className={item.icon}></i>
                            </span>
                            <span className="admin-profile-text">{item.text}</span>
                        </button>
                    </li>
                );
            }
            if (item.children) {
                return (
                    <React.Fragment key={index}>
                        <li className="admin-profile-li px-3 pt-2 pb-1 text-uppercase text-muted" style={{ fontSize: '0.65rem', fontWeight: 700, letterSpacing: '0.04em' }}>
                            {item.text}
                        </li>
                        {item.children.map((sub) => (
                            <li key={sub.to} className="admin-profile-li">
                                <Link
                                    to={sub.to}
                                    className={`dropdown-item admin-profile-item ${isActive(sub.to) ? 'active-item active' : ''}`}
                                    onClick={() => setDropdownOpen(false)}
                                >
                                    <span className="admin-profile-icon">
                                        <i className={sub.icon}></i>
                                    </span>
                                    <span className="admin-profile-text">{sub.text}</span>
                                </Link>
                            </li>
                        ))}
                    </React.Fragment>
                );
            }
            const isItemActive = isActive(item.to);
            return (
                <li key={index} className="admin-profile-li">
                    <Link
                        className={`dropdown-item admin-profile-item ${isItemActive ? "active-item active" : ""}`}
                        to={item.to}
                        onClick={() => setDropdownOpen(false)}
                    >
                        <span className="admin-profile-icon">
                            <i className={item.icon}></i>
                        </span>
                        <span className="admin-profile-text">{item.text}</span>
                    </Link>
                </li>
            );
        })
    );

    // Render dropdown items
    const renderDropdownItems = (items) => (
        items.map((item, index) => {
            // ✨ PHASE X: Handle logout as a button (not a Link) to prevent navigation attempts
            if (item.to === "/logout/") {
                return (
                    <li key={index}>
                        <button
                            className="dropdown-item logout-item"
                            onClick={handleLogout}
                        >
                            <i className={item.icon}></i>
                            {item.text}
                        </button>
                    </li>
                );
            }

            if (item.comingSoon) {
                return (
                    <li key={index}>
                        <a
                            href="#"
                            className="dropdown-item"
                            onClick={handleComingSoon}
                        >
                            <i className={item.icon}></i>
                            <span className="dropdown-item-badge-wrap">
                                <span>{item.text}</span>
                                <span className="dropdown-mini-chip">Segera</span>
                            </span>
                        </a>
                    </li>
                );
            }

            const isItemActive = isActive(item.to);
            const itemClass = `dropdown-item ${isItemActive ? "active-item" : ""}`;

            return (
                <li key={index}>
                    <Link
                        className={itemClass}
                        to={item.to}
                        onClick={() => setDropdownOpen(false)}
                    >
                        <i className={item.icon}></i>
                        <span className="d-flex align-items-center justify-content-between flex-grow-1 gap-2">
                            <span>{item.text}</span>
                            {item.idpAlerts && (
                                <span className="d-flex align-items-center gap-1">
                                    {item.idpAlerts.subordinate_pending_count > 0 && (
                                        <span className="badge bg-danger rounded-pill" style={{ fontSize: "0.65rem" }}>
                                            {item.idpAlerts.subordinate_pending_count} Bawahan
                                        </span>
                                    )}
                                    {item.idpAlerts.needs_own_idp && (
                                        <span className="badge bg-warning text-dark" style={{ fontSize: "0.65rem" }}>
                                            Belum Ajukan
                                        </span>
                                    )}
                                    {(item.idpAlerts.needs_skp_activation || item.idpAlerts.own_idp_status === 'APPROVED_CLO') && (
                                        <span className="badge bg-info text-dark" style={{ fontSize: "0.65rem" }} title="IDP sudah disetujui CLO. Tuangkan ke e-Kinerja BKN & klik Tandai Aktif di SKP.">
                                            Aktivasi SKP
                                        </span>
                                    )}
                                </span>
                            )}
                            {item.corpuAlerts?.corpu_verify_pending_count > 0 && (
                                <span className="badge bg-danger rounded-pill" style={{ fontSize: "0.65rem" }}>
                                    {item.corpuAlerts.corpu_verify_pending_count} Verifikasi
                                </span>
                            )}
                            {item.corpuAlerts?.hcdp_eval_pending_count > 0 && (
                                <span className="badge bg-warning text-dark rounded-pill" style={{ fontSize: "0.65rem" }}>
                                    {item.corpuAlerts.hcdp_eval_pending_count} Form 7–9
                                </span>
                            )}
                        </span>
                    </Link>
                </li>
            );
        })
    );

    return (
        <header role="banner">
            <nav className="base-header navbar navbar-expand-lg" role="navigation" aria-label="Main navigation">
                <div className="container header-container">
                    {/* Brand */}
                    <Link
                        className="navbar-brand"
                        to="/"
                        onMouseEnter={handleBrandHover}
                    >
                        <picture>
                            <source srcSet={logoWebP} type="image/webp" />
                            <img
                                src={logoPNG}
                                alt="LMSetjen DPD RI Logo"
                                className="brand-logo"
                                width="40"
                                height="40"
                                loading="eager"
                            />
                        </picture>
                        <div className="brand-text d-none d-sm-inline">
                            <span className={`typing-text ${typingComplete || animationSkipped ? 'animation-complete' : ''}`}>
                                Setjen DPD RI Corpu
                            </span>
                            <div className="brand-underline" />
                        </div>
                    </Link>

                    {/* Mobile toggle */}
                    <button
                        className="navbar-toggler"
                        type="button"
                        data-bs-toggle="collapse"
                        data-bs-target="#navbarSupportedContent"
                        aria-controls="navbarSupportedContent"
                        aria-expanded="false"
                        aria-label="Toggle navigation"
                    >
                        <span className="navbar-toggler-icon" />
                    </button>

                    <div className="collapse navbar-collapse" id="navbarSupportedContent">
                        <div className="navbar-content">
                            {/* Primary Navigation Links — left of search */}
                            <ul className="navbar-nav header-nav-links">
                                <li className="nav-item">
                                    <Link
                                        to="/search/"
                                        className={`header-nav-link ${location.pathname.startsWith('/search') ? 'active' : ''}`}
                                        title="Jelajah Pembelajaran"
                                    >
                                        <i className="fas fa-compass header-nav-icon"></i>
                                        <span>Jelajah</span>
                                    </Link>
                                </li>
                                <li className="nav-item">
                                    <Link
                                        to="/rankings/"
                                        className={`header-nav-link ${location.pathname.startsWith('/rankings') ? 'active' : ''}`}
                                        title="Peringkat Pembelajar"
                                    >
                                        <i className="fas fa-trophy header-nav-icon"></i>
                                        <span>Peringkat</span>
                                    </Link>
                                </li>
                                <li className="nav-item">
                                    <Link
                                        to="/user-guide/"
                                        className={`header-nav-link ${location.pathname.startsWith('/user-guide') ? 'active' : ''}`}
                                        title="Panduan Pengguna Platform"
                                    >
                                        <i className="fas fa-book-reader header-nav-icon"></i>
                                        <span>Panduan</span>
                                    </Link>
                                </li>
                                <li className="nav-item">
                                    <Link
                                        to="/certificate/verify/"
                                        className={`header-nav-link ${location.pathname.startsWith('/certificate/verify') || location.pathname.startsWith('/verify-certificate') || location.pathname.startsWith('/cek-sertifikat') ? 'active' : ''}`}
                                        title="Verifikasi Keaslian Sertifikat DPD RI (Satuan & Massal)"
                                    >
                                        <i className="fas fa-certificate header-nav-icon"></i>
                                        <span>Cek Sertifikat</span>
                                    </Link>
                                </li>
                            </ul>

                            {/* Search */}
                            {!isSearchPage && (
                                <div className="search-container-wrapper" ref={searchContainerRef}>
                                    <div className="search-container">
                                        <i className="fas fa-search search-input-icon" aria-hidden="true"></i>
                                        <input
                                            className="search-input"
                                            type="search"
                                            placeholder="Cari Pembelajaran..."
                                            value={searchQuery}
                                            onChange={(e) => {
                                                const val = e.target.value;
                                                setSearchQuery(val);
                                                if (val.trim().length < 2) {
                                                    setShowSearchModal(false);
                                                    if (searchHistory.length > 0 || trendingSearches.length > 0) {
                                                        setShowSearchSuggestions(true);
                                                    }
                                                } else {
                                                    setShowSearchSuggestions(false);
                                                }
                                            }}
                                            onKeyDown={handleKeyPress}
                                            onFocus={handleSearchInputFocus}
                                            aria-label="Search courses"
                                            aria-autocomplete="list"
                                            aria-controls="search-results"
                                        />
                                        <button
                                            onClick={handleSearchSubmit}
                                            className="search-button"
                                            aria-label="Cari"
                                        >
                                            Cari
                                        </button>
                                    </div>

                                    {/* Search Modal */}
                                    {showSearchModal && (
                                        <div className="search-modal" id="search-results" role="listbox">
                                            {searchResults.length > 0 ? (
                                                <>
                                                    <div className="search-modal-header">
                                                        <span className="search-modal-title">
                                                            <i className="fas fa-search me-2"></i>
                                                            Hasil Pencarian ({searchResults.length})
                                                        </span>
                                                        <button
                                                            className="search-modal-close"
                                                            onClick={() => setShowSearchModal(false)}
                                                            aria-label="Close search results"
                                                        >
                                                            ✕
                                                        </button>
                                                    </div>
                                                    <div className="search-modal-content">
                                                        {searchResults.map((course, index) => (
                                                            <div
                                                                key={course.id}
                                                                className={`search-modal-item ${index === selectedResultIndex ? 'selected' : ''}`}
                                                                onClick={() => handleCourseSelect(course.slug)}
                                                                onMouseEnter={() => setSelectedResultIndex(index)}
                                                                role="option"
                                                                aria-selected={index === selectedResultIndex}
                                                            >
                                                                <div className="search-item-image">
                                                                    {course.image ? (
                                                                        <img src={getImageUrl(course.image)} alt={course.title} />
                                                                    ) : (
                                                                        <div className="search-item-image-placeholder">
                                                                            <i className="fas fa-book"></i>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                                <div className="search-item-content">
                                                                    <h4 className="search-item-title">{course.title}</h4>
                                                                    <div className="search-item-meta">
                                                                        <span className="search-item-category">
                                                                            <i className="fas fa-tag me-1"></i>
                                                                            {course.category?.title || 'Umum'}
                                                                        </span>
                                                                        {course.students_count !== undefined && (
                                                                            <span className="search-item-students">
                                                                                <i className="fas fa-users me-1"></i>
                                                                                {course.students_count} peserta
                                                                            </span>
                                                                        )}
                                                                    </div>
                                                                    {course.rating && (
                                                                        <div className="search-item-rating">
                                                                            <i className="fas fa-star text-warning"></i>
                                                                            <span className="rating-value">{course.rating.toFixed(1)}</span>
                                                                            <span className="rating-text">({course.number_of_rating || 0} rating)</span>
                                                                        </div>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                    <div className="search-modal-footer">
                                                        <button
                                                            className="btn-view-all"
                                                            onClick={handleSearchSubmit}
                                                        >
                                                            <i className="fas fa-arrow-right me-2"></i>
                                                            Lihat Semua Hasil
                                                        </button>
                                                    </div>
                                                </>
                                            ) : isSearching ? (
                                                <div className="search-modal-loading">
                                                    <div className="search-loading-spinner"></div>
                                                    <p>Mencari pembelajaran...</p>
                                                </div>
                                            ) : (
                                                <div className="search-modal-empty">
                                                    <i className="fas fa-search"></i>
                                                    <p>Tidak ada kursus yang cocok</p>
                                                    <small>Coba ubah kata kunci atau tekan Enter untuk pencarian lengkap</small>
                                                </div>
                                            )}
                                        </div>
                                    )}

                                    {/* ✨ Unified Suggestions Modal: Search History & Trending Searches */}
                                    {showSearchSuggestions && (searchHistory.length > 0 || trendingSearches.length > 0) && (
                                        <div className="search-modal search-suggestions-modal" role="listbox">
                                            {/* Section 1: Riwayat Pencarian (jika ada) */}
                                            {searchHistory.length > 0 && (
                                                <div className="search-suggestions-section search-history-section">
                                                    <div className="search-modal-header">
                                                        <span className="search-modal-title">
                                                            <i className="fas fa-history me-2"></i>
                                                            Riwayat Pencarian
                                                        </span>
                                                        <button
                                                            type="button"
                                                            className="btn-clear-history-inline"
                                                            onClick={clearSearchHistory}
                                                            title="Hapus semua riwayat pencarian"
                                                        >
                                                            <i className="fas fa-trash-alt me-1"></i>
                                                            Hapus
                                                        </button>
                                                    </div>
                                                    <div className="search-modal-content search-history-content">
                                                        {searchHistory.map((item, index) => (
                                                            <div
                                                                key={`history-${index}`}
                                                                className={`search-history-item ${index === selectedResultIndex ? 'selected' : ''}`}
                                                                onClick={() => handleHistoryItemClick(item)}
                                                                onMouseEnter={() => setSelectedResultIndex(index)}
                                                                role="option"
                                                                aria-selected={index === selectedResultIndex}
                                                                title={item}
                                                            >
                                                                <i className="fas fa-clock me-2"></i>
                                                                <span>{item}</span>
                                                                <button
                                                                    type="button"
                                                                    className="btn-remove-history-item"
                                                                    onClick={(e) => removeSearchHistoryItem(item, e)}
                                                                    title="Hapus dari riwayat"
                                                                    aria-label={`Hapus ${item} dari riwayat`}
                                                                >
                                                                    ✕
                                                                </button>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            )}

                                            {/* Section 2: Trending Searches (jika ada) */}
                                            {trendingSearches.length > 0 && (
                                                <div className={`search-suggestions-section search-trending-section ${searchHistory.length > 0 ? 'has-divider' : ''}`}>
                                                    <div className="search-modal-header search-trending-header">
                                                        <span className="search-modal-title">
                                                            <i className="fas fa-fire me-2"></i>
                                                            Pencarian Populer
                                                        </span>
                                                        {!searchHistory.length && (
                                                            <button
                                                                type="button"
                                                                className="search-modal-close"
                                                                onClick={() => setShowSearchSuggestions(false)}
                                                                aria-label="Tutup saran pencarian"
                                                            >
                                                                ✕
                                                            </button>
                                                        )}
                                                    </div>
                                                    <div className="search-trending-content-pills">
                                                        {trendingSearches.map((item, index) => {
                                                            const itemIdx = searchHistory.length + index;
                                                            return (
                                                                <div
                                                                    key={`trending-${index}`}
                                                                    className={`search-trending-item ${itemIdx === selectedResultIndex ? 'selected' : ''}`}
                                                                    onClick={() => handleTrendingItemClick(item)}
                                                                    onMouseEnter={() => setSelectedResultIndex(itemIdx)}
                                                                    role="option"
                                                                    aria-selected={itemIdx === selectedResultIndex}
                                                                    title={item}
                                                                >
                                                                    <i className="fas fa-fire"></i>
                                                                    <span>{item}</span>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    )}


                                </div>
                            )}

                            {/* User menu */}
                            {isLoggedIn() ? (
                                <div className="user-menu d-flex align-items-center gap-2">
                                    <InAppNotificationBell />
                                    <RoleIndicator compact={true} />
                                    {currentMenuType === 'admin' ? (
                                        <div
                                            className="nav-item dropdown"
                                            onMouseEnter={handleMouseEnter}
                                            onMouseLeave={handleMouseLeave}
                                        >
                                            <div className="nav-link admin-link nav-link-avatar">
                                                {renderAdminAvatarInNav()}
                                                <i className="fas fa-shield-alt nav-admin-role-icon"></i>
                                            </div>
                                            {/* Sinkron dengan AdminHeader: Header profil + menu ASN Corpu & Admin */}
                                            <ul className={`dropdown-menu admin-profile-dropdown ${dropdownOpen ? 'show' : ''}`}>
                                                <li className="admin-profile-header">
                                                    <div className="admin-profile-header-user">
                                                        <div className="admin-profile-header-avatar">
                                                            <UserAvatar
                                                                src={profile?.image}
                                                                name={profile?.full_name || userData?.full_name || 'Administrator'}
                                                                userId={userData?.user_id}
                                                                role={isSuperAdmin ? 'Super Administrator' : 'Administrator'}
                                                                userType={profile?.user_type || userData?.user_type}
                                                                organization={profile?.unor_nama || profile?.organization_unit_name}
                                                                position={profile?.position_name || profile?.jabatan_name || profile?.jenis_jabatan}
                                                                isOwnProfile={true}
                                                                size={34}
                                                                className="admin-profile-header-avatar-img"
                                                            />
                                                        </div>
                                                        <div className="admin-profile-header-info">
                                                            <div className="admin-profile-header-name" title={profile?.full_name || userData?.full_name || 'Administrator'}>
                                                                {profile?.full_name || userData?.full_name || 'Administrator'}
                                                            </div>
                                                            <div className="admin-profile-header-role">
                                                                <i className="fas fa-shield-alt me-1 text-warning"></i>
                                                                <span>{isSuperAdmin ? 'Super Administrator' : 'Administrator'}</span>
                                                            </div>
                                                        </div>
                                                    </div>
                                                </li>
                                                <li><hr className="admin-profile-divider" /></li>
                                                {renderAdminProfileDropdownItems(filteredAdminMenuItems)}
                                            </ul>
                                        </div>
                                    ) : currentMenuType === 'instructor' ? (
                                        <div
                                            className="nav-item dropdown"
                                            onMouseEnter={handleMouseEnter}
                                            onMouseLeave={handleMouseLeave}
                                        >
                                            <div className="nav-link instructor-link nav-link-avatar">
                                                {renderInstructorAvatarInNav()}
                                                <i className="fas fa-chalkboard-user nav-instructor-role-icon"></i>
                                            </div>
                                            <ul className={`dropdown-menu ${dropdownOpen ? 'show' : ''}`}>
                                                {renderDropdownItems(instructorMenuItems)}
                                            </ul>
                                        </div>
                                    ) : (
                                        <div
                                            className="nav-item dropdown"
                                            onMouseEnter={handleMouseEnter}
                                            onMouseLeave={handleMouseLeave}
                                        >
                                            <div className="nav-link student-link nav-link-avatar">
                                                {renderProfileAvatarInNav()}
                                                <i className="fas fa-graduation-cap nav-avatar-role-icon"></i>
                                            </div>
                                            <ul className={`dropdown-menu ${dropdownOpen ? 'show' : ''}`}>
                                                {renderDropdownItems(studentMenuItems)}
                                            </ul>
                                        </div>
                                    )}
                                </div>
                            ) : (
                                <div className="auth-buttons">
                                    <Link to="/login/" className="btn-login">
                                        <i className="fas fa-sign-in-alt me-2"></i>Masuk
                                    </Link>
                                </div>
                            )}
                        </div>
                    </div>
                </div>
                {/* Decorative bottom accent glow bar */}
                <div className="header-bottom-accent" aria-hidden="true" />
            </nav>
        </header>
    );
}

export default memo(BaseHeader);