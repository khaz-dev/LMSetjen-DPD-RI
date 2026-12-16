import React, { useState, useEffect, useRef } from 'react';
import dayjs, { moment } from '../../utils/dayjs';
import apiInstance from '../../utils/axios';
import UserData from '../../views/plugin/UserData';
import Toast from '../../views/plugin/Toast';
import QRCode from 'qrcode.react';
import certificateBackgroundWebP from '../../assets/certificate-bg.webp';
import certificateBackgroundPNG from '../../assets/certificate-bg.png';
import html2canvas from 'html2canvas';
import jsPDF from 'jspdf';
import ModernCertificateDocument from './ModernCertificateDocument';
import KirkpatrickEvaluationModal from './KirkpatrickEvaluationModal';
import StudentLearningReportModal from './StudentLearningReportModal';
import { promptCertificateDownload, captureCertificatePages } from '../../utils/certificateDownloadHelper';
import './CertificateTab.css';

function CertificateTab({
    course,
    enrollmentId,
    completionPercentage,
    onCertificateGenerated,
    isInline = false,
    onStartPosttest = null,
    canTakePostTest = false,
    postTestLockReason = null,
    allGamesCompleted = true,
    hasGames = false,
    regenerateTrigger = 0,
    onTemplateConfigLoaded = null,
    autoOpenEvaluation = false,
    onEvaluationModalOpened = null,
    onEvaluationSubmitted = null
}) {
    const [certificate, setCertificate] = useState(null);
    const [isEligible, setIsEligible] = useState(false);
    const [loading, setLoading] = useState(false);
    const [generating, setGenerating] = useState(false);
    const [quizResults, setQuizResults] = useState([]);
    const [eligibilityData, setEligibilityData] = useState(null);
    const [templateConfig, setTemplateConfig] = useState(null);
    const [showEvaluationModal, setShowEvaluationModal] = useState(false);
    const [showLearningReportModal, setShowLearningReportModal] = useState(false);
    const certificateRef = useRef();
    const certificatePage2Ref = useRef();

    const targetCourseId = course?.course?.course_id || course?.course_id;
    const onTemplateConfigLoadedRef = useRef(onTemplateConfigLoaded);
    useEffect(() => {
        onTemplateConfigLoadedRef.current = onTemplateConfigLoaded;
    }, [onTemplateConfigLoaded]);

    // Fetch active certificate template config (cascading course vs system default)
    const fetchTemplateConfig = async () => {
        try {
            const cacheBuster = `_t=${Date.now()}`;
            const endpoint = targetCourseId
                ? `/certificate/template-config/?course_id=${targetCourseId}&${cacheBuster}`
                : `/certificate/template-config/?${cacheBuster}`;
            const res = await apiInstance.get(endpoint);
            if (res.data) {
                setTemplateConfig(res.data);
                if (onTemplateConfigLoadedRef.current) {
                    onTemplateConfigLoadedRef.current(res.data);
                }
                return res.data;
            }
        } catch (e) {
            console.error('Failed to load certificate template config:', e);
        }
        return null;
    };

    useEffect(() => {
        if (targetCourseId) {
            fetchTemplateConfig();
        }
    }, [targetCourseId]);

    // Use WebP with PNG fallback for better performance
    const certificateBackground = certificateBackgroundWebP || certificateBackgroundPNG;

    // Check eligibility for certificate
    const checkEligibility = async () => {
        try {
            const response = await apiInstance.get(`student/certificate-eligibility/${UserData()?.user_id}/${course?.course?.course_id}/`);
            setIsEligible(response.data.is_eligible);
            setQuizResults(response.data.quiz_results || []);
            setEligibilityData(response.data);

            if (response.data.certificate) {
                setCertificate(response.data.certificate);
                // ✨ PHASE 4.146: Notify parent that existing certificate was found
                if (onCertificateGenerated) {
                    onCertificateGenerated(response.data.certificate);
                }
            }
        } catch (error) {
        }
    };

    // ✨ PHASE 4.146: Generate certificate (PDF auto-generated on backend, but frontend uploads it)
    const generateCertificate = async () => {
        setGenerating(true);
        try {
            const response = await apiInstance.post('student/certificate-generate/', {
                user_id: UserData()?.user_id,
                course_id: course?.course?.course_id,
                enrollment_id: enrollmentId
            });

            if (response.data.certificate) {
                setCertificate(response.data.certificate);

                // ✨ Trigger perayaan Manta AI (SiManta Floating) HANYA di saat pertama kali Sertifikat di-Generate
                const certId = response.data.certificate?.certificate_id || enrollmentId;
                const celebratedKey = `manta_cert_celebrated_${certId}`;
                if (!sessionStorage.getItem(celebratedKey)) {
                    sessionStorage.setItem(celebratedKey, 'true');
                    const courseTitle = course?.course?.title || course?.title || 'Pelatihan';
                    const userName = UserData()?.full_name || UserData()?.username || 'Rekan Pembelajar';

                    window.dispatchEvent(new CustomEvent('manta-certificate-generated', {
                        detail: {
                            courseTitle,
                            certificate: response.data.certificate,
                            userName
                        }
                    }));
                }

                // ✨ PHASE 4.225: Generate and upload image (PNG) to server, then notify parent with complete data
                setTimeout(() => {
                    if (certificateRef.current) {
                        generateAndSaveImage(response.data.certificate, onCertificateGenerated);
                    }
                }, 500);

                Toast().fire({
                    icon: 'success',
                    title: 'Sertifikat Berhasil Dibuat!',
                    text: 'Sertifikat Anda telah berhasil dibuat dan disimpan.'
                });

                // ✨ PHASE 50: Scroll to course progress card after successful creation
                setTimeout(() => {
                    const progressCard = document.querySelector('.course-progress-card-loaded');
                    if (progressCard) {
                        progressCard.scrollIntoView({
                            behavior: 'smooth',
                            block: 'start'
                        });
                    }
                }, 1000);  // Wait for image generation to complete before scrolling
            }
        } catch (error) {
            Toast().fire({
                icon: 'error',
                title: 'Gagal Membuat Sertifikat',
                text: error.response?.data?.detail || 'Gagal membuat sertifikat.'
            });
        } finally {
            setGenerating(false);
        }
    };

    // ✨ PHASE 4.222: Generate Ultra-HD certificate image (PNG) via offscreen staging
    // ✨ PHASE 4.225: Updated to notify parent component with complete certificate data after image is saved
    const generateAndSaveImage = async (certificateData, onCertificateGenerated) => {
        try {
            if (!certificateRef.current) return;
            setGenerating(true);

            // Always fetch the latest template config before rendering so instructor updates (Page 1 & Page 2) take effect immediately
            await fetchTemplateConfig();

            // Wait for React state flush and fonts/logos to fully render in staging container
            await new Promise(resolve => setTimeout(resolve, 400));

            const certificateElement = certificateRef.current;
            const userId = UserData()?.user_id;
            const courseId = course?.course?.course_id;

            // Render at 1x of 1414x1000 = 2121 x 1500 px Ultra-HD razor sharp output
            const canvas = await html2canvas(certificateElement, {
                scale: 1,
                useCORS: true,
                logging: false,
                backgroundColor: '#ffffff'
            });

            // Convert canvas to PNG image blob
            canvas.toBlob(async (blob) => {
                try {
                    // Send PNG image to server for storage with filename: course_id_user_id.png
                    const formData = new FormData();
                    formData.append('file', blob, `${courseId}_${userId}.png`);
                    formData.append('user_id', userId);
                    formData.append('course_id', courseId);

                    await apiInstance.post('student/certificate-save-image/', formData, {
                        headers: {
                            'Content-Type': 'multipart/form-data'
                        }
                    });

                    // Refresh certificate data to show the image
                    const certResponse = await apiInstance.get(
                        `student/certificate-eligibility/${userId}/${courseId}/`
                    );
                    if (certResponse.data.certificate) {
                        const updatedCertificate = certResponse.data.certificate;
                        setCertificate(updatedCertificate);

                        // Notify parent component with COMPLETE certificate data (includes image_file_url)
                        if (onCertificateGenerated) {
                            onCertificateGenerated(updatedCertificate);
                        }
                    }

                    Toast().fire({
                        icon: 'success',
                        title: 'Sertifikat HD Berhasil Diperbarui!',
                        text: 'Tampilan sertifikat Anda kini telah diperbarui ke resolusi tinggi.'
                    });

                } catch (error) {
                    console.error('Error saving certificate image:', error);
                    Toast().fire({
                        icon: 'error',
                        title: 'Gagal Menyimpan Gambar',
                        text: 'Gagal memperbarui file sertifikat pada server.'
                    });
                } finally {
                    setGenerating(false);
                }
            }, 'image/png');

        } catch (error) {
            console.error('Error generating certificate image:', error);
            setGenerating(false);
        }
    };

    // Auto-listen to parent regeneration trigger
    useEffect(() => {
        if (regenerateTrigger > 0 && certificate) {
            generateAndSaveImage(certificate, onCertificateGenerated);
        }
    }, [regenerateTrigger]);

    // ✨ Download certificate (PDF A4 Landscape or PNG Ultra-HD)
    const downloadCertificateFromServer = async () => {
        if (!certificate || !course?.course?.course_id) {
            Toast().fire({
                icon: 'warning',
                title: 'Tidak ada sertifikat',
                text: 'Tidak ada sertifikat untuk diunduh.'
            });
            return;
        }

        const courseId = course?.course?.course_id;
        const userId = UserData()?.user_id;
        const pageCount = templateConfig?.page_count || 1;
        const isMultiPage = pageCount === 2;

        let page1Url = certificate.image_file_url;
        let imageUrls = page1Url ? [page1Url] : null;

        if (isMultiPage && certificateRef.current && certificatePage2Ref.current) {
            try {
                const latestCfg = await fetchTemplateConfig();
                await new Promise(resolve => setTimeout(resolve, 300));
                const captured = await captureCertificatePages(
                    certificateRef.current,
                    certificatePage2Ref.current,
                    (latestCfg?.page_count || pageCount) === 2
                );
                if (captured.length > 0) {
                    page1Url = captured[0];
                    imageUrls = captured;
                }
            } catch (err) {
                console.error('Error capturing multi-page certificate:', err);
            }
        }

        await promptCertificateDownload({
            imageUrl: page1Url,
            imageUrls,
            pageCount,
            courseId,
            userId,
            certificateId: certificate.formatted_certificate_id || certificate.certificate_id,
            courseTitle: course?.course?.title || "Kursus",
            targetElement: document.body
        });
    };

    useEffect(() => {
        if (course?.course?.course_id) {
            checkEligibility();
        }
    }, [course]);

    const formatDate = (date) => {
        // ✨ PHASE 51: Indonesian locale is now set globally in dayjs.js, no need to set again
        return moment(date).format('DD MMMM YYYY');
    };

    const getCompletionStatus = () => {
        const allLessonsCompleted = completionPercentage === 100;
        // Filter regular quizzes from quizResults
        const regularQuizzes = quizResults.filter(q => q.quiz_type !== 'pre_post_test');
        const allQuizzesPassed = regularQuizzes.length === 0 || regularQuizzes.every(quiz => quiz.passed);

        const hasPrePostTest = Boolean(eligibilityData?.has_pre_post_test);
        const postTestCompleted = Boolean(eligibilityData?.post_test_completed);
        const hasEvaluationCompleted = Boolean(eligibilityData?.has_evaluation_completed);
        const canFillEvaluation = allLessonsCompleted && allQuizzesPassed && (!hasPrePostTest || postTestCompleted);

        const isFullyComplete = isEligible || (allLessonsCompleted && allQuizzesPassed && (!hasPrePostTest || postTestCompleted) && hasEvaluationCompleted);

        return {
            allLessonsCompleted,
            allQuizzesPassed,
            hasPrePostTest,
            postTestCompleted,
            hasEvaluationCompleted,
            canFillEvaluation,
            isFullyComplete
        };
    };

    const { allLessonsCompleted, allQuizzesPassed, hasPrePostTest, postTestCompleted, hasEvaluationCompleted, canFillEvaluation, isFullyComplete } = getCompletionStatus();

    useEffect(() => {
        if (autoOpenEvaluation && !loading && eligibilityData) {
            if (!hasEvaluationCompleted && canFillEvaluation) {
                setShowEvaluationModal(true);
            }
            if (onEvaluationModalOpened) {
                onEvaluationModalOpened();
            }
        }
    }, [autoOpenEvaluation, loading, eligibilityData, hasEvaluationCompleted, canFillEvaluation, onEvaluationModalOpened]);

    return (
        <div className={isInline ? "certificate-inline-wrapper" : "tab-pane fade"} id={isInline ? undefined : "certificate"} role={isInline ? undefined : "tabpanel"}>
            <div className="certificate-container">
                {!isInline && (
                    <div className="certificate-header d-flex justify-content-between align-items-center mb-2">
                        <h4 className="mb-0">
                            <i className="fas fa-certificate me-2 text-amber"></i>
                            Sertifikat Kursus
                        </h4>
                        {certificate && certificate.image_file_url && (
                            <button
                                className="btn btn-sm btn-teal"
                                onClick={downloadCertificateFromServer}
                            >
                                <i className="fas fa-download me-1"></i>
                                Unduh Sertifikat
                            </button>
                        )}
                    </div>
                )}

                {/* ✨ Ultra-HD Certificate Staging Container (Always in DOM for html2canvas) */}
                {certificate && (
                    <div
                        className="cert-render-staging-box"
                        style={{
                            position: 'fixed',
                            left: '-9999px',
                            top: 0,
                            width: '1414px',
                            minHeight: '1000px',
                            zIndex: -9999,
                            pointerEvents: 'none',
                            background: '#ffffff'
                        }}
                        aria-hidden="true"
                    >
                        <ModernCertificateDocument
                            ref={certificateRef}
                            certificate={certificate}
                            course={course}
                            userData={UserData()}
                            templateConfig={templateConfig}
                            activePage={1}
                        />
                        {templateConfig?.page_count === 2 && (
                            <ModernCertificateDocument
                                ref={certificatePage2Ref}
                                certificate={certificate}
                                course={course}
                                userData={UserData()}
                                templateConfig={templateConfig}
                                activePage={2}
                            />
                        )}
                    </div>
                )}

                {/* Notice if certificate image is being generated */}
                {certificate && !certificate.image_file_url && (
                    <div className="card border-teal-subtle bg-teal-subtle p-3 rounded-3 text-center mb-3">
                        <div className="spinner-border spinner-border-sm text-teal mb-2" role="status"></div>
                        <h6 className="fw-bold mb-1 text-teal">Menyiapkan Berkas Sertifikat Digital...</h6>
                        <p className="small text-muted mb-0">Sertifikat Anda sedang diproses dalam resolusi Ultra-HD. Silakan tunggu beberapa saat.</p>
                    </div>
                )}

                {/* Eligibility Status - Dynamic 2 or 3 Column Grid */}
                <div className="eligibility-section mb-2">
                    <div className="row g-2">
                        <div className={isInline ? "col-12" : (hasPrePostTest ? "col-12 col-md-4" : "col-12 col-md-6")}>
                            <div className={`status-card ${allLessonsCompleted ? 'completed' : 'incomplete'}`}>
                                <div className="status-icon">
                                    <i className={`fas ${allLessonsCompleted ? 'fa-check-circle' : 'fa-clock'}`}></i>
                                </div>
                                <div className="status-content">
                                    <h6>Penyelesaian Materi</h6>
                                    <p>{completionPercentage}% Selesai</p>
                                    <small>
                                        {allLessonsCompleted ? 'Materi tuntas 100%' : `${100 - completionPercentage}% tersisa`}
                                    </small>
                                </div>
                            </div>
                        </div>
                        <div className={isInline ? "col-12" : (hasPrePostTest ? "col-12 col-md-4" : "col-12 col-md-6")}>
                            <div className={`status-card ${allQuizzesPassed ? 'completed' : 'incomplete'}`}>
                                <div className="status-icon">
                                    <i className={`fas ${allQuizzesPassed ? 'fa-check-circle' : 'fa-hourglass-half'}`}></i>
                                </div>
                                <div className="status-content">
                                    <h6>Kelulusan Kuis</h6>
                                    <p>
                                        {quizResults.filter(q => q.quiz_type !== 'pre_post_test' && q.passed).length}/{Math.max(1, quizResults.filter(q => q.quiz_type !== 'pre_post_test').length)} Lulus
                                    </p>
                                    <small>
                                        {allQuizzesPassed ? 'Semua kuis lulus' : 'Nilai min. 70%'}
                                    </small>
                                </div>
                            </div>
                        </div>
                        {hasPrePostTest && (
                            <div className={isInline ? "col-12" : "col-12 col-md-4"}>
                                <div className={`status-card ${postTestCompleted ? 'completed' : 'incomplete'}`}>
                                    <div className="status-icon">
                                        <i className={`fas ${postTestCompleted ? 'fa-check-circle' : 'fa-clipboard-check'}`}></i>
                                    </div>
                                    <div className="status-content">
                                        <h6>Post-test Akhir</h6>
                                        <p>{postTestCompleted ? `Selesai (Nilai: ${Math.round(eligibilityData?.post_test_score || 0)})` : 'Wajib Dikerjakan'}</p>
                                        <small>
                                            {postTestCompleted
                                                ? `Gain: ${eligibilityData?.learning_gain >= 0 ? '+' : ''}${eligibilityData?.learning_gain || 0}%`
                                                : canTakePostTest
                                                    ? 'Siap dikerjakan'
                                                    : 'Terkunci'}
                                        </small>
                                        {!postTestCompleted && onStartPosttest && (
                                            <button
                                                type="button"
                                                className={`btn btn-xs ${canTakePostTest ? 'btn-amber' : 'btn-secondary'} mt-1 py-0 px-2 fw-bold w-100`}
                                                onClick={onStartPosttest}
                                                title={!canTakePostTest ? (postTestLockReason || 'Terkunci') : 'Mulai Post-test'}
                                            >
                                                <i className={`fas ${canTakePostTest ? 'fa-play' : 'fa-lock'} me-1`}></i>
                                                {canTakePostTest ? 'Kerjakan' : 'Terkunci'}
                                            </button>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Certificate Actions / Status */}
                {isFullyComplete ? (
                    <div className="certificate-actions mb-2">
                        {!certificate ? (
                            eligibilityData?.integrity && !eligibilityData.integrity.is_valid ? (
                                <div className="generate-section">
                                    <div className="card border-warning-subtle bg-warning-subtle text-dark p-3 rounded-3 shadow-xs">
                                        <div className="d-flex align-items-start gap-3">
                                            <div className="p-2 rounded-circle bg-warning text-dark flex-shrink-0 d-flex align-items-center justify-content-center" style={{ width: '44px', height: '44px', fontSize: '1.25rem' }}>
                                                <i className="fas fa-shield-halved"></i>
                                            </div>
                                            <div className="flex-grow-1">
                                                <div className="d-flex justify-content-between align-items-center flex-wrap gap-2 mb-1">
                                                    <h6 className="fw-bold mb-0 text-warning-emphasis">
                                                        <i className="fas fa-clock-rotate-left me-1"></i> Peninjauan Integritas Ujian Sedang Berlangsung
                                                    </h6>
                                                    <span className="badge bg-warning text-dark border border-warning px-2 py-1">
                                                        <i className="fas fa-hourglass-half me-1"></i> Menunggu Verifikasi Instruktur
                                                    </span>
                                                </div>
                                                <p className="small mb-2 text-secondary" style={{ lineHeight: '1' }}>
                                                    Hasil kuis dan modul Anda telah tuntas, namun sistem anti-cheat mencatat anomali pada durasi pengerjaan. Demi menjaga standar kompetensi dan keabsahan sertifikat ASN Setjen DPD RI, penerbitan sertifikat digital memerlukan pengesahan manual oleh Instruktur kursus.
                                                </p>
                                                {eligibilityData.integrity.reasons && eligibilityData.integrity.reasons.length > 0 && (
                                                    <div className="p-2 rounded bg-white border border-warning-subtle small font-monospace text-muted mb-2">
                                                        <i className="fas fa-circle-info text-warning me-1"></i>
                                                        {eligibilityData.integrity.reasons.join(", ")}
                                                    </div>
                                                )}
                                                <div className="d-flex align-items-center gap-2">
                                                    <button
                                                        type="button"
                                                        className="btn btn-sm btn-outline-dark fw-semibold"
                                                        onClick={checkEligibility}
                                                        title="Periksa kembali status verifikasi"
                                                    >
                                                        <i className="fas fa-sync-alt me-1"></i> Periksa Ulang Status
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            ) : (
                                <div className="generate-section">
                                    <div className="congratulations-card">
                                        <div className="congratulations-content">
                                            <div className="d-flex align-items-center justify-content-center gap-2 mb-1">
                                                <i className="fas fa-award congratulations-icon"></i>
                                                <h6 className="mb-0 fw-bold">Selamat! Kursus Telah Tuntas 🎉</h6>
                                            </div>
                                            <p className="congratulations-desc mb-2">
                                                Seluruh materi pelajaran, kuis, dan Evaluasi Pelatihan (Kirkpatrick Level 1) telah berhasil diselesaikan secara berintegritas. Silakan terbitkan sertifikat resmi Anda sekarang.
                                            </p>
                                            <button
                                                className="btn btn-sm generate-btn"
                                                onClick={generateCertificate}
                                                disabled={generating}
                                            >
                                                {generating ? (
                                                    <>
                                                        <div className="spinner-border spinner-border-sm me-2"></div>
                                                        Memproses Sertifikat...
                                                    </>
                                                ) : (
                                                    <>
                                                        <i className="fas fa-award me-1"></i>
                                                        Terbitkan Sertifikat Resmi
                                                    </>
                                                )}
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            )
                        ) : (!certificate.is_valid || certificate.integrity_status === 'rejected') ? (
                            <div className="alert alert-danger border-danger-subtle d-flex align-items-center gap-3 p-3 rounded-3">
                                <i className="fas fa-ban fa-2x text-danger flex-shrink-0"></i>
                                <div>
                                    <h6 className="fw-bold mb-1">Sertifikat Ditangguhkan / Dibatalkan</h6>
                                    <p className="small mb-0">Sertifikat digital untuk kursus ini telah dibatalkan atau ditangguhkan oleh instruktur kursus karena pelanggaran integritas ujian. Silakan hubungi instruktur Anda.</p>
                                </div>
                            </div>
                        ) : (
                            <div className="certificate-issued-card">
                                <div className="cert-issued-header d-flex justify-content-between align-items-center">
                                    <div className="d-flex align-items-center gap-2">
                                        <div className="cert-issued-icon">
                                            <i className="fas fa-shield-alt"></i>
                                        </div>
                                        <div>
                                            <h6 className="cert-issued-title mb-0">Sertifikat Resmi Diterbitkan</h6>
                                            <small className="cert-issued-date text-muted">
                                                Tanggal Terbit: {formatDate(certificate.date)}
                                            </small>
                                        </div>
                                    </div>
                                    <span className="badge-cert-status">
                                        <i className="fas fa-check-circle me-1"></i>Terverifikasi Sah
                                    </span>
                                </div>
                                <div className="cert-issued-body mt-2 pt-2 border-top">
                                    <div className="d-flex justify-content-between align-items-center mb-2">
                                        <span className="cert-number-label">Nomor Sertifikat:</span>
                                        <span className="cert-number-val font-monospace">{certificate.formatted_certificate_id || certificate.certificate_id}</span>
                                    </div>
                                    <div className="d-flex gap-2 justify-content-end align-items-center flex-wrap">
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-outline-info cert-action-btn d-inline-flex align-items-center justify-content-center"
                                            onClick={() => setShowEvaluationModal(true)}
                                            title="Lihat Evaluasi Pelatihan (Kirkpatrick Level 1)"
                                        >
                                            <i className="fas fa-clipboard-check me-1"></i>
                                            <span>Evaluasi L1</span>
                                        </button>
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-outline-success cert-action-btn d-inline-flex align-items-center justify-content-center"
                                            onClick={() => setShowLearningReportModal(true)}
                                            title="Lihat Rapor Capaian Pembelajaran & N-Gain (Kirkpatrick Level 2)"
                                        >
                                            <i className="fas fa-brain me-1"></i>
                                            <span>Rapor L2</span>
                                        </button>
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-outline-secondary cert-action-btn d-inline-flex align-items-center justify-content-center"
                                            onClick={() => generateAndSaveImage(certificate, onCertificateGenerated)}
                                            disabled={generating}
                                            title="Perbarui tampilan sertifikat ke versi Ultra-HD terbaru"
                                        >
                                            <i className={`fas fa-arrows-rotate me-1 ${generating ? 'fa-spin' : ''}`}></i>
                                            <span>{generating ? 'Merender...' : 'Perbarui Desain'}</span>
                                        </button>
                                        <button
                                            type="button"
                                            className="btn btn-sm btn-teal cert-action-btn d-inline-flex align-items-center justify-content-center"
                                            onClick={downloadCertificateFromServer}
                                        >
                                            <i className="fas fa-download me-1"></i>
                                            <span>Unduh File</span>
                                        </button>
                                        {certificate.qr_code_url && (
                                            <a
                                                href={certificate.qr_code_url}
                                                target="_blank"
                                                rel="noreferrer"
                                                className="btn btn-sm btn-outline-teal cert-action-btn d-inline-flex align-items-center justify-content-center"
                                            >
                                                <i className="fas fa-qrcode me-1"></i>
                                                <span>Cek QR</span>
                                            </a>
                                        )}
                                    </div>
                                </div>
                            </div>
                        )}
                    </div>
                ) : (
                    <div className="requirements-section mb-2">
                        <div className="requirements-card">
                            <h6 className="requirements-title">
                                <i className="fas fa-info-circle me-1 text-teal-accent"></i>
                                Syarat Penerbitan Sertifikat
                            </h6>
                            <ul className="requirements-list">
                                <li className={allLessonsCompleted ? 'completed' : 'pending'}>
                                    <div className="req-label">
                                        <i className={`fas ${allLessonsCompleted ? 'fa-check-circle text-success' : 'fa-times-circle text-danger'} me-2`}></i>
                                        <span>Tuntaskan 100% materi pelajaran</span>
                                    </div>
                                </li>
                                <li className={allQuizzesPassed ? 'completed' : 'pending'}>
                                    <div className="req-label">
                                        <i className={`fas ${allQuizzesPassed ? 'fa-check-circle text-success' : 'fa-times-circle text-danger'} me-2`}></i>
                                        <span>Lulus seluruh evaluasi kuis kursus</span>
                                    </div>
                                </li>
                                {hasGames && (
                                    <li className={allGamesCompleted ? 'completed' : 'pending'}>
                                        <div className="req-label">
                                            <i className={`fas ${allGamesCompleted ? 'fa-check-circle text-success' : 'fa-times-circle text-danger'} me-2`}></i>
                                            <span>Selesaikan seluruh tantangan mini-game (Gamifikasi)</span>
                                        </div>
                                    </li>
                                )}
                                {hasPrePostTest && (
                                    <li className={postTestCompleted ? 'completed' : 'pending'}>
                                        <div className="req-label">
                                            <i className={`fas ${postTestCompleted ? 'fa-check-circle text-success' : 'fa-times-circle text-danger'} me-2`}></i>
                                            <span>Kerjakan Post-test evaluasi akhir</span>
                                        </div>
                                        {!postTestCompleted && onStartPosttest && (
                                            <button
                                                type="button"
                                                className={`btn-req-action ${canTakePostTest ? 'btn-req-amber' : 'btn-req-locked'}`}
                                                onClick={onStartPosttest}
                                                disabled={!canTakePostTest}
                                                title={!canTakePostTest ? (postTestLockReason || 'Terkunci') : 'Mulai Post-test'}
                                            >
                                                <i className={`fas ${canTakePostTest ? 'fa-play' : 'fa-lock'} me-1`}></i>
                                                <span>{canTakePostTest ? 'Kerjakan Post-test' : 'Terkunci'}</span>
                                            </button>
                                        )}
                                    </li>
                                )}
                                <li className={hasEvaluationCompleted ? 'completed' : 'pending'}>
                                    <div className="req-label">
                                        <i className={`fas ${hasEvaluationCompleted ? 'fa-check-circle text-success' : 'fa-times-circle text-danger'} me-2`}></i>
                                        <span>Isi Evaluasi Pelatihan (Kirkpatrick Level 1)</span>
                                    </div>
                                    {!hasEvaluationCompleted ? (
                                        <button
                                            type="button"
                                            className={`btn-req-action ${canFillEvaluation ? 'btn-req-primary' : 'btn-req-locked'}`}
                                            onClick={() => setShowEvaluationModal(true)}
                                            disabled={!canFillEvaluation}
                                            title={!canFillEvaluation ? 'Selesaikan seluruh materi dan kuis terlebih dahulu' : 'Isi kuesioner evaluasi reaksi'}
                                        >
                                            <i className={`fas ${canFillEvaluation ? 'fa-edit' : 'fa-lock'} me-1`}></i>
                                            <span>{canFillEvaluation ? 'Isi Evaluasi' : 'Terkunci'}</span>
                                        </button>
                                    ) : (
                                        <button
                                            type="button"
                                            className="btn-req-action btn-req-completed"
                                            onClick={() => setShowEvaluationModal(true)}
                                            title="Lihat hasil evaluasi Anda"
                                        >
                                            <i className="fas fa-check-double me-1"></i>
                                            <span>Sudah Diisi ({eligibilityData?.evaluation?.average_score || '5.00'}/5)</span>
                                        </button>
                                    )}
                                </li>
                            </ul>
                            <div className="requirements-note">
                                <i className="fas fa-shield-alt me-1 text-amber"></i>
                                Sertifikat diterbitkan resmi oleh Setjen DPD RI setelah seluruh syarat terpenuhi.
                            </div>
                        </div>
                    </div>
                )}

                {/* Quiz Results Summary (Compact) */}
                {quizResults.length > 0 && (
                    <div className="quiz-results-summary mt-2">
                        <div className="d-flex justify-content-between align-items-center mb-1">
                            <h6 className="quiz-summary-title mb-0">
                                <i className="fas fa-brain text-teal-accent me-1"></i>Ringkasan Evaluasi Kuis
                            </h6>
                            <span className="quiz-summary-counter">
                                {quizResults.filter(q => q.passed).length}/{quizResults.length} Lulus
                            </span>
                        </div>
                        <div className="quiz-results-list">
                            {quizResults.map((quiz, index) => {
                                const isAttempted = quiz.attempted !== undefined ? quiz.attempted : Boolean(quiz.date_attempted);
                                const itemClass = !isAttempted ? 'pending' : (quiz.passed ? 'passed' : 'failed');
                                return (
                                    <div key={index} className={`quiz-result-item ${itemClass}`}>
                                        <div className="quiz-result-info">
                                            <span className="quiz-result-name" title={quiz.title}>{quiz.title}</span>
                                        </div>
                                        <div className="quiz-result-meta">
                                            <span className="quiz-score-badge">
                                                {isAttempted ? `${quiz.percentage}%` : '-'}
                                            </span>
                                            <span className={`quiz-status-pill ${!isAttempted ? 'pill-pending' : (quiz.passed ? 'pill-success' : 'pill-fail')}`}>
                                                <i className={`fas ${!isAttempted ? 'fa-clock' : (quiz.passed ? 'fa-check' : 'fa-times')} me-1`}></i>
                                                {!isAttempted ? 'Belum Dikerjakan' : (quiz.passed ? 'Lulus' : 'Gagal')}
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}

                {/* Rapor Capaian Pembelajaran (Kirkpatrick Level 2) Trigger Button */}
                <div className="mt-2">
                    <button
                        type="button"
                        className="btn-rapor-level2"
                        onClick={() => setShowLearningReportModal(true)}
                        title="Buka Rapor Capaian Pembelajaran & Skor N-Gain Hake Anda"
                    >
                        <i className="fas fa-chart-line text-success"></i>
                        <span>Rapor Hasil Belajar (Kirkpatrick Level 2)</span>
                    </button>
                </div>

                {/* Modal Evaluasi Pelatihan (Kirkpatrick Level 1) */}
                <KirkpatrickEvaluationModal
                    show={showEvaluationModal}
                    onClose={() => setShowEvaluationModal(false)}
                    courseId={course?.course?.course_id || course?.course_id}
                    courseTitle={course?.course?.title || course?.title}
                    onSubmitted={() => {
                        checkEligibility();
                        if (onEvaluationSubmitted) {
                            onEvaluationSubmitted();
                        }
                    }}
                />

                {/* Modal Rapor Hasil Belajar (Kirkpatrick Level 2) */}
                <StudentLearningReportModal
                    show={showLearningReportModal}
                    onClose={() => setShowLearningReportModal(false)}
                    courseId={course?.course?.course_id || course?.course_id}
                    courseTitle={course?.course?.title || course?.title}
                />

            </div>
        </div>
    );
}

export default CertificateTab;
