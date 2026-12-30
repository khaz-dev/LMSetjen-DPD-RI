from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    CorpuMyRolesAPIView,
    CorpuLookupOptionsAPIView,
    CorpuRoleAssignmentViewSet,
    CompetencyDictionaryViewSet,
    JobRumpunViewSet,
    JobCompetencyStandardViewSet,
    UnitIKUViewSet,
    HCDPPeriodViewSet,
    StrategicMandateViewSet,
    HCDPCompetencyNeedViewSet,
    HCDPLearningProgramViewSet,
    IDPPeriodViewSet,
    EmployeeIDPMyWorkspaceAPIView,
    EmployeeIDPViewSet,
    IDPPlanItemViewSet,
    SupervisorIDPViewSet,
    EmployeeIDPExportAndSKPAPIView,
    IDPTriwulanEvaluationViewSet,
    IDPVerificationViewSet,
    HCDPEvaluationViewSet,
    ReentryDisseminationPlanViewSet,
    UnitRAPAPIView,
    CorpuExecutiveAnalyticsAPIView,
    CorpuMaturityAssessmentAPIView,
    CorpuKMBridgeAPIView,
    CorpuLearningCalendarAPIView,
    CorpuMandatoryCurriculumViewSet,
    CorpuCourseGapBacklogAPIView,
)

router = DefaultRouter()
router.register(r'governance/roles', CorpuRoleAssignmentViewSet, basename='corpu-roles')
router.register(r'master/competencies', CompetencyDictionaryViewSet, basename='corpu-competencies')
router.register(r'master/rumpuns', JobRumpunViewSet, basename='corpu-rumpuns')
router.register(r'master/job-standards', JobCompetencyStandardViewSet, basename='corpu-job-standards')
router.register(r'master/ikus', UnitIKUViewSet, basename='corpu-ikus')
router.register(r'hcdp/periods', HCDPPeriodViewSet, basename='corpu-hcdp-periods')
router.register(r'hcdp/mandates', StrategicMandateViewSet, basename='corpu-hcdp-mandates')
router.register(r'hcdp/competency-needs', HCDPCompetencyNeedViewSet, basename='corpu-hcdp-needs')
router.register(r'hcdp/programs', HCDPLearningProgramViewSet, basename='corpu-hcdp-programs')
router.register(r'idp/periods', IDPPeriodViewSet, basename='corpu-idp-periods')
router.register(r'idp/documents', EmployeeIDPViewSet, basename='corpu-idp-documents')
router.register(r'idp/plan-items', IDPPlanItemViewSet, basename='corpu-idp-plan-items')
router.register(r'idp/supervisor', SupervisorIDPViewSet, basename='corpu-idp-supervisor')
router.register(r'idp/quarterly-evaluations', IDPTriwulanEvaluationViewSet, basename='corpu-idp-quarterly-eval')
router.register(r'idp/verification', IDPVerificationViewSet, basename='corpu-idp-verification')
router.register(r'hcdp/evaluations', HCDPEvaluationViewSet, basename='corpu-hcdp-evaluations')
router.register(r'hcdp/reentry-plans', ReentryDisseminationPlanViewSet, basename='corpu-hcdp-reentry-plans')
router.register(r'hcdp/mandatory-curriculums', CorpuMandatoryCurriculumViewSet, basename='corpu-mandatory-curriculums')

urlpatterns = [
    path('my-roles/', CorpuMyRolesAPIView.as_view(), name='corpu-my-roles'),
    path('lookup-options/', CorpuLookupOptionsAPIView.as_view(), name='corpu-lookup-options'),
    path('idp/my-workspace/', EmployeeIDPMyWorkspaceAPIView.as_view(), name='corpu-idp-my-workspace'),
    path('idp/documents/<int:pk>/skp-export/', EmployeeIDPExportAndSKPAPIView.as_view(), name='corpu-idp-skp-export'),
    path('rap/unit-summary/', UnitRAPAPIView.as_view(), name='corpu-rap-unit-summary'),
    path('executive-analytics/', CorpuExecutiveAnalyticsAPIView.as_view(), name='corpu-executive-analytics'),
    path('maturity-assessment/', CorpuMaturityAssessmentAPIView.as_view(), name='corpu-maturity-assessment'),
    path('km-bridge/knowledge-assets/', CorpuKMBridgeAPIView.as_view(), name='corpu-km-bridge'),
    path('learning-calendar/', CorpuLearningCalendarAPIView.as_view(), name='corpu-learning-calendar'),
    path('course-gaps/', CorpuCourseGapBacklogAPIView.as_view(), name='corpu-course-gaps'),
    path('', include(router.urls)),
]
