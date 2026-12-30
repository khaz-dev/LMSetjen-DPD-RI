import { useState, useEffect, lazy, Suspense, useMemo, useRef } from "react";
import { Route, Routes, BrowserRouter, Navigate } from "react-router-dom";
import { HelmetProvider } from "react-helmet-async";

import { ProfileContext, WishlistContext, RolesContext } from "./views/plugin/Context";
// ✨ PHASE 11.12: Import Page Cache Context for seamless navigation
import { PageCacheProvider } from "./views/plugin/PageCacheContext";
import apiInstance from "./utils/axios";
import useAxios from "./utils/useAxios";
import UserData from "./views/plugin/UserData";

// Import theme provider
import ThemeProvider from "./components/ThemeProvider";
import { AvatarPreviewProvider } from "./components/Common/AvatarPreviewContext";

// ✨ PHASE 11.1: Import Feedback Floating Button
import FeedbackFloatingButton from "./components/Feedback/FeedbackFloatingButton";
// ✨ AI Assistant Avatar (Si Manta) - Pojok Kiri Bawah
import SiMantaAvatar from "./components/AIAssistant/SiMantaAvatar";

// Import mobile-optimized Toast styles
import "./views/plugin/toast-mobile.css";

// ✨ PHASE 4.9: Import performance optimization styles
// NOTE: Instructor sidebar CSS is embedded in performance.css to ensure global bundling
import "./styles/performance.css";

import MainWrapper from "./layouts/MainWrapper";
import PrivateRoute from "./layouts/PrivateRoute";
import RoleRoute from "./layouts/RoleRoute";

// Lazy load all route components for better performance
// Auth Routes
const Login = lazy(() => import("./views/auth/Login"));
const SSOLogin = lazy(() => import("./views/auth/SSOLogin"));

// Base Routes
const Index = lazy(() => import("./views/base/Index"));
const CourseDetail = lazy(() => import("./views/base/CourseDetail"));
const InstructorProfilePage = lazy(() => import("./views/base/InstructorProfilePage"));
const Search = lazy(() => import("./views/base/Search"));
const UserGuide = lazy(() => import("./views/base/UserGuide"));
const Contact = lazy(() => import("./views/base/Contact"));
const Tentang = lazy(() => import("./views/base/Tentang"));
const Capaian = lazy(() => import("./views/base/Capaian"));
const CertificateValidation = lazy(() => import("./views/base/CertificateValidation"));
const CertificateVerify = lazy(() => import("./views/base/CertificateVerify"));
const PrivacyPolicy = lazy(() => import("./views/base/PrivacyPolicy"));
const TermsAndConditions = lazy(() => import("./views/base/TermsAndConditions"));
const CookiePolicy = lazy(() => import("./views/base/CookiePolicy"));
const NotFound = lazy(() => import("./views/base/NotFound"));
const Rankings = lazy(() => import("./views/base/Rankings"));

// Student Routes
const StudentDashboard = lazy(() => import("./views/student/Dashboard"));
const StudentCourses = lazy(() => import("./views/student/Courses"));
const StudentCourseDetail = lazy(() => import("./views/student/CourseDetail"));
const StudentNotes = lazy(() => import("./views/student/Notes"));
const StudentForum = lazy(() => import("./views/student/Forum"));
const StudentTestimonials = lazy(() => import("./views/student/Testimonials"));
const Wishlist = lazy(() => import("./views/student/Wishlist"));
const StudentProfile = lazy(() => import("./views/student/Profile"));
const SertifikatKursus = lazy(() => import("./views/student/SertifikatKursus"));  // ✨ PHASE 4.228: Student certificate page
const Activities = lazy(() => import("./views/student/Activities"));  // ✨ PHASE 53: Student activities history page
const ModulePlayerPage = lazy(() => import("./views/student/ModulePlayerPage")); // E-Learning SCORM 1.2 & H5P Player Page
const StudentIDP = lazy(() => import("./views/student/StudentIDP"));
const SupervisorIDP = lazy(() => import("./views/student/SupervisorIDP"));
const StudentCorpu = lazy(() => import("./views/student/StudentCorpu"));

