import React, { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import Swal from "sweetalert2";
import useAxios from "../../../utils/useAxios";
import UserData from "../../plugin/UserData";
import { getImageUrl, getCourseCurriculumSummary, getFeatureIconDisplay, calculateCourseJP } from "../../../utils/courseUtils";
import { getMediaUrl } from "../../../utils/constants";
import { calculateTotalDuration } from "../../../utils/durationUtils";

const CourseSidebar = ({
    course,
    isInWishlist: parentIsInWishlist,
    isLoadingWishlist: parentIsLoadingWishlist,
    onWishlistToggle,
    setActiveTab
}) => {
    const [activeAccordion, setActiveAccordion] = useState("");
    const [isEnrolled, setIsEnrolled] = useState(false);
    const [enrollmentId, setEnrollmentId] = useState(null);
    const [localIsInWishlist, setLocalIsInWishlist] = useState(false);
    const [loading, setLoading] = useState(false);
    const navigate = useNavigate();
    const userData = UserData();
    const [accessInfo, setAccessInfo] = useState({ canAccess: true, message: "" });

    // Use parent wishlist state if provided, otherwise use local state
    const isInWishlist = parentIsInWishlist !== undefined ? parentIsInWishlist : localIsInWishlist;
    const isLoadingWishlist = parentIsLoadingWishlist || loading;

    const toggleAccordion = (section) => {
        setActiveAccordion(activeAccordion === section ? "" : section);
    };

    // Check enrollment and wishlist status on component mount
    useEffect(() => {
        if (userData?.user_id && course?.id) {
            checkEnrollmentStatus();
            // Only check wishlist if not managed by parent
            if (parentIsInWishlist === undefined) {
                checkWishlistStatus();
            }
        }
    }, [userData?.user_id, course?.id, parentIsInWishlist]);

    const checkEnrollmentStatus = async () => {
        try {
            const response = await useAxios.get(`course/check-enrollment/${course.id}/${userData.user_id}/`);
            setIsEnrolled(response.data.is_enrolled);
            setEnrollmentId(response.data.enrollment_id || null);
            if (response.data.can_access !== undefined) {
                setAccessInfo({
                    canAccess: response.data.can_access,
                    message: response.data.restriction_message || ""
                });
            }
        } catch (error) {
            console.error("Error checking enrollment:", error);
        }
    };

    const checkWishlistStatus = async () => {
        try {
            const response = await useAxios.get(`student/wishlist/${userData.user_id}/`);
            // Handle paginated API response
            const wishlistData = response.data?.results || response.data || [];
            const wishlistItems = Array.isArray(wishlistData) ? wishlistData : [];
            const isInList = wishlistItems.some(item => item.course?.id === course.id);
            setLocalIsInWishlist(isInList);
        } catch (error) {
            console.error("Error checking wishlist:", error);
        }
    };

    const handleEnrollment = async () => {
        // Check if user is logged in
        if (!userData?.user_id) {
            Swal.fire({
                icon: 'warning',
                title: 'Login Diperlukan',
                text: 'Silakan login untuk mendaftar di kursus ini',
                confirmButtonText: 'Ke Halaman Login',
                confirmButtonColor: '#0d9488'
            }).then((result) => {
                if (result.isConfirmed) {
                    navigate('/login');
                }
            });
            return;
        }

        // Check audience accessibility
        if (accessInfo.canAccess === false) {
            Swal.fire({
                icon: 'warning',
                title: 'Akses Khusus Dibatasi',
                text: accessInfo.message || 'Akun Anda tidak memenuhi klasifikasi peserta untuk kursus ini.',
                confirmButtonColor: '#002B49'
            });
            return;
        }

        setLoading(true);
        try {
            const formData = new FormData();
            formData.append('course_id', course.id);
            formData.append('user_id', userData.user_id);

            const response = await useAxios.post('course/enroll/', formData);

            Swal.fire({
                icon: 'success',
                title: 'Pendaftaran Berhasil!',
                text: 'Anda telah berhasil mendaftar di kursus ini',
                confirmButtonColor: '#0d9488'
            });

            setIsEnrolled(true);
            if (response.data?.enrollment_id) {
                setEnrollmentId(response.data.enrollment_id);
            }

            // Redirect to student dashboard or course player
            setTimeout(() => {
                navigate(`/student/courses/${response.data.enrollment_id}/`);
            }, 1500);

        } catch (error) {
            console.error("Enrollment error:", error);
            Swal.fire({
                icon: 'error',
                title: 'Pendaftaran Gagal',
                text: error.response?.data?.error || error.response?.data?.message || 'Gagal mendaftar di kursus. Silakan coba lagi.',
                confirmButtonColor: '#dc3545'
            });
        } finally {
            setLoading(false);
        }
    };

    const handleWishlist = async () => {
        // Use parent handler if provided
        if (onWishlistToggle) {
            onWishlistToggle();
            return;
        }

        // Otherwise use local handler
        // Check if user is logged in
        if (!userData?.user_id) {
            Swal.fire({
                icon: 'warning',
                title: 'Login Diperlukan',
                text: 'Silakan login untuk menyimpan kursus yang ingin dipelajari',
                confirmButtonText: 'Ke Halaman Login',
                confirmButtonColor: '#0d9488'
            }).then((result) => {
                if (result.isConfirmed) {
                    navigate('/login');
                }
            });
            return;
        }

        // Check audience accessibility
        if (accessInfo.canAccess === false) {
            Swal.fire({
                icon: 'warning',
                title: 'Akses Khusus Dibatasi',
                text: accessInfo.message || 'Akun Anda tidak memenuhi klasifikasi peserta untuk kursus ini.',
                confirmButtonColor: '#002B49'
            });
            return;
        }

        setLoading(true);
        try {
            // Backend uses POST for both add and remove (toggle logic)
            const formData = new FormData();
            formData.append('course_id', course.id);
            formData.append('user_id', userData.user_id);

            await useAxios.post(`student/wishlist/${userData.user_id}/`, formData);

            if (isInWishlist) {
                // Was in wishlist, now removed
                Swal.fire({
                    icon: 'success',
                    title: 'Dihapus dari Daftar',
                    text: 'Kursus telah dihapus dari daftar kursus yang ingin Anda pelajari',
                    timer: 1500,
                    showConfirmButton: false
                });
                setLocalIsInWishlist(false);
            } else {
                // Was not in wishlist, now added
                Swal.fire({
                    icon: 'success',
                    title: 'Disimpan untuk Dipelajari',
                    text: 'Kursus telah ditambahkan ke daftar kursus yang ingin Anda pelajari',
                    timer: 1500,
                    showConfirmButton: false
                });
                setLocalIsInWishlist(true);
            }
        } catch (error) {
            console.error("Wishlist error:", error);
            Swal.fire({
                icon: 'error',
                title: 'Gagal Memperbarui',
                text: error.response?.data?.message || 'Gagal memperbarui kursus yang ingin dipelajari. Silakan coba lagi.',
                confirmButtonColor: '#dc3545'
            });
        } finally {
            setLoading(false);
        }
    };

    // Multi-role support: check active role (admin, instructor, student)
    const currentRole = userData?.current_role || userData?.role;
    const isStudentMode = currentRole === "student";
    const isAdmin = (currentRole === "admin" || userData?.role === "admin") && !isStudentMode;
    // Filter out students (teacher_id = 0) before comparing teacher IDs
    const isInstructorCourse = userData?.teacher_id > 0 && course?.teacher?.id === userData.teacher_id;
    const showManageInstructor = isInstructorCourse && !isStudentMode;
    const isPendingReview = ["Review", "Draft", "Rejected"].includes(course?.platform_status);
    const isAccessRestricted = !isAdmin && !showManageInstructor && !isEnrolled && accessInfo.canAccess === false;

    // ✅ ALL HARDCODED DATA REMOVED - Now using backend data:
    // - course.features (replaces courseFeatures)
    // - course.requirements (replaces requirements)
    // - course.learning_outcomes (replaces learningOutcomes)
    // - course.resources (replaces downloadableResources)
    // - No more courseIncludes array - can be derived from course data

    // Derive smart features if course.features is empty
    const curriculumLessons = (course?.curriculum || []).flatMap(s => s.variant_items || s.items || []);
    const durationData = calculateTotalDuration(course?.lectures?.length ? course.lectures : curriculumLessons);
    const { sectionsCount, lessonsCount } = getCourseCurriculumSummary(course);
    const totalJP = calculateCourseJP(course);
    const smartFeatures = (course?.features && course.features.length > 0)
        ? course.features
        : [
            { id: 'f0', icon: 'fas fa-award', text: `${totalJP} Jam Pelatihan (UU No. 20/2023)`, highlight: true },
            { id: 'f1', icon: 'fas fa-video', text: `${lessonsCount || 1} Materi Pembelajaran`, highlight: false },
            { id: 'f2', icon: 'fas fa-clock', text: durationData?.withJP || 'Waktu Fleksibel', highlight: false },
            { id: 'f3', icon: 'fas fa-layer-group', text: `${sectionsCount || 1} Modul Terstruktur`, highlight: false },
            { id: 'f4', icon: 'fas fa-certificate', text: 'Sertifikat Kelulusan Resmi', highlight: true },
            { id: 'f5', icon: 'fas fa-laptop-code', text: 'Modul Interaktif & SCORM', highlight: false },
            { id: 'f6', icon: 'fas fa-infinity', text: 'Akses Penuh Fleksibel', highlight: false }
        ];

    return (
        <div className="course-sidebar-sticky">
            {/* Unified Modern Card */}
            <div className="card border-0 shadow-sm rounded-4 overflow-hidden bg-white mb-3">
                {/* Media Preview Header */}
                <div className="position-relative overflow-hidden" style={{ maxHeight: "175px" }}>
                    <img
                        src={getImageUrl(course?.image) || '/images/placeholders/default-course.svg'}
                        alt={course?.title}
                        className="w-100 object-fit-cover"
                        loading="lazy"
                        decoding="async"
                        style={{ height: '175px' }}
                        onError={(e) => {
                            e.target.src = '/images/placeholders/default-course.svg';
                        }}
                    />

                    {/* Dark gradient overlay */}
                    <div
                        className="position-absolute top-0 start-0 w-100 h-100"
                        style={{ background: 'linear-gradient(to top, rgba(0,0,0,0.65) 0%, rgba(0,0,0,0.1) 60%, transparent 100%)' }}
                    />

                    {/* Badge Bobot JP */}
                    <div
                        className="position-absolute top-0 start-0 m-2 badge"
                        style={{
                            background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
                            color: 'white',
                            padding: '0.35rem 0.7rem',
                            borderRadius: '8px',
                            fontSize: '0.75rem',
                            fontWeight: '700',
                            letterSpacing: '0.03em',
                            boxShadow: '0 2px 8px rgba(0,0,0,0.25)',
                            zIndex: 2
                        }}
                        title="Bobot Jam Pelatihan (1 JP = 45 menit / UU ASN No. 20/2023 Pasal 49)"
                    >
                        <i className="fas fa-award me-1"></i>{totalJP} JP
                    </div>

                    {/* Play Button Overlay - Only render if course has a valid video */}
                    {Boolean(
                        course?.file &&
                        course?.file_type !== 'scorm' &&
                        typeof course?.file === 'string' &&
                        course?.file.trim() !== '' &&
                        !course?.file.toLowerCase().endsWith('.zip') &&
                        !course?.file.toLowerCase().endsWith('.rar') &&
                        !course?.file.toLowerCase().endsWith('.pdf')
                    ) && (
                            <div className="position-absolute top-50 start-50 translate-middle">
                                <button
                                    className="btn rounded-circle d-flex align-items-center justify-content-center sidebar-play-btn"
                                    data-bs-toggle="modal"
                                    data-bs-target="#coursePreviewModal"
                                    aria-label="Preview Video Kursus"
                                    title="Tonton Preview Kursus"
                                    style={{
                                        width: '48px',
                                        height: '48px',
                                        background: 'rgba(255, 255, 255, 0.95)',
                                        backdropFilter: 'blur(4px)',
                                        boxShadow: '0 4px 16px rgba(0,0,0,0.25)',
                                        border: 'none',
                                        transition: 'all 0.25s ease'
                                    }}
                                >
                                    <i className="fas fa-play text-teal" style={{ color: '#0d9488', fontSize: '0.95rem', marginLeft: '2px' }}></i>
                                </button>
                            </div>
                        )}

                    {/* Badge GRATIS */}
                    <div
                        className="position-absolute top-0 end-0 m-2 badge"
                        style={{
                            background: 'linear-gradient(135deg, #0d9488 0%, #0f766e 100%)',
                            color: 'white',
                            padding: '0.35rem 0.7rem',
                            borderRadius: '8px',
                            fontSize: '0.75rem',
                            fontWeight: '600',
                            letterSpacing: '0.03em',
                            boxShadow: '0 2px 8px rgba(0,0,0,0.2)'
                        }}
                    >
                        GRATIS
                    </div>
                </div>

                {/* Card Body */}
                <div className="card-body p-3 p-lg-4">
                    {/* Course Access / Target Audience Info */}
                    <div className="p-3 rounded-3 bg-light border mb-3">
                        <div className="d-flex align-items-center justify-content-between mb-2 pb-2 border-bottom border-light-subtle">
                            {course?.target_audience === 'asn' ? (
                                <span className="badge bg-success-subtle text-success border border-success-subtle rounded-pill px-2 py-1 fw-semibold" style={{ fontSize: '0.74rem' }}>
                                    <i className="fas fa-building-columns me-1"></i>Khusus ASN
                                </span>
                            ) : course?.target_audience === 'umum' ? (
                                <span className="badge bg-primary-subtle text-primary border border-primary-subtle rounded-pill px-2 py-1 fw-semibold" style={{ fontSize: '0.74rem' }}>
                                    <i className="fas fa-globe me-1"></i>Akses Terbuka
                                </span>
                            ) : (
                                <span className="badge bg-teal-subtle text-teal border border-teal-subtle rounded-pill px-2 py-1 fw-semibold" style={{ fontSize: '0.74rem' }}>
                                    <i className="fas fa-shield-halved me-1"></i>Internal DPD RI
                                </span>
                            )}
                            <span className="badge bg-emerald-subtle text-success border border-success-subtle px-2 py-1 rounded-pill fw-semibold" style={{ fontSize: '0.72rem' }}>
                                <i className="fas fa-check-circle me-1"></i>100% Gratis
                            </span>
                        </div>

                        <div className="d-flex align-items-center gap-2 pt-1">
                            <div
                                className="rounded-3 d-flex align-items-center justify-content-center flex-shrink-0"
                                style={{
                                    width: '40px',
                                    height: '40px',
                                    background: course?.target_audience === 'asn'
                                        ? 'rgba(5, 150, 105, 0.12)'
                                        : course?.target_audience === 'umum'
                                        ? 'rgba(59, 130, 246, 0.12)'
                                        : 'rgba(13, 148, 136, 0.12)',
                                    color: course?.target_audience === 'asn'
                                        ? '#059669'
                                        : course?.target_audience === 'umum'
                                        ? '#2563eb'
                                        : '#0d9488'
                                }}
                            >
                                <i className={
                                    course?.target_audience === 'asn'
                                        ? "fas fa-building-columns"
                                        : course?.target_audience === 'umum'
                                        ? "fas fa-users"
                                        : "fas fa-id-card-clip"
                                } style={{ fontSize: '1.05rem' }}></i>
                            </div>
                            <div className="min-w-0 ps-1">
                                <div className="fw-bold text-dark" style={{ fontSize: '0.88rem', lineHeight: 1.35 }}>
                                    {course?.target_audience === 'asn'
                                        ? 'Khusus ASN (Internal & Instansi Lain)'
                                        : course?.target_audience === 'umum'
                                        ? 'Terbuka untuk Umum'
                                        : 'Khusus Internal Pegawai Setjen DPD RI'}
                                </div>
                                <div className="text-muted" style={{ fontSize: '0.74rem' }}>
                                    {course?.target_audience === 'asn'
                                        ? 'Dapat diikuti seluruh ASN ber-NIP aktif'
                                        : course?.target_audience === 'umum'
                                        ? 'Dapat diikuti oleh seluruh kalangan pengguna'
                                        : 'Hanya bagi pegawai Setjen DPD RI'}
                                </div>
                            </div>
                        </div>

                        {/* Ineligibility Warning if not allowed */}
                        {isAccessRestricted && (
                            <div className="alert alert-warning py-2 px-2 rounded-2 mt-2 mb-0 d-flex align-items-start gap-2" style={{ fontSize: '0.75rem', lineHeight: 1.35 }}>
                                <i className="fas fa-lock text-warning mt-1"></i>
                                <div>
                                    <strong>Akses Terbatas:</strong> {accessInfo.message || 'Kategori akun Anda tidak sesuai dengan target peserta kursus ini.'}
                                </div>
                            </div>
                        )}
                    </div>

                    {/* Primary Action Button */}
                    <div className="mb-3">
                        {isAdmin ? (
                            <button
                                onClick={() => navigate(
                                    isPendingReview
                                        ? `/admin/review-course/${course.course_id}/`
                                        : `/admin/courses/${course.course_id}/edit/`
                                )}
                                className="btn w-100 text-white fw-bold py-2 rounded-3 d-flex align-items-center justify-content-center shadow-sm"
                                style={{
                                    background: 'linear-gradient(135deg, #4f46e5 0%, #3730a3 100%)',
                                    border: 'none',
                                    fontSize: '0.92rem'
                                }}
                            >
                                <i className={`fas ${isPendingReview ? 'fa-clipboard-check' : 'fa-sliders'} me-2`}></i>
                                {isPendingReview ? 'Review Kursus (Admin)' : 'Kelola Kursus (Admin)'}
                            </button>
                        ) : showManageInstructor ? (
                            <button
                                onClick={() => navigate(`/instructor/edit-course/${course.course_id}/`)}
                                className="btn w-100 text-white fw-bold py-2 rounded-3 d-flex align-items-center justify-content-center shadow-sm"
                                style={{
                                    background: 'linear-gradient(135deg, #f59e0b 0%, #d97706 100%)',
                                    border: 'none',
                                    fontSize: '0.92rem'
                                }}
                            >
                                <i className="fas fa-edit me-2"></i>
                                Edit Kursus Ini
                            </button>
                        ) : isEnrolled ? (
                            <button
                                onClick={() => navigate(enrollmentId ? `/student/courses/${enrollmentId}/` : '/student/courses/')}
                                className="btn w-100 text-white fw-bold py-2 rounded-3 d-flex align-items-center justify-content-center shadow-sm"
                                style={{
                                    background: 'linear-gradient(135deg, #10b981 0%, #059669 100%)',
                                    border: 'none',
                                    fontSize: '0.92rem'
                                }}
                            >
                                <i className="fas fa-play-circle me-2"></i>
                                Lanjutkan Belajar
                            </button>
                        ) : isAccessRestricted ? (
                            <button
                                type="button"
                                disabled
                                className="btn w-100 text-white fw-bold py-2 rounded-3 d-flex align-items-center justify-content-center shadow-sm"
                                style={{
                                    background: '#94a3b8',
                                    border: 'none',
                                    fontSize: '0.92rem',
                                    cursor: 'not-allowed'
                                }}
                                title={accessInfo.message || 'Kategori akun Anda tidak sesuai dengan target peserta kursus ini.'}
                            >
                                <i className="fas fa-lock me-2"></i>
                                Akses Terbatas
                            </button>
                        ) : (
                            <button
                                onClick={handleEnrollment}
                                disabled={loading}
                                className="btn w-100 text-white fw-bold py-2 rounded-3 d-flex align-items-center justify-content-center shadow-sm"
                                style={{
                                    background: loading ? '#94a3b8' : 'linear-gradient(135deg, #0d9488 0%, #0f766e 100%)',
                                    border: 'none',
                                    fontSize: '0.92rem',
                                    cursor: loading ? 'not-allowed' : 'pointer'
                                }}
                            >
                                {loading ? (
                                    <>
                                        <i className="fas fa-spinner fa-spin me-2"></i>
                                        Memproses...
                                    </>
                                ) : !userData?.user_id ? (
                                    <>
                                        <i className="fas fa-sign-in-alt me-2"></i>
                                        Login untuk Mendaftar
                                    </>
                                ) : (
                                    <>
                                        <i className="fas fa-user-plus me-2"></i>
                                        Daftar & Mulai Belajar
                                    </>
                                )}
                            </button>
                        )}
                    </div>

                    {/* Secondary Action Buttons (Side by Side to save vertical space) */}
                    <div className="row g-2 mb-2 mt-2 pb-1">
                        {isAdmin && (
                            <div className="col-6">
                                <button
                                    onClick={() => navigate(`/admin/courses/${course.course_id}/evaluation/`)}
                                    className="btn btn-sm btn-outline-primary w-100 py-2 rounded-3 fw-medium d-flex align-items-center justify-content-center gap-2"
                                    style={{ fontSize: '0.82rem' }}
                                    title="Lihat Evaluasi & Progres Peserta Kursus"
                                >
                                    <i className="fas fa-chart-line"></i>
                                    <span className="text-truncate">Evaluasi</span>
                                </button>
                            </div>
                        )}

                        {!isAdmin && !showManageInstructor && (
                            <div className="col-6">
                                <button
                                    onClick={handleWishlist}
                                    disabled={isLoadingWishlist}
                                    className={`btn btn-sm w-100 py-2 rounded-3 fw-medium d-flex align-items-center justify-content-center gap-2 ${isInWishlist
                                        ? 'btn-primary text-white'
                                        : 'btn-outline-primary'
                                        }`}
                                    style={{ fontSize: '0.82rem' }}
                                    title={isInWishlist ? 'Hapus dari kursus yang ingin dipelajari' : 'Simpan ke kursus yang ingin dipelajari'}
                                >
                                    {isLoadingWishlist ? (
                                        <i className="fas fa-spinner fa-spin"></i>
                                    ) : (
                                        <>
                                            <i className={`${isInWishlist ? 'fas' : 'far'} fa-bookmark ${isInWishlist ? 'text-white' : 'text-primary'}`}></i>
                                            <span className="text-truncate">{isInWishlist ? 'Tersimpan' : 'Ingin Dipelajari'}</span>
                                        </>
                                    )}
                                </button>
                            </div>
                        )}

                        <div className={!showManageInstructor ? "col-6" : "col-12"}>
                            <button
                                className="btn btn-sm btn-outline-secondary w-100 py-2 rounded-3 fw-medium d-flex align-items-center justify-content-center gap-2"
                                style={{ fontSize: '0.82rem' }}
                                onClick={() => {
                                    if (navigator.share) {
                                        navigator.share({
                                            title: course?.title,
                                            text: course?.description,
                                            url: window.location.href
                                        });
                                    } else {
                                        navigator.clipboard.writeText(window.location.href);
                                        Swal.fire({
                                            icon: 'success',
                                            title: 'Tautan Disalin!',
                                            text: 'Tautan kursus berhasil disalin ke clipboard',
                                            timer: 1500,
                                            showConfirmButton: false
                                        });
                                    }
                                }}
                                title="Bagikan Kursus Ini"
                            >
                                <i className="fas fa-share-nodes text-primary"></i>
                                <span>Bagikan</span>
                            </button>
                        </div>
                    </div>

                    {/* Course Features / Highlights */}
                    <div className="pt-3 border-top">
                        <h6 className="fw-bold text-dark mb-3 small d-flex align-items-center gap-1">
                            <i className="fas fa-shield-halved text-teal" style={{ color: '#0d9488', fontSize: '0.95rem' }}></i>
                            <span>Fasilitas & Fitur Kursus:</span>
                        </h6>

                        <div className="d-flex flex-column gap-2">
                            {smartFeatures.map((item, index) => {
                                const iconDisplay = getFeatureIconDisplay(item.icon);
                                return (
                                    <div
                                        key={item.id || index}
                                        className="d-flex align-items-center gap-1"
                                        style={{ fontSize: '0.85rem' }}
                                    >
                                        <div
                                            className="rounded-circle d-flex align-items-center justify-content-center flex-shrink-0"
                                            style={{
                                                width: '28px',
                                                height: '28px',
                                                background: item.highlight ? 'rgba(13, 148, 136, 0.12)' : '#f1f5f9',
                                                fontSize: iconDisplay ? '1rem' : '0.75rem',
                                                lineHeight: 1
                                            }}
                                        >
                                            {iconDisplay ? (
                                                <span>{iconDisplay}</span>
                                            ) : (
                                                <i
                                                    className={item.icon === 'fas fa-document' ? 'fas fa-file-alt' : (item.icon || 'fas fa-check')}
                                                    style={{
                                                        fontSize: '0.75rem',
                                                        color: item.highlight ? '#0d9488' : '#64748b'
                                                    }}
                                                ></i>
                                            )}
                                        </div>
                                        <span className={`ps-1 ${item.highlight ? 'fw-semibold text-dark' : 'text-secondary'}`}>
                                            {item.text}
                                        </span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>

            {/* 1. Instruktur Card */}
            {course?.teacher && (
                <div className="card border-0 shadow-sm rounded-4 overflow-hidden bg-white mb-3">
                    <div className="card-body p-3 p-md-4">
                        <div className="d-flex align-items-center justify-content-between mb-3 pb-2 border-bottom">
                            <div className="d-flex align-items-center gap-2">
                                <div
                                    className="rounded-2 d-flex align-items-center justify-content-center text-white flex-shrink-0"
                                    style={{ width: "28px", height: "28px", background: "linear-gradient(135deg, #f59e0b 0%, #d97706 100%)" }}
                                >
                                    <i className="fas fa-chalkboard-user" style={{ fontSize: "0.8rem" }}></i>
                                </div>
                                <h5 className="mb-0 fw-bold text-dark" style={{ fontSize: "0.98rem" }}>
                                    Instruktur
                                </h5>
                            </div>
                            {setActiveTab && (
                                <button
                                    onClick={() => setActiveTab("instructor")}
                                    className="btn btn-sm btn-link text-teal text-decoration-none fw-semibold p-0 d-flex align-items-center gap-1"
                                    style={{ color: "#0d9488", fontSize: "0.82rem" }}
                                >
                                    Profil Lengkap <i className="fas fa-arrow-right" style={{ fontSize: "0.72rem" }}></i>
                                </button>
                            )}
                        </div>

                        <div className="d-flex align-items-center gap-2">
                            <img
                                src={getImageUrl(course.teacher?.image) || '/images/placeholders/default-instructor.svg'}
                                alt={course.teacher?.full_name}
                                className="rounded-circle border shadow-xs flex-shrink-0"
                                style={{ width: "52px", height: "52px", objectFit: "cover" }}
                                onError={(e) => { e.target.src = '/images/placeholders/default-instructor.svg'; }}
                            />
                            <div className="flex-grow-1" style={{ minWidth: 0 }}>
                                <div className="d-flex align-items-center gap-2 flex-wrap mb-1" style={{ minWidth: 0 }}>
                                    <h6 className="mb-0 fw-bold text-dark text-truncate mw-100" style={{ fontSize: "0.94rem", minWidth: 0 }}>{course.teacher?.full_name}</h6>
                                    <span className="badge bg-teal-subtle text-teal border border-teal-subtle py-0 px-2 rounded-pill mw-100 text-truncate" style={{ fontSize: "0.7rem" }}>
                                        <i className="fas fa-check-circle me-1"></i>Instruktur Resmi
                                    </span>
                                </div>
                                <p className="text-muted small mb-2 text-truncate" style={{ fontSize: "0.8rem" }}>
                                    {course.teacher?.about || course.teacher?.bio || "Instruktur Profesional di Lingkungan Setjen DPD RI"}
                                </p>
                                <div className="d-flex align-items-center gap-2 small text-secondary flex-wrap" style={{ fontSize: "0.78rem" }}>
                                    <span><i className="fas fa-star text-warning me-1"></i>{(course.teacher?.average_rating || 5.0).toFixed(1)} Rating</span>
                                    <span><i className="fas fa-users text-teal me-1" style={{ color: "#0d9488" }}></i>{course.teacher?.total_students || 0} Peserta</span>
                                    <span><i className="fas fa-book text-muted me-1"></i>{course.teacher?.total_courses || 1} Kursus</span>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default CourseSidebar;