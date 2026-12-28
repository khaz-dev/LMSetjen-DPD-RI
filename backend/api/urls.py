from api import views as api_views
from api import enhanced_upload_views
from api.video_metadata_view import VideoMetadataAPIView
from api.views import scorm_views
from django.urls import path

from rest_framework_simplejwt.views import TokenRefreshView


urlpatterns = [
    # API Root (no authentication required)
    path("", api_views.APIRootView.as_view(), name="api-root"),
    
    # Health Check (no authentication required)
    path("health/", api_views.HealthCheckAPIView.as_view()),
    
    # Authentication Endpoints

    path("user/token/", api_views.MyTokenObtainPairView.as_view()),
    path("user/token/refresh/", TokenRefreshView.as_view()),
    path("user/profile/<user_id>/", api_views.ProfileAPIView.as_view()),
    path("user/competency-gap/<user_id>/", api_views.CompetencyGapAPIView.as_view()),
    path("user/role-notifications/", api_views.UserRoleNotificationCountsAPIView.as_view(), name="user-role-notifications"),
    path("user/logout-status/", api_views.UserLogoutStatusAPIView.as_view(), name="user-logout-status"),
    
    # SSO (Single Sign-On) Endpoints
    path("sso/verify/", api_views.SSOTokenVerifyAPIView.as_view(), name="sso-verify"),
    path("sso/login/<str:sso_token>/", api_views.SSOLoginRedirectAPIView.as_view(), name="sso-login"),
    path("auth/google/", api_views.GoogleOAuthAPIView.as_view(), name="google-oauth"),  # ✨ PHASE 4.16: Google OAuth
    path("auth/complete-onboarding/", api_views.CompleteOnboardingAPIView.as_view(), name="complete-onboarding"),

    # Core Endpoints
    path("course/category/", api_views.CategoryListAPIView.as_view()),
    path("course/course-list/", api_views.CourseListAPIView.as_view()),
    path("course/search/", api_views.SearchCourseAPIView.as_view()),
    path("course/full-text-search/", api_views.FullTextSearchAPIView.as_view()),  # ✨ PHASE 4: FTS endpoint
    path("course/trending-searches/", api_views.TrendingSearchesAPIView.as_view()),
    path("course/course-detail/<slug>/", api_views.CourseDetailAPIView.as_view()),
    path("course/presentation-preview/", api_views.PresentationPreviewAPIView.as_view(), name="presentation-preview"),
    path("course/pdf-data/", api_views.PdfDataAPIView.as_view(), name="pdf-data"),
    path("course/media-data/", api_views.MediaDataAPIView.as_view(), name="media-data"),
    path("course/web-preview/", api_views.WebPreviewProxyAPIView.as_view(), name="web-preview-proxy"),
    path("course/inspect-media-url/", api_views.InspectMediaUrlAPIView.as_view(), name="inspect-media-url"),
    path("statistics/public-stats/", api_views.PublicStatsAPIView.as_view()),
    path("statistics/testimonials/", api_views.TestimonialListAPIView.as_view()),  # ✨ PHASE 4: Testimonials endpoint
    path("student/submit-testimonial/", api_views.TestimonialCreateAPIView.as_view()),  # ✨ PHASE 4.10: Testimonial submission endpoint
    path("student/testimonial/", api_views.TestimonialDetailAPIView.as_view()),  # ✨ PHASE 4.10: Testimonial detail (get/delete)
    path("student/testimonials/list/", api_views.UserTestimonialsListAPIView.as_view()),  # ✨ PHASE 4.13: User testimonials list with status
    
    # ✨ PHASE 4.3: Analytics Endpoints
    path("analytics/trending-searches/", api_views.TrendingSearchesAnalyticsAPIView.as_view()),
    path("analytics/failed-searches/", api_views.FailedSearchesAnalyticsAPIView.as_view()),
    path("analytics/search-volume/", api_views.SearchVolumeAnalyticsAPIView.as_view()),
    path("analytics/search-stats/", api_views.SearchStatsAPIView.as_view()),
    path("analytics/course-search-metrics/", api_views.CourseSearchMetricsAPIView.as_view()),
    
    # ✨ PHASE 4.4: Dashboard Endpoints
    path("analytics/dashboard/", api_views.SearchAnalyticsDashboardAPIView.as_view()),
    path("analytics/summary/", api_views.SearchAnalyticsSummaryAPIView.as_view()),
    path("analytics/trend/", api_views.SearchAnalyticsTrendAPIView.as_view()),
    
    # ✨ PHASE 4.5: Advanced Filters Endpoints
    path("filters/options/", api_views.FilterOptionsAPIView.as_view()),
    path("filters/categories/", api_views.CategoryFilterAPIView.as_view()),
    path("filters/levels/", api_views.LevelFilterAPIView.as_view()),
    path("filters/ratings/", api_views.RatingFilterAPIView.as_view()),
    path("filters/teachers/", api_views.TeacherFilterAPIView.as_view()),
    path("employee/options/", api_views.EmployeeInfoOptionsAPIView.as_view()),  # ✨ PHASE 4.12.3: Employee info options
    path("employee/supervisors/", api_views.InternalSupervisorSearchAPIView.as_view()),
    
    # ✨ PHASE 4.6: Integrated Search Endpoints
    path("search/advanced/", api_views.AdvancedSearchAPIView.as_view()),
    path("search/suggestions/", api_views.AdvancedSearchSuggestionsAPIView.as_view()),
    
    # Enrollment API Endpoints
    path("course/enroll/", api_views.CourseEnrollmentAPIView.as_view()),
    path("course/check-enrollment/<course_id>/<user_id>/", api_views.CheckEnrollmentStatusAPIView.as_view()),


    # Student API Endpoints
    path("student/summary/<user_id>/", api_views.StudentSummaryAPIView.as_view()),
    path("student/course-list/<user_id>/", api_views.StudentCourseListAPIView.as_view()),
    path("student/course-detail/<user_id>/<enrollment_id>/", api_views.StudentCourseDetailAPIView.as_view()),
    path("student/course-completed/", api_views.StudentCourseCompletedCreateAPIView.as_view()),
    path("student/video-progress/", api_views.VideoProgressAPIView.as_view()),
    path("student/video-progress/<user_id>/<variant_item_id>/", api_views.VideoProgressDetailAPIView.as_view()),
    path("student/video-progress-delete/<user_id>/<variant_item_id>/", api_views.VideoProgressDeleteAPIView.as_view()),
    path("student/course-note/<user_id>/<enrollment_id>/", api_views.StudentNoteCreateAPIView.as_view()),
    path("student/course-note-detail/<user_id>/<enrollment_id>/<note_id>/", api_views.StudentNoteDetailAPIView.as_view()),
    # ✨ Student Global Notes Hub API (Both General Notes & Course-linked Notes)
    path("student/notes/<user_id>/", api_views.StudentAllNotesListCreateAPIView.as_view()),
    path("student/notes/<user_id>/<note_id>/", api_views.StudentGlobalNoteDetailAPIView.as_view()),
    path("student/rate-course/", api_views.StudentRateCourseCreateAPIView.as_view()),
    path("student/review-detail/<user_id>/<review_id>/", api_views.StudentRateCourseUpdateAPIView.as_view()),
    path("student/wishlist/<user_id>/", api_views.StudentWishListListCreateAPIView.as_view()),
    path("student/question-answer-list-create/<course_id>/", api_views.QuestionAnswerListCreateAPIView.as_view()),
    path("student/question-answer-message-create/", api_views.QuestionAnswerMessageSendAPIView.as_view()),
    # ✨ PHASE 7.16: Q&A Like and Report endpoints
    path("student/question-answer-like/<qa_id>/", api_views.QuestionAnswerLikeAPIView.as_view()),
    path("student/question-answer-message-like/<qa_id>/", api_views.QuestionAnswerMessageLikeAPIView.as_view()),
    path("student/question-answer-report/<qa_id>/", api_views.QuestionAnswerReportAPIView.as_view()),
    path("student/question-answer-message-report/<qa_id>/", api_views.QuestionAnswerMessageReportAPIView.as_view()),
    path("student/question-answer-toggle-solution/<qa_id>/", api_views.QuestionAnswerToggleSolutionAPIView.as_view()),
    path("student/question-answer-toggle-pin/<qa_id>/", api_views.QuestionAnswerTogglePinAPIView.as_view()),
    path("student/qa-reports/<course_id>/", api_views.StudentQAReportsAPIView.as_view()),

    # Forum Pembelajaran & Aggregated Course Discussions Endpoints
    path("forum/categories/", api_views.ForumCategoryListAPIView.as_view()),
    path("forum/stats/", api_views.ForumStatsAPIView.as_view()),
    path("forum/notifications/mark-read/", api_views.ForumNotificationsMarkReadAPIView.as_view()),
    path("forum/leaderboard/", api_views.ForumLeaderboardAPIView.as_view()),
    path("forum/topics/", api_views.ForumTopicListCreateAPIView.as_view()),
    path("forum/topics/<str:topic_id>/", api_views.ForumTopicDetailAPIView.as_view()),
    path("forum/topics/<str:topic_id>/toggle-pin/", api_views.ForumTopicTogglePinAPIView.as_view()),
    path("forum/topics/<str:topic_id>/toggle-lock/", api_views.ForumTopicToggleLockAPIView.as_view()),
    path("forum/topics/<str:topic_id>/replies/", api_views.ForumTopicReplyListAPIView.as_view()),
    path("forum/topics/<str:topic_id>/reply/", api_views.ForumTopicReplyCreateAPIView.as_view()),
    path("forum/topics/<str:topic_id>/like/", api_views.ForumTopicLikeToggleAPIView.as_view()),
    path("forum/topics/<str:topic_id>/bookmark/", api_views.ForumTopicBookmarkToggleAPIView.as_view()),
    path("forum/messages/<str:message_id>/", api_views.ForumTopicMessageDetailAPIView.as_view()),
    path("forum/messages/<str:message_id>/like/", api_views.ForumTopicReplyLikeToggleAPIView.as_view()),
    path("forum/messages/<str:message_id>/toggle-solution/", api_views.ForumTopicToggleSolutionAPIView.as_view()),
    path("forum/polls/<int:poll_id>/vote/", api_views.ForumPollVoteAPIView.as_view()),
    path("forum/polls/<int:poll_id>/toggle-close/", api_views.ForumPollToggleCloseAPIView.as_view()),
    path("forum/reports/", api_views.ForumReportCreateAPIView.as_view()),
    path("forum/reports/<int:pk>/cancel/", api_views.ForumReportCancelAPIView.as_view()),
    path("student/course-discussions-all/", api_views.StudentAggregatedCourseDiscussionsAPIView.as_view()),
    path("student/course-discussions/<str:qa_id>/replies/", api_views.CourseDiscussionReplyListAPIView.as_view()),

    # Student Quiz Endpoints
    path("student/quiz-list/<user_id>/<course_id>/", api_views.StudentQuizListAPIView.as_view()),
    path("student/quiz-detail/<user_id>/<quiz_id>/", api_views.StudentQuizDetailAPIView.as_view()),
    path("student/quiz-submit/<user_id>/", api_views.StudentQuizSubmitAPIView.as_view()),
    path("student/quiz-attempts/<user_id>/", api_views.StudentQuizAttemptsAPIView.as_view()),
    path("student/quiz-attempts/<user_id>/<quiz_id>/", api_views.StudentQuizAttemptsAPIView.as_view()),

    # Student Gamification Endpoints
    path("student/course-leaderboard/<course_id>/", api_views.CourseLeaderboardAPIView.as_view(), name="course-leaderboard"),
    path("student/game-list/<user_id>/<course_id>/", api_views.StudentCourseGameListAPIView.as_view()),
    path("student/game-detail/<user_id>/<game_id>/", api_views.StudentCourseGameDetailAPIView.as_view()),
    path("student/game-submit/<user_id>/", api_views.StudentCourseGameSubmitAPIView.as_view()),

    # Certificate Endpoints
    path("student/certificate-eligibility/<user_id>/<course_id>/", api_views.StudentCertificateEligibilityAPIView.as_view()),
    path("student/evaluation/<course_id>/", api_views.StudentKirkpatrickEvaluationAPIView.as_view()),  # ✨ KIRKPATRICK L1 EVALUATION
    path("course/evaluation-analytics/<course_id>/", api_views.CourseKirkpatrickAnalyticsAPIView.as_view()),  # ✨ KIRKPATRICK L1 REKAP ANALYTICS
    path("course/kirkpatrick-level2-analytics/<course_id>/", api_views.CourseKirkpatrickLevel2AnalyticsAPIView.as_view()),  # ✨ KIRKPATRICK L2 LEARNING ANALYTICS
    path("student/course/<course_id>/learning-report/", api_views.StudentKirkpatrickLevel2ReportAPIView.as_view()),  # ✨ KIRKPATRICK L2 STUDENT REPORT
    path("student/certificate-generate/", api_views.StudentCertificateGenerateAPIView.as_view()),
    path("student/certificate-save-image/", api_views.StudentCertificateSaveImageAPIView.as_view()),  # ✨ PHASE 4.222: Save certificate image with filename format: course_id_user_id.png
    path("student/certificate-save-pdf/", api_views.StudentCertificateSavePDFAPIView.as_view()),  # ✨ PHASE 4.210: Deprecated - kept for backward compatibility
    path("student/certificate-image/<certificate_id>/", api_views.StudentCertificateImageAPIView.as_view()),  # ✨ PHASE 4.221: Serve certificate image by certificate_id
    path("student/certificate-download/<course_id>/<user_id>/", api_views.StudentCertificateDownloadAPIView.as_view()),  # ✨ PHASE 4.222: Download certificate image by course_id and user_id
    path("student/certificates/<user_id>/", api_views.StudentCertificateListAPIView.as_view()),
    path("student/noti-list/<user_id>/", api_views.StudentNotificationListAPIView.as_view()),
    path("student/noti-detail/<user_id>/<noti_id>/", api_views.StudentNotificationDetailAPIView.as_view()),
    path("student/noti-mark-all-read/<user_id>/", api_views.StudentNotificationMarkAllReadAPIView.as_view()),  # ✨ PHASE 4.228: List all student certificates for "Sertifikat Kursus" page
    path("certificate/validate/<validation_token>/", api_views.CertificateValidationAPIView.as_view(), name="certificate-validate"),
    path("certificate/verify/", api_views.CertificateVerifySingleAPIView.as_view(), name="certificate-verify-single"),
    path("certificate/verify/bulk/", api_views.CertificateVerifyBulkAPIView.as_view(), name="certificate-verify-bulk"),
    path("certificate/template-config/", api_views.CertificateTemplateConfigPublicAPIView.as_view(), name="certificate-template-config-public"),
    path("admin/certificate-template-config/", api_views.AdminCertificateTemplateConfigAPIView.as_view(), name="admin-certificate-template-config"),
    path("admin/certificate-template-download-pptx/", api_views.AdminCertificateDownloadDefaultPPTXAPIView.as_view(), name="admin-certificate-template-download-pptx"),
    path("admin/certificate-template-reset/", api_views.AdminCertificateResetDefaultAPIView.as_view(), name="admin-certificate-template-reset"),



    # Teacher Routes
    path("teacher/course/<course_id>/export-recap/", api_views.TeacherCourseExportRecapAPIView.as_view(), name="teacher-course-export-recap"),
    path("teacher/course/<course_id>/send-nudge/", api_views.TeacherCourseSendNudgeAPIView.as_view(), name="teacher-course-send-nudge"),
    path("teacher/course/<course_id>/certificate-template/", api_views.TeacherCourseCertificateTemplateAPIView.as_view(), name="teacher-course-certificate-template"),
    path("teacher/course/<course_id>/certificate-template/reset/", api_views.TeacherCourseCertificateTemplateResetAPIView.as_view(), name="teacher-course-certificate-template-reset"),
    path("teacher/course/<course_id>/certificate-template/download-pptx/", api_views.TeacherCourseCertificateTemplateDownloadPPTXAPIView.as_view(), name="teacher-course-certificate-template-download-pptx"),
    path("teacher/verify-student-integrity/", api_views.TeacherVerifyStudentIntegrityAPIView.as_view()),
    path("teacher/summary/<teacher_id>/", api_views.TeacherSummaryAPIView.as_view()),
    path("teacher/detail/<teacher_id>/", api_views.TeacherDetailAPIView.as_view()),  # ✨ PHASE 4.43: Public teacher detail endpoint
    path("teacher/profile/<user_id>/", api_views.TeacherProfileAPIView.as_view()),
    path("teacher/create-from-profile/", api_views.TeacherCreateFromProfileAPIView.as_view()),
    path("teacher/profile-update/<user_id>/", api_views.TeacherProfileUpdateAPIView.as_view()),
    path("teacher/course-lists/<teacher_id>/", api_views.TeacherCourseListAPIView.as_view()),
    path("teacher/student-lists/<teacher_id>/", api_views.TeacherStudentsListAPIView.as_view({'get': 'list'})),  # ✨ PHASE 4.X: Students enrolled in teacher's courses
    path("teacher/published-courses/<teacher_id>/", api_views.TeacherPublishedCoursesAPIView.as_view()),  # ✨ PHASE 4.77: Public profile courses
    path("teacher/review-lists/<teacher_id>/", api_views.TeacherReviewListAPIView.as_view()),
    path("teacher/review-detail/<teacher_id>/<review_id>/", api_views.TeacherReviewDetailAPIView.as_view()),
    path("teacher/review-report-abuse/<int:review_id>/", api_views.ReviewAbuseReportAPIView.as_view()),  # ✨ PHASE 4.210: Report review abuse
    path("teacher/abuse-reports/<teacher_id>/", api_views.TeacherAbuseReportsAPIView.as_view()),  # ✨ PHASE 4.210: View submitted abuse reports
    path("teacher/abuse-reports/<int:id>/update/", api_views.TeacherAbuseReportDetailAPIView.as_view()),  # ✨ PHASE 4.210: Update own abuse reports
    path("teacher/abuse-reports/<int:id>/close/", api_views.TeacherAbuseReportCloseAPIView.as_view()),  # ✨ PHASE 4.210: Close own abuse reports
    # Admin Routes - Abuse Reports
    path("admin/abuse-reports/", api_views.AdminAbuseReportsListAPIView.as_view()),  # ✨ PHASE 4.210: List all abuse reports
    path("admin/abuse-reports/<int:report_id>/", api_views.AdminAbuseReportDetailAPIView.as_view()),  # ✨ PHASE 4.210: Review/update abuse report
    # ✨ PHASE 7.16: Admin Routes - Q&A Reports
    path("admin/qa-reports/", api_views.AdminQAReportsListAPIView.as_view()),  # List all Q&A reports
    path("admin/qa-reports/<int:report_id>/", api_views.AdminQAReportDetailAPIView.as_view()),  # Review/update Q&A report
    # Admin Routes - Forum Pembelajaran Moderation Reports
    path("admin/forum-reports/", api_views.AdminForumReportsListAPIView.as_view()),
    path("admin/forum-reports/<int:report_id>/", api_views.AdminForumReportDetailAPIView.as_view()),
    # Admin Routes - Forum Pembelajaran Categories & Topics Management
    path("admin/forum/categories/", api_views.AdminForumCategoryListCreateAPIView.as_view()),
    path("admin/forum/categories/<int:id>/", api_views.AdminForumCategoryDetailAPIView.as_view()),
    path("admin/forum/topics/", api_views.AdminForumTopicListAPIView.as_view()),
    path("teacher/best-course-earning/<teacher_id>/", api_views.TeacherBestSellingCourseAPIView.as_view({'get': 'list'})),
    path("teacher/course-order-list/<teacher_id>/", api_views.TeacherCourseOrdersListAPIView.as_view()),
    path("teacher/question-answer-list/<teacher_id>/", api_views.TeacherQuestionAnswerListAPIView.as_view()),
    path("teacher/noti-list/<teacher_id>/", api_views.TeacherNotificationListAPIView.as_view()),
    path("teacher/pending-verifications/<teacher_id>/", api_views.TeacherPendingVerificationsAPIView.as_view(), name="teacher-pending-verifications"),
    path("teacher/noti-detail/<teacher_id>/<noti_id>", api_views.TeacherNotificationDetailAPIView.as_view()),
    path("teacher/noti-mark-all-read/<teacher_id>/", api_views.TeacherNotificationMarkAllReadAPIView.as_view()),
    path("teacher/course-create/", api_views.CourseCreateAPIView.as_view()),
    path("teacher/course-update/<teacher_id>/<course_id>/", api_views.CourseUpdateAPIView.as_view()),
    path("teacher/course-detail/<course_id>/", api_views.TeacherCourseDetailAPIView.as_view()),
    path("teacher/course-publish/<course_id>/", api_views.CoursePublishAPIView.as_view()),
    path("teacher/course-restore/<course_id>/", api_views.CourseRestoreAPIView.as_view()),  # ✨ PHASE 4.60D: Restore from published version
    path("teacher/course-edit-published/<course_id>/", api_views.CourseEditPublishedAPIView.as_view()),  # ✨ PHASE 4.76: Edit published courses
    
    # ✨ PHASE 4.36: Course approval workflow endpoints
    path("admin/course-approval/<course_id>/", api_views.CourseApprovalAPIView.as_view()),
    path("admin/courses-pending-review/", api_views.AdminCourseListAPIView.as_view()),
    path("admin/course-direct-edit/<course_id>/", api_views.AdminCourseDirectEditAPIView.as_view(), name="admin-course-direct-edit"),
    # ✨ PHASE 5.2: Admin Course Evaluation & Exam Verification (UAT Skenario 5)
    path("admin/course/<course_id>/evaluation/", api_views.AdminCourseEvaluationAPIView.as_view(), name="admin-course-evaluation"),
    path("admin/course/<course_id>/evaluation/attempts/", api_views.AdminCourseEvaluationAttemptsAPIView.as_view(), name="admin-course-evaluation-attempts"),
    path("admin/course/<course_id>/evaluation/recap/", api_views.AdminCourseEvaluationRecapAPIView.as_view(), name="admin-course-evaluation-recap"),
    path("admin/course/<course_id>/nudge-learners/", api_views.AdminCourseNudgeLearnersAPIView.as_view(), name="admin-course-nudge-learners"),
    path("admin/course-evaluations-summary/", api_views.AdminCourseEvaluationsSummaryAPIView.as_view(), name="admin-course-evaluations-summary"),
    path("admin/course-evaluations-export-excel/", api_views.AdminCourseEvaluationsExportExcelAPIView.as_view(), name="admin-course-evaluations-export-excel"),
    path("admin/reset-exam-attempt/", api_views.AdminResetQuizAttemptAPIView.as_view(), name="admin-reset-exam-attempt"),
    # ✨ PHASE 5.3: Laporan Resmi Audit Kompetensi Tahunan ASN (Target: 20 JP / Tahun - UU ASN No. 20/2023 & Perka LAN)
    path("admin/asn-competency-audit/", api_views.AdminASNCompetencyAuditReportAPIView.as_view(), name="admin-asn-competency-audit"),
    path("admin/asn-competency-audit/export-excel/", api_views.AdminASNCompetencyAuditExportExcelAPIView.as_view(), name="admin-asn-competency-audit-export-excel"),
    
    path("teacher/course/variant-delete/<variant_id>/<teacher_id>/<course_id>/", api_views.CourseVariantDeleteAPIView.as_view()),
    path("teacher/course/variant-item-delete/<variant_id>/<variant_item_id>/<teacher_id>/<course_id>/", api_views.CourseVariantItemDeleteAPIVIew.as_view()),

    # Quiz Management API Endpoints
    path("quiz/list-create/", api_views.QuizListCreateAPIView.as_view()),
    path("quiz/detail/<quiz_id>/", api_views.QuizDetailAPIView.as_view()),
    path("quiz/question/reorder/", api_views.QuizQuestionReorderAPIView.as_view()),
    path("quiz/question/list-create/", api_views.QuizQuestionListCreateAPIView.as_view()),
    path("quiz/question/detail/<question_id>/", api_views.QuizQuestionDetailAPIView.as_view()),
    path("quiz/choice/list-create/", api_views.QuizChoiceListCreateAPIView.as_view()),
    path("quiz/choice/detail/<choice_id>/", api_views.QuizChoiceDetailAPIView.as_view()),

    # Gamification Management API Endpoints
    path("game/list-create/", api_views.CourseGameListCreateAPIView.as_view()),
    path("game/detail/<game_id>/", api_views.CourseGameDetailAPIView.as_view()),

    # ⚠️ DEPRECATED (Phase 3): File Upload APIs - Server-side file storage no longer used
    # Kept for backward compatibility only. Will be removed in a future version.
    # Images and videos now handled via external URLs (Google Drive, YouTube, CDNs)
    path("file-upload/", api_views.FileUploadAPIView.as_view()),  # DEPRECATED - Use external URLs instead
    path("file-cleanup/", api_views.FileCleanupAPIView.as_view()),  # ✨ PHASE 4.101.4: Delete files when switching sources
    
    # 🔒 SECURITY FIX (T-01): Nonaktifkan endpoint upload legacy yang deprecated
    # Seluruh upload file wajib melewati file-upload/ yang memiliki whitelist ekstensi & magic bytes
    # path("upload/enhanced/", enhanced_upload_views.EnhancedFileUploadAPIView.as_view()),
    # path("upload/bulk/", enhanced_upload_views.BulkFileUploadAPIView.as_view()),
    # path("storage/info/", enhanced_upload_views.FileInfoAPIView.as_view()),
    
    # Admin API URLs
    path("admin/header-stats/", api_views.AdminHeaderStatsAPIView.as_view()),
    path("admin/dashboard-summary/", api_views.AdminSummaryAPIView.as_view()),
    path("admin/user-management/", api_views.AdminUserManagementAPIView.as_view()),
    path("admin/user-management/internal-filter-options/", api_views.AdminInternalUserFilterOptionsAPIView.as_view()),
    path("admin/user-management/export-xlsx/", api_views.AdminUserExportXlsxAPIView.as_view()),
    path("admin/user-management/all/", api_views.AdminUserManagementAllAPIView.as_view()),  # ✨ PHASE 67: Load all users at once
    # ✨ PHASE X: Admin user stats endpoint for aggregated stats across all pages
    path("admin/user-stats/", api_views.AdminUserStatsAPIView.as_view()),
    path("admin/user-detail/<user_id>/", api_views.AdminUserDetailAPIView.as_view()),
    path("admin/user-create/", api_views.AdminUserCreateAPIView.as_view()),
    path("admin/user-update/<user_id>/", api_views.AdminUserUpdateAPIView.as_view()),
    path("admin/user-delete/<user_id>/", api_views.AdminUserDeleteAPIView.as_view()),
    path("admin/user-bulk-actions/", api_views.AdminUserBulkActionsAPIView.as_view()),
    path("admin/user-import-phones/", api_views.AdminBulkImportPhoneAPIView.as_view(), name="admin-user-import-phones"),
    path("admin/course-management/", api_views.AdminCourseManagementAPIView.as_view()),
    path("admin/enrollment-analytics/", api_views.AdminEnrollmentAnalyticsAPIView.as_view()),
    path("admin/visitor-traffic-analytics/", api_views.AdminVisitorTrafficAnalyticsAPIView.as_view()),
    path("admin/system-health/", api_views.AdminSystemHealthAPIView.as_view()),
    path("admin/server-capacity-benchmark/", api_views.AdminServerCapacityBenchmarkAPIView.as_view()),
    path("admin/cache-management/", api_views.AdminCacheManagementAPIView.as_view()),
    path("admin/rate-limiting/", api_views.AdminRateLimitingAPIView.as_view()),
    path("admin/backups/", api_views.AdminBackupListCreateAPIView.as_view()),
    path("admin/backups/bulk-delete/", api_views.AdminBackupBulkDeleteAPIView.as_view()),
    path("admin/backups/<str:filename>/download/", api_views.AdminBackupDownloadAPIView.as_view()),
    path("admin/backups/<str:filename>/restore/", api_views.AdminBackupRestoreDatabaseAPIView.as_view()),
    path("admin/backups/<str:filename>/", api_views.AdminBackupDeleteAPIView.as_view()),
    path("system/version/", api_views.SystemVersionPublicAPIView.as_view()),
    path("system/releases/", api_views.SystemReleaseListCreateAPIView.as_view()),
    path("system/releases/<int:pk>/", api_views.SystemReleaseDetailAPIView.as_view()),
    path("system/releases/<int:pk>/set-current/", api_views.SystemReleaseSetCurrentAPIView.as_view()),
    path("admin/sync-external-users/", api_views.SyncExternalUsersAPIView.as_view()),
    path("admin/sync-progress/", api_views.SyncProgressAPIView.as_view()),
    path("admin/last-sync-info/", api_views.LastSyncInfoAPIView.as_view()),
    
    # ✨ PHASE 4.11: Admin Category Management URLs
    path("admin/category/", api_views.AdminCategoryListCreateAPIView.as_view()),
    path("admin/category/<int:id>/", api_views.AdminCategoryDetailAPIView.as_view()),

    # ✨ PHASE X: Admin Tag Management URLs
    path("course/tag/", api_views.TagListAPIView.as_view()),
    path("admin/tag/", api_views.AdminTagListCreateAPIView.as_view()),
    path("admin/tag/<int:id>/", api_views.AdminTagDetailAPIView.as_view()),

    # ✨ PHASE 4.12: Admin Testimonial Management URLs (Curation)
    path("admin/testimonials/pending/", api_views.AdminPendingTestimonialsListAPIView.as_view()),
    path("admin/testimonials/approved/", api_views.AdminApprovedTestimonialsListAPIView.as_view()),
    path("admin/testimonials/<int:testimonial_id>/approve-reject/", api_views.AdminApproveRejectTestimonialAPIView.as_view()),
    path("admin/testimonials/<int:testimonial_id>/pin/", api_views.AdminTogglePinTestimonialAPIView.as_view()),

    # ✨ TIER 1: Content Gap Analysis
    path("analytics/content-gaps/", api_views.ContentGapAnalysisView.as_view()),
    path("analytics/content-gaps/<int:pk>/", api_views.ContentGapDetailView.as_view()),

    # ✨ TIER 1: At-Risk Student Detection
    path("analytics/at-risk-students/", api_views.StudentRiskAssessmentView.as_view()),
    path("analytics/at-risk-students/<int:pk>/", api_views.StudentRiskAssessmentDetailView.as_view()),
    path("analytics/at-risk-students/<int:pk>/send-intervention/", api_views.StudentRiskInterventionView.as_view()),
    path("analytics/at-risk-students/trigger-assessment/", api_views.StudentRiskAssessmentTriggerView.as_view()),
    path("analytics/at-risk-summary/", api_views.StudentRiskSummaryView.as_view()),

    # ✨ TIER 1: Course Recommendations
    path("analytics/recommendations/", api_views.CourseRecommendationView.as_view()),
    path("analytics/recommendations/<int:pk>/", api_views.CourseRecommendationDetailView.as_view()),
    path("analytics/recommendations/<int:pk>/click/", api_views.RecommendationClickTrackView.as_view()),
    path("analytics/recommendations/<int:pk>/enroll/", api_views.RecommendationConversionTrackView.as_view()),
    path("analytics/recommendations/stats/", api_views.RecommendationStatsView.as_view()),

    # ✨ PHASE 4.10: Search Quality Metrics Dashboard
    path("analytics/search-quality/", api_views.SearchQualityMetricsView.as_view()),
    path("analytics/search-quality/courses/", api_views.CourseSearchQualityListView.as_view()),
    path("analytics/search-quality/courses/<int:course_id>/", api_views.CourseSearchQualityDetailView.as_view()),

    # ✨ PHASE 4.10 TIER 1.2: Search Query Taxonomy Analytics
    path("analytics/search-taxonomy/report/", api_views.SearchQueryTaxonomyReportView.as_view()),
    path("analytics/search-taxonomy/categories/", api_views.SearchQueryCategoryListView.as_view()),
    path("analytics/search-taxonomy/queries/", api_views.SearchQueryTaxonomyListView.as_view()),
    path("analytics/search-taxonomy/category-analytics/", api_views.SearchTaxonomyAnalyticsView.as_view()),
    path("analytics/search-taxonomy/trending/", api_views.TrendingCategoriesView.as_view()),
    path("analytics/search-taxonomy/timeline/", api_views.QueryAnalysisByTimeView.as_view()),

    # ✨ PHASE 3: MULTI-ROLE AUTHENTICATION ENDPOINTS
    path("auth/available-roles/", api_views.AvailableRolesAPIView.as_view()),
    path("auth/select-role/", api_views.SelectRoleAPIView.as_view()),
    
    # ✨ PHASE 4.43.10: Video Metadata Extraction API
    path("media/video-metadata/", VideoMetadataAPIView.as_view()),

    # ✨ PHASE 4.45: Course Features, Requirements, and Learning Outcomes Management
    path("teacher/course-features/<course_id>/", api_views.CourseFeatureListCreateAPIView.as_view()),
    path("teacher/course-features/<course_id>/<feature_id>/", api_views.CourseFeatureDetailAPIView.as_view()),
    path("teacher/course-requirements/<course_id>/", api_views.CourseRequirementListCreateAPIView.as_view()),
    path("teacher/course-requirements/<course_id>/<requirement_id>/", api_views.CourseRequirementDetailAPIView.as_view()),
    path("teacher/course-learning-outcomes/<course_id>/", api_views.CourseLearningOutcomeListCreateAPIView.as_view()),
    path("teacher/course-learning-outcomes/<course_id>/<outcome_id>/", api_views.CourseLearningOutcomeDetailAPIView.as_view()),
    
    # ✨ PHASE 4.78: Instructor Request System endpoints
    path("instructor-request/", api_views.InstructorRequestCreateAPIView.as_view()),
    path("instructor-request/<int:request_id>/", api_views.InstructorRequestDetailAPIView.as_view()),
    path("admin/instructor-requests/", api_views.AdminInstructorRequestListAPIView.as_view()),
    path("admin/instructor-request/<int:request_id>/approve/", api_views.AdminInstructorRequestApproveAPIView.as_view()),
    path("admin/instructor-request/<int:request_id>/reject/", api_views.AdminInstructorRequestRejectAPIView.as_view()),

    # ✨ PHASE 4.143: Lesson Completion Question endpoints
    # ✨ PHASE 11.169: Specific /answer/ path MUST come BEFORE generic <question_id>/ to avoid URL matching issues
    path("lesson-completion-question/", api_views.LessonCompletionQuestionListCreateAPIView.as_view()),
    path("lesson-completion-question/answer/", api_views.LessonCompletionQuestionAnswerAPIView.as_view()),  # ✨ PHASE 11.169: More specific pattern first
    path("lesson-completion-question/<question_id>/", api_views.LessonCompletionQuestionDetailAPIView.as_view()),
    
    # ✨ PHASE 10.1: Ranking endpoints (placeholder for unimplemented ranking system)
    path("rankings/students/<str:period>/", api_views.RankedStudentsAPIView.as_view()),
    path("rankings/instructors/<str:period>/", api_views.RankedInstructorsAPIView.as_view()),    
    # PHASE 53: Activity Log API endpoints
    path("student/activities/", api_views.StudentActivityListAPIView.as_view()),
    path("student/activities/<int:pk>/", api_views.StudentActivityDetailAPIView.as_view()),
    path("student/activities/stats/", api_views.StudentActivityStatsAPIView.as_view()),
    path("student/activity-filter/", api_views.ActivityFilterPreferencesAPIView.as_view()),
    
    # ✨ PHASE 53: Instructor Activity endpoints
    path("instructor/activities/", api_views.InstructorActivitiesAPIView.as_view()),  # Dashboard activities
    path("instructor/course/<int:course_id>/activities/", api_views.InstructorCourseActivitiesAPIView.as_view()),  # Course-specific activities
    path("instructor/activities/analytics/", api_views.InstructorActivityAnalyticsAPIView.as_view()),  # Activity analytics
    path("student/points-breakdown/", api_views.StudentPointsBreakdownAPIView.as_view()),  # Student points breakdown & audit
    path("instructor/points-breakdown/", api_views.InstructorPointsBreakdownAPIView.as_view()),  # Instructor points breakdown & audit
    path("admin/activities/analytics/", api_views.AdminActivityAnalyticsAPIView.as_view()),
    
    # ✨ PHASE 11.1: Feedback System endpoints
    path("feedback/create/", api_views.FeedbackCreateAPIView.as_view()),          # POST - Create new feedback
    path("feedback/list/", api_views.FeedbackListAPIView.as_view()),              # GET - List all feedback (admin)
    path("feedback/detail/<int:pk>/", api_views.FeedbackDetailAPIView.as_view()),  # GET/PUT - Feedback detail
    path("feedback/stats/", api_views.FeedbackStatsAPIView.as_view()),             # GET - Feedback statistics
    path("feedback/mark-resolved/<int:pk>/", api_views.FeedbackMarkResolvedAPIView.as_view()),  # POST - Mark as resolved
    path("feedback/mark-in-progress/<int:pk>/", api_views.FeedbackMarkInProgressAPIView.as_view()),  # POST - Mark as in progress
    path("feedback/my-feedback/", api_views.FeedbackMyFeedbackAPIView.as_view()),  # GET - User's feedback submissions
    
    # ✨ E-Learning SCORM 1.2 & H5P Integration Endpoints
    path("teacher/upload-elearning-module/", scorm_views.UploadElearningModuleAPIView.as_view(), name="upload-elearning-module"),
    path("modules/<int:module_id>/tracking/", scorm_views.SCORMTrackingAPIView.as_view(), name="scorm_tracking_api"),
    path("modules/<int:module_id>/reset/", scorm_views.SCORMResetAPIView.as_view(), name="scorm_reset_api"),
    path("modules/<int:module_id>/detail/", scorm_views.ModuleDetailAPIView.as_view(), name="scorm_module_detail"),
    path("api/v1/modules/<int:module_id>/tracking/", scorm_views.SCORMTrackingAPIView.as_view(), name="scorm_tracking_api_v1"),
    path("api/v1/modules/<int:module_id>/reset/", scorm_views.SCORMResetAPIView.as_view(), name="scorm_reset_api_v1"),
    path("api/v1/modules/<int:module_id>/detail/", scorm_views.ModuleDetailAPIView.as_view(), name="scorm_module_detail_v1"),
    path("modules/<int:module_id>/player/", scorm_views.scorm_player_view, name="scorm_player"),

    # ✨ AI Virtual Assistant (Manta) Endpoints
    path("ai/chat/", api_views.AIAssistantChatAPIView.as_view(), name="ai-assistant-chat"),
    path("ai/chat/stream/", api_views.AIAssistantChatStreamAPIView.as_view(), name="ai-assistant-chat-stream"),
    path("ai/tts/", api_views.AIAssistantTTSAPIView.as_view(), name="ai-assistant-tts"),
    path("ai/suggestions/", api_views.AIAssistantSuggestionsAPIView.as_view(), name="ai-assistant-suggestions"),
    path("ai/nudge/", api_views.AILearningNudgeAPIView.as_view(), name="ai-assistant-nudge"),
    path("ai/notes/save/", api_views.AIAssistantSaveNoteAPIView.as_view(), name="ai-assistant-save-note"),
    path("ai/notifications/sync/", api_views.AIMantaNotificationsSyncAPIView.as_view(), name="ai-manta-notifications-sync"),
    path("ai/milestones/", api_views.AIMantaMilestonesAPIView.as_view(), name="ai-manta-milestones"),
    path("ai/history/", api_views.AIAssistantHistoryAPIView.as_view(), name="ai-assistant-history"),
    path("ai/feedback/", api_views.AIAssistantFeedbackAPIView.as_view(), name="ai-assistant-feedback"),
    path("ai/rag/index/", api_views.AIAssistantIndexCourseRAGAPIView.as_view(), name="ai-rag-index"),
    path("ai/admin/analytics/", api_views.AIAdminAnalyticsAPIView.as_view(), name="ai-admin-analytics"),

    # 🎮 MantaType Arcade Typing Game Endpoints
    path("manta-game/config/", api_views.MantaTypePublicConfigAPIView.as_view(), name="manta-game-config"),
    path("manta-game/config", api_views.MantaTypePublicConfigAPIView.as_view()),
    path("manta-game/leaderboard/", api_views.MantaTypeLeaderboardAPIView.as_view(), name="manta-game-leaderboard"),
    path("manta-game/leaderboard", api_views.MantaTypeLeaderboardAPIView.as_view()),
    path("manta-game/claim-reward/", api_views.MantaTypeClaimRewardAPIView.as_view(), name="manta-game-claim-reward"),
    path("manta-game/claim-reward", api_views.MantaTypeClaimRewardAPIView.as_view()),

    # 🎮 MantaType Admin Management Endpoints (System Console)
    path("admin/mantatype/settings/", api_views.MantaTypeAdminSettingAPIView.as_view(), name="admin-mantatype-settings"),
    path("admin/mantatype/settings", api_views.MantaTypeAdminSettingAPIView.as_view()),
    path("admin/mantatype/words/", api_views.MantaTypeAdminWordListCreateAPIView.as_view(), name="admin-mantatype-words"),
    path("admin/mantatype/words", api_views.MantaTypeAdminWordListCreateAPIView.as_view()),
    path("admin/mantatype/words/<int:pk>/", api_views.MantaTypeAdminWordDetailAPIView.as_view(), name="admin-mantatype-word-detail"),
    path("admin/mantatype/words/bulk/", api_views.MantaTypeAdminWordBulkCreateAPIView.as_view(), name="admin-mantatype-words-bulk"),
    path("admin/mantatype/words/bulk", api_views.MantaTypeAdminWordBulkCreateAPIView.as_view()),
    path("admin/mantatype/words/export/", api_views.MantaTypeAdminWordExportAPIView.as_view(), name="admin-mantatype-words-export"),
    path("admin/mantatype/words/export", api_views.MantaTypeAdminWordExportAPIView.as_view()),
    path("admin/mantatype/words/import/", api_views.MantaTypeAdminWordImportAPIView.as_view(), name="admin-mantatype-words-import"),
    path("admin/mantatype/words/import", api_views.MantaTypeAdminWordImportAPIView.as_view()),
    path("admin/mantatype/reset-leaderboard/", api_views.MantaTypeAdminResetLeaderboardAPIView.as_view(), name="admin-mantatype-reset-leaderboard"),
    path("admin/mantatype/reset-leaderboard", api_views.MantaTypeAdminResetLeaderboardAPIView.as_view()),

    # 📝 Tugas Isian (Open Assignment) Endpoints
    path("student/open-assignment/submit/", api_views.StudentOpenAssignmentSubmitAPIView.as_view(), name="student-open-assignment-submit"),
    path("teacher/course/<course_id>/open-assignments/", api_views.CourseOpenAssignmentSubmissionsAPIView.as_view(), name="course-open-assignments"),
    path("teacher/course/<course_id>/open-assignments/export/", api_views.CourseOpenAssignmentExportExcelAPIView.as_view(), name="course-open-assignments-export"),
]