// Instructor Routes
const Dashboard = lazy(() => import("./views/instructor/Dashboard"));
const Courses = lazy(() => import("./views/instructor/Courses"));
const InstructorTestimonials = lazy(() => import("./views/instructor/Testimonials"));
const Review = lazy(() => import("./views/instructor/Review"));
const Students = lazy(() => import("./views/instructor/Students"));
const InstructorNotifications = lazy(() => import("./views/instructor/InstructorNotifications")); // ✨ PHASE 64: Instructor notifications page
const QA = lazy(() => import("./views/instructor/QA"));
const Profile = lazy(() => import("./views/instructor/Profile"));
const CourseCreate = lazy(() => import("./views/instructor/CourseCreate"));
const CourseEdit = lazy(() => import("./views/instructor/CourseEdit"));
const CourseEditCurriculum = lazy(() => import("./views/instructor/CourseEditCurriculum"));
const CourseQuiz = lazy(() => import("./views/instructor/CourseQuiz"));
const CourseGamification = lazy(() => import("./views/instructor/CourseGamification"));
const CourseCertificateDesign = lazy(() => import("./views/instructor/CourseCertificateDesign"));
const InstructorCoursePreview = lazy(() => import("./views/instructor/InstructorCoursePreview"));
const CourseEvaluation = lazy(() => import("./views/instructor/CourseEvaluation"));

// Admin Routes
const DashboardAdmin = lazy(() => import("./views/admin/DashboardAdmin"));
const UsersAdmin = lazy(() => import("./views/admin/UsersAdmin"));
const SystemDocumentation = lazy(() => import("./views/admin/SystemDocumentation"));
// ✨ PHASE 4: Merged content management page (replaces CourseReviewAdmin, TestimonialsAdmin, KelolaMaterialAdmin)
const ContentManagementAdmin = lazy(() => import("./views/admin/ContentManagementAdmin"));
const CertificateSettingsAdmin = lazy(() => import("./views/admin/CertificateSettingsAdmin"));
// ✨ PHASE 4.37+: Dedicated admin course review detail page
const AdminCourseReviewDetail = lazy(() => import("./views/admin/AdminCourseReviewDetail"));
// Dedicated Admin Direct Course Editor (Instant Live Update)
const AdminCourseEdit = lazy(() => import("./views/admin/AdminCourseEdit"));
// ✨ PHASE 5.2: Dedicated admin course evaluation, exam verification, and JP recap page
const AdminCourseEvaluation = lazy(() => import("./views/admin/AdminCourseEvaluation"));
// ✨ PHASE 4.210: Unified reports management page
const ReportsAdmin = lazy(() => import("./views/admin/ReportsAdmin"));
const EvaluationAuditAdmin = lazy(() => import("./views/admin/EvaluationAuditAdmin"));
// ✨ PHASE 4.210 / 11.3: Dedicated System Diagnostics & Technical Architecture Center
const SystemAdmin = lazy(() => import("./views/admin/SystemAdmin"));
// ✨ PHASE 11.1: Admin Feedback Management
const AdminFeedback = lazy(() => import("./views/admin/AdminFeedback"));
const SystemTestAdmin = lazy(() => import("./views/admin/SystemTestAdmin"));
const CorpuGovernanceAdmin = lazy(() => import("./views/admin/CorpuGovernanceAdmin"));
const HCDPAdmin = lazy(() => import("./views/admin/HCDPAdmin"));
const CorpuIDPVerificationAdmin = lazy(() => import("./views/admin/CorpuIDPVerificationAdmin"));

// Loading component for Suspense fallback - Centered spinner
const LoadingFallback = () => (
    <div 
        className="d-flex justify-content-center align-items-center" 
        style={{ 
            minHeight: "100vh",
            background: "rgba(255, 255, 255, 0.98)",
            paddingTop: "85px"
        }}
    >
        <div className="text-center">
            <div 
                className="spinner-border text-primary" 
                role="status"
                style={{
                    width: "2.5rem",
                    height: "2.5rem",
                    borderWidth: "0.25rem"
                }}
            >
                <span className="visually-hidden">Memuat...</span>
            </div>
            <p className="mt-3 text-muted" style={{ fontSize: "0.95rem" }}>Memuat halaman...</p>
        </div>
    </div>
);

function App() {
    const [wishlistCount, setWishlistCount] = useState(0);
    const [wishlistItems, setWishlistItems] = useState([]);
    const [profile, setProfile] = useState(null);
    // PHASE 4: State for multi-role support with lazy initialization from token
    const [availableRoles, setAvailableRoles] = useState(() => {
        try {
            const u = UserData();
            if (u?.available_roles && Array.isArray(u.available_roles) && u.available_roles.length > 0) {
                return u.available_roles;
            }
            if (u?.roles && typeof u.roles === 'string') {
                return u.roles.split(',').map(r => r.trim()).filter(Boolean);
            }
        } catch (e) {}
        return [];
    });
    const [currentRole, setCurrentRole] = useState(() => {
        try {
            const u = UserData();
            return u?.current_role || u?.role || null;
        } catch (e) {
            return null;
        }
    });
    const [rolesLoading, setRolesLoading] = useState(false);

    // Global listener for role change events across the application
    useEffect(() => {
        const handleAuthRoleChanged = (e) => {
            const detail = e.detail;
            if (detail?.current_role) {
                setCurrentRole(detail.current_role);
            }
            if (detail?.available_roles && Array.isArray(detail.available_roles)) {
                setAvailableRoles(detail.available_roles);
            }
        };

        window.addEventListener('authRoleChanged', handleAuthRoleChanged);
        return () => window.removeEventListener('authRoleChanged', handleAuthRoleChanged);
    }, []);
    
    // ✨ PHASE 4.177: Fetch guards to prevent duplicate API calls in React Strict Mode
    const hasFetchedRef = useRef(false);

    // PHASE 4: Fetch available roles for multi-role users (returns Promise)
    const fetchAvailableRoles = () => {
        try {
            const userData = UserData();
            if (userData?.user_id) {
                setRolesLoading(true);
                return useAxios.get(`auth/available-roles/`).then((res) => {
                    const roles = res.data.available_roles || [];
                    const activeRole = res.data.current_role || null;
                    setAvailableRoles(roles);
                    setCurrentRole(activeRole);
                    setRolesLoading(false);
                    return res.data;
                }).catch((error) => {
                    // Fallback: try to get roles from user data
                    if (userData?.roles) {
                        const roles = userData.roles.split(',').map(r => r.trim()).filter(Boolean);
                        setAvailableRoles(roles);
                        setCurrentRole(userData.current_role || userData.role || roles[0]);
                    }
                    setRolesLoading(false);
                    return null;
                });
            }
        } catch (error) {
            setRolesLoading(false);
        }
        return Promise.resolve(null);
    };

    const refreshWishlistCount = () => {
        try {
            const userData = UserData();
            if (userData?.user_id) {
                return apiInstance.get(`student/wishlist/${userData.user_id}/`).then((res) => {
                    const data = res.data?.results || res.data || [];
                    const items = Array.isArray(data) ? data : [];
                    setWishlistItems(items);
                    setWishlistCount(items.length);
                    return items;
                }).catch(() => {
                    setWishlistItems([]);
                    setWishlistCount(0);
                    return [];
                });
            }
        } catch (error) {
            setWishlistItems([]);
            setWishlistCount(0);
        }
        return Promise.resolve([]);
    };

    useEffect(() => {
        const isModulePlayerRoute =
            typeof window !== "undefined" &&
            (/^\/modules\/[^/]+\/player\/?$/.test(window.location.pathname) || window.self !== window.top);
        if (isModulePlayerRoute) return;

        // ✨ PHASE 4.177: Skip if data is already loaded (prevents duplicates in React Strict Mode)
        if (profile?.id || profile?.full_name) return;
        
        // Guard against duplicate API calls in React Strict Mode
        if (hasFetchedRef.current) return;
        hasFetchedRef.current = true;
        
        try {
            const userData = UserData();
            
            // Only fetch user data if user is logged in
            if (userData?.user_id) {
                refreshWishlistCount();
                // PHASE 4: Fetch available roles for multi-role support
                fetchAvailableRoles();
                
                useAxios.get(`user/profile/${userData.user_id}/`).then((res) => {
                    setProfile(res.data);
                }).catch((error) => {
                    if (process.env.NODE_ENV === "development") {
                    }
                    setProfile(null);
                });
            } else {
                // Clear data for non-logged-in users
                setWishlistItems([]);
                setWishlistCount(0);
                setProfile(null);
            }
        } catch (error) {
            if (process.env.NODE_ENV === "development") {
            }
            setWishlistItems([]);
            setWishlistCount(0);
            setProfile(null);
        }
    }, [profile?.id, profile?.full_name]);

    // Memoize context values to prevent unnecessary re-renders
    const wishlistContextValue = useMemo(
        () => [wishlistCount, setWishlistCount, refreshWishlistCount, wishlistItems, setWishlistItems],
        [wishlistCount, wishlistItems]
    );

    const profileContextValue = useMemo(
        () => [profile, setProfile],
        [profile]
    );

    // PHASE 4: Memoize roles context value (including direct state setters)
    const rolesContextValue = useMemo(
        () => ({ 
            availableRoles, 
            currentRole, 
            rolesLoading, 
            fetchAvailableRoles, 
            setCurrentRole, 
            setAvailableRoles 
        }),
        [availableRoles, currentRole, rolesLoading]
    );

    return (
        <HelmetProvider>
            {/* ✨ PHASE 11.12: Page Cache Provider for seamless navigation */}
            <PageCacheProvider>
            <WishlistContext.Provider value={wishlistContextValue}>
                <ProfileContext.Provider value={profileContextValue}>
                    <RolesContext.Provider value={rolesContextValue}>
                    <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
                        <ThemeProvider>
                        <AvatarPreviewProvider>
                        <MainWrapper>
                            <Suspense fallback={<LoadingFallback />}>
                                <Routes>
                                    <Route path="/login/" element={<Login />} />
                                    <Route path="/sso/:sso_token/" element={<SSOLogin />} />
                                    <Route path="/sso/login/:sso_token/" element={<SSOLogin />} />
                                    {/* S-01 FIX: Fitur password reset dihapus — login hanya via Google OAuth dan SSO Nusa DPD */}
                                    <Route path="/forgot-password/" element={<Navigate to="/login/" replace />} />
                                    <Route path="/create-new-password/" element={<Navigate to="/login/" replace />} />

                                {/* Base Routes */}
                                <Route path="/" element={<Index />} />
                                <Route path="/course-detail/:slug/" element={<CourseDetail />} />
                                <Route path="/instructor-profile/:teacher_id/" element={<InstructorProfilePage />} />
                                <Route path="/search/" element={<Search />} />
                                <Route path="/courses/" element={<Navigate to="/search/" replace />} />
                                <Route path="/courses" element={<Navigate to="/search/" replace />} />
                                <Route path="/rankings/" element={<Rankings />} />
                                <Route path="/user-guide/" element={<UserGuide />} />
                                <Route path="/contact/" element={<Contact />} />
                                <Route path="/tentang/" element={<Tentang />} />
                                <Route path="/capaian/" element={<Capaian />} />
                                <Route path="/certificate/validate/:validation_token/" element={<CertificateValidation />} />
                                <Route path="/certificate/verify/" element={<CertificateVerify />} />
                                <Route path="/verify-certificate/" element={<CertificateVerify />} />
                                <Route path="/cek-sertifikat/" element={<CertificateVerify />} />
                                <Route path="/privacy-policy/" element={<PrivacyPolicy />} />
                                <Route path="/terms-and-conditions/" element={<TermsAndConditions />} />
                                <Route path="/cookie-policy/" element={<CookiePolicy />} />
                                <Route path="/modules/:moduleId/player/" element={<ModulePlayerPage />} />

                                {/* Student Routes */}
                                <Route
                                    path="/student/dashboard/"
                                    element={
                                        <PrivateRoute>
                                            <RoleRoute allowedRoles={["student"]}>
                                                <StudentDashboard />
                                            </RoleRoute>
                                        </PrivateRoute>
                                    }
                                />
                                <Route
                                    path="/student/courses/"
                                    element={
                                        <PrivateRoute>
                                            <RoleRoute allowedRoles={["student"]}>
                                                <StudentCourses />
                                            </RoleRoute>
                                        </PrivateRoute>
                                    }
                                />
                                <Route
                                    path="/student/courses/:enrollment_id/"
                                    element={
                                        <PrivateRoute>
                                            <RoleRoute allowedRoles={["student"]}>
                                                <StudentCourseDetail />
                                            </RoleRoute>
                                        </PrivateRoute>
                                    }
                                />
                                <Route
                                    path="/student/forum/"
                                    element={
                                        <PrivateRoute>
                                            <RoleRoute allowedRoles={["student"]}>
                                                <StudentForum />
                                            </RoleRoute>
                                        </PrivateRoute>
                                    }
                                />
                                <Route
                                    path="/student/forum-diskusi/"
                                    element={
                                        <PrivateRoute>
                                            <RoleRoute allowedRoles={["student"]}>
                                                <StudentForum />
                                            </RoleRoute>
                                        </PrivateRoute>
                                    }
                                />
                            <Route
                                path="/student/catatan/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["student"]}>
                                            <StudentNotes />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/student/notes/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["student"]}>
                                            <StudentNotes />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/student/wishlist/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["student"]}>
                                            <Wishlist />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/student/kursus-ingin-dipelajari/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["student"]}>
                                            <Wishlist />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />

                            <Route
                                path="/student/profile/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["student"]}>
                                            <StudentProfile />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/student/testimonials/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["student"]}>
                                            <StudentTestimonials />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/student/sertifikat/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["student"]}>
                                            <SertifikatKursus />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/student/activities/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["student"]}>
                                            <Activities />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/student/idp/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["student"]}>
                                            <StudentIDP />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/student/team-idp/"
                                element={<Navigate to="/student/idp/?tab=team" replace />}
                            />
                            <Route
                                path="/student/corpu/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["student"]}>
                                            <StudentCorpu />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            
                            {/* Instructor Routes */}

                            <Route
                                path="/instructor/dashboard/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor"]}>
                                            <Dashboard />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            
                            <Route
                                path="/instructor/courses/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor"]}>
                                            <Courses />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/instructor/reviews/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor"]}>
                                            <Review />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/instructor/students/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor"]}>
                                            <Students />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/instructor/notifications/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor"]}>
                                            <InstructorNotifications />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/instructor/activities/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor"]}>
                                            <InstructorNotifications />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />

                            <Route                                path="/instructor/question-answer/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor"]}>
                                            <QA />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />

                            <Route                                path="/instructor/profile/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor"]}>
                                            <Profile />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/instructor/testimonials/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor"]}>
                                            <InstructorTestimonials />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/instructor/create-course/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor", "admin"]}>
                                            <CourseCreate />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/instructor/edit-course/:course_id/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor", "admin"]}>
                                            <CourseEdit />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/instructor/edit-course/:course_id/curriculum/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor", "admin"]}>
                                            <CourseEditCurriculum />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/instructor/edit-course/:course_id/quiz/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor", "admin"]}>
                                            <CourseQuiz />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/instructor/edit-course/:course_id/gamification/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor", "admin"]}>
                                            <CourseGamification />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/instructor/edit-course/:course_id/certificate/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor", "admin"]}>
                                            <CourseCertificateDesign />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/instructor/courses/:course_id/certificate/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor", "admin"]}>
                                            <CourseCertificateDesign />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/instructor/preview-course/:course_id/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor", "admin"]}>
                                            <InstructorCoursePreview />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/instructor/courses/:course_id/evaluation/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor", "admin"]}>
                                            <CourseEvaluation />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/instructor/course-evaluation/:course_id/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["teacher", "instructor", "admin"]}>
                                            <CourseEvaluation />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />

                            {/* Admin Routes */}
                            <Route
                                path="/admin/dashboard/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["admin"]}>
                                            <DashboardAdmin />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/admin/users/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["admin"]}>
                                            <UsersAdmin />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/admin/corpu-governance/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["admin"]}>
                                            <CorpuGovernanceAdmin />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/admin/hcdp/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["admin"]}>
                                            <HCDPAdmin />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/admin/corpu-idp-rekap/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["admin"]}>
                                            <CorpuIDPVerificationAdmin />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/admin/idp/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["admin"]}>
                                            <Navigate to="/admin/corpu-governance/?tab=idp-periods" replace />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            {/* ✨ PHASE 4: Unified content management page */}
                            <Route
                                path="/admin/content-management/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["admin"]}>
                                            <ContentManagementAdmin />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            {/* Redirect to Content Management Certificate Design Tab */}
                            <Route
                                path="/admin/certificate-settings/"
                                element={<Navigate to="/admin/content-management/?tab=certificate" replace />}
                            />
                            <Route
                                path="/admin/certificate-settings"
                                element={<Navigate to="/admin/content-management/?tab=certificate" replace />}
                            />
                            {/* ✨ PHASE 4.37+: Dedicated admin course review detail page */}
                            <Route
                                path="/admin/review-course/:course_id/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["admin"]}>
                                            <AdminCourseReviewDetail />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            {/* Dedicated Admin Direct Course Editor (Instant Live Update) */}
                            <Route
                                path="/admin/courses/:course_id/edit/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["admin"]}>
                                            <AdminCourseEdit />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            {/* ✨ PHASE 5.2: Dedicated Admin Course Evaluation & Exam Verification (UAT Skenario 5) */}
                            <Route
                                path="/admin/courses/:course_id/evaluation/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["admin"]}>
                                            <AdminCourseEvaluation />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/admin/course-evaluation/:course_id/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["admin"]}>
                                            <AdminCourseEvaluation />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            {/* ✨ PHASE 4.210: Unified reports management page */}
                            <Route
                                path="/admin/reports/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["admin"]}>
                                            <ReportsAdmin />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            {/* ✨ Dedicated Evaluation & ASN 20 JP Competency Audit Center */}
                            <Route
                                path="/admin/evaluation/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["admin"]}>
                                            <EvaluationAuditAdmin />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/admin/evaluation"
                                element={<Navigate to="/admin/evaluation/" replace />}
                            />
                            {/* ✨ User Feedback Management (Consolidated into Unified Reports Center) */}
                            <Route
                                path="/admin/feedback/"
                                element={<Navigate to="/admin/reports/?tab=feedback" replace />}
                            />
                            <Route
                                path="/admin/feedback"
                                element={<Navigate to="/admin/reports/?tab=feedback" replace />}
                            />
                            {/* ✨ Dedicated System Diagnostics & Technical Architecture Center */}
                            <Route
                                path="/admin/system/"
                                element={
                                    <PrivateRoute>
                                        <RoleRoute allowedRoles={["admin"]}>
                                            <SystemAdmin />
                                        </RoleRoute>
                                    </PrivateRoute>
                                }
                            />
                            <Route
                                path="/admin/system"
                                element={<Navigate to="/admin/system/" replace />}
                            />
                            {/* Redirects to System Diagnostics & Technical Architecture Center */}
                            <Route
                                path="/admin/system-test/"
                                element={<Navigate to="/admin/system/?tab=diagnostics" replace />}
                            />
                            <Route
                                path="/admin/system-test"
                                element={<Navigate to="/admin/system/?tab=diagnostics" replace />}
                            />
                            <Route
                                path="/admin/documentation/"
                                element={<Navigate to="/admin/system/?tab=docs" replace />}
                            />
                            <Route
                                path="/admin/documentation"
                                element={<Navigate to="/admin/system/?tab=docs" replace />}
                            />
                            {/* Backward compatibility redirects */}
                            <Route
                                path="/admin/review-courses/"
                                element={<Navigate to="/admin/content-management/?tab=courses" replace />}
                            />
                            <Route
                                path="/admin/testimonials/"
                                element={<Navigate to="/admin/content-management/?tab=testimonials" replace />}
                            />
                            <Route
                                path="/admin/kelola-materi/"
                                element={<Navigate to="/admin/content-management/?tab=materials" replace />}
                            />

                            {/* 404 Not Found - Must be last */}
                            <Route path="*" element={<NotFound />} />
                        </Routes>
                        </Suspense>
                    </MainWrapper>
                    {/* ✨ PHASE 11.1: Feedback floating button & SiManta AI hidden inside module player iframes */}
                    {!(typeof window !== "undefined" && (/^\/modules\/[^/]+\/player\/?$/.test(window.location.pathname) || window.self !== window.top)) && (
                        <>
                            <FeedbackFloatingButton />
                            <SiMantaAvatar />
                        </>
                    )}
                        </AvatarPreviewProvider>
                </ThemeProvider>
            </BrowserRouter>
            </RolesContext.Provider>
            </ProfileContext.Provider>
        </WishlistContext.Provider>
        </PageCacheProvider>
        </HelmetProvider>
    );
}

export default App;
