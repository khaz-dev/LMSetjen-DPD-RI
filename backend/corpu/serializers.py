from rest_framework import serializers
from django.db.models import Q
from django.contrib.auth import get_user_model
from userauths.models import OrganizationUnit, Position
from api.models import Course, ForumTopic
from .models import (
    CorpuRoleAssignment,
    CompetencyDictionary,
    JobRumpun,
    JobCompetencyStandard,
    UnitIKU,
    HCDPPeriod,
    StrategicMandate,
    HCDPCompetencyNeed,
    HCDPLearningProgram,
    IDPPeriod,
    EmployeeIDP,
    IDPPlanItem,
    IDPPerformanceDialog,
    IDPTriwulanEvaluation,
    HCDPEvaluation,
    ReentryDisseminationPlan,
    CorpuMandatoryCurriculum,
)

User = get_user_model()


class CorpuUserSummarySerializer(serializers.ModelSerializer):
    unor_nama = serializers.SerializerMethodField()
    jabatan = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ('id', 'username', 'email', 'full_name', 'nip', 'golongan', 'jenis_jabatan', 'unor_nama', 'jabatan')

    def get_unor_nama(self, obj):
        profile = getattr(obj, 'profile', None)
        if not profile:
            return ''
        if profile.organization_unit:
            return profile.organization_unit.name
        return profile.unor_nama or ''

    def get_jabatan(self, obj):
        profile = getattr(obj, 'profile', None)
        if not profile:
            return ''
        if profile.position:
            return profile.position.name
        return profile.asn_jenjang_jabatan or ''


class OrganizationUnitSimpleSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrganizationUnit
        fields = ('id', 'external_id', 'name')


class PositionSimpleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Position
        fields = ('id', 'external_id', 'name')


class CorpuRoleAssignmentSerializer(serializers.ModelSerializer):
    user_detail = CorpuUserSummarySerializer(source='user', read_only=True)
    organization_unit_name = serializers.CharField(source='organization_unit.name', read_only=True, default='')
    role_type_display = serializers.CharField(source='get_role_type_display', read_only=True)
    assigned_by_name = serializers.CharField(source='assigned_by.full_name', read_only=True, default='')
    rumpun_code = serializers.CharField(source='rumpun.code', read_only=True, default='')

    class Meta:
        model = CorpuRoleAssignment
        fields = (
            'id',
            'user',
            'user_detail',
            'role_type',
            'role_type_display',
            'organization_unit',
            'organization_unit_name',
            'expertise_field',
            'rumpun',
            'rumpun_code',
            'is_chief',
            'is_active',
            'sk_number',
            'assigned_by',
            'assigned_by_name',
            'notes',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('assigned_by', 'created_at', 'updated_at')


class JobRumpunSerializer(serializers.ModelSerializer):
    jobs_count = serializers.SerializerMethodField()
    kk_count = serializers.SerializerMethodField()
    competencies_count = serializers.SerializerMethodField()

    class Meta:
        model = JobRumpun
        fields = (
            'id',
            'code',
            'name',
            'description',
            'display_order',
            'is_active',
            'jobs_count',
            'kk_count',
            'competencies_count',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('created_at', 'updated_at')

    def get_jobs_count(self, obj):
        return JobCompetencyStandard.objects.filter(
            Q(rumpun=obj) | Q(rumpun__isnull=True, job_group__iexact=obj.name)
        ).count()

    def get_kk_count(self, obj):
        return CorpuRoleAssignment.objects.filter(role_type='KELOMPOK_KEAHLIAN').filter(
            Q(rumpun=obj) | Q(rumpun__isnull=True, expertise_field__iexact=obj.name)
        ).count()

    def get_competencies_count(self, obj):
        return CompetencyDictionary.objects.filter(target_rumpuns=obj).count()


class CompetencyDictionarySerializer(serializers.ModelSerializer):
    category_display = serializers.CharField(source='get_category_display', read_only=True)
    organization_unit_name = serializers.CharField(source='organization_unit.name', read_only=True, default='')
    target_position_display = serializers.SerializerMethodField()
    target_scope_display = serializers.CharField(source='get_target_scope_display', read_only=True)
    target_rumpun_names = serializers.SerializerMethodField()
    target_rumpun_codes = serializers.SerializerMethodField()
    target_job_standard_titles = serializers.SerializerMethodField()

    class Meta:
        model = CompetencyDictionary
        fields = (
            'id',
            'code',
            'name',
            'category',
            'category_display',
            'description',
            'target_position',
            'target_position_name',
            'target_position_display',
            'target_scope',
            'target_scope_display',
            'target_rumpuns',
            'target_rumpun_names',
            'target_rumpun_codes',
            'target_job_standards',
            'target_job_standard_titles',
            'organization_unit',
            'organization_unit_name',
            'min_level',
            'max_level',
            'indicators',
            'is_critical_col',
            'is_active',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('created_at', 'updated_at')
        extra_kwargs = {
            'target_rumpuns': {'required': False},
            'target_job_standards': {'required': False},
        }

    def get_target_position_display(self, obj):
        if obj.target_position:
            return obj.target_position.name
        if obj.target_position_name:
            return obj.target_position_name
        names = [r.name for r in obj.target_rumpuns.all()] + [j.job_title for j in obj.target_job_standards.all()]
        return '; '.join(names)

    def get_target_rumpun_names(self, obj):
        return [r.name for r in obj.target_rumpuns.all()]

    def get_target_rumpun_codes(self, obj):
        return [r.code for r in obj.target_rumpuns.all()]

    def get_target_job_standard_titles(self, obj):
        return [j.job_title for j in obj.target_job_standards.all()]


class UnitIKUSerializer(serializers.ModelSerializer):
    level_display = serializers.CharField(source='get_level_display', read_only=True)
    organization_unit_name = serializers.SerializerMethodField()
    parent_iku_code = serializers.CharField(source='parent_iku.code', read_only=True, default='')

    class Meta:
        model = UnitIKU
        fields = (
            'id',
            'year',
            'code',
            'level',
            'level_display',
            'organization_unit',
            'organization_unit_name',
            'unit_name_text',
            'title',
            'indicator_name',
            'target_value',
            'parent_iku',
            'parent_iku_code',
            'is_active',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('created_at', 'updated_at')

    def get_organization_unit_name(self, obj):
        if obj.organization_unit:
            return obj.organization_unit.name
        return obj.unit_name_text or 'Instansi (Setjen DPD RI)'

    def validate(self, attrs):
        level = attrs.get('level', getattr(self.instance, 'level', 'KEGIATAN'))
        org_unit = attrs.get('organization_unit', getattr(self.instance, 'organization_unit', None))
        parent_iku = attrs.get('parent_iku', getattr(self.instance, 'parent_iku', None))

        if self.instance and parent_iku and parent_iku.id == self.instance.id:
            raise serializers.ValidationError({'parent_iku': 'IKU tidak boleh menjadi induk bagi dirinya sendiri.'})

        if not org_unit:
            raise serializers.ValidationError({'organization_unit': 'Unit Organisasi wajib diisi.'})

        if level == 'STRATEGIS':
            attrs['parent_iku'] = None
        elif level == 'PROGRAM':
            if not parent_iku:
                raise serializers.ValidationError({'parent_iku': 'Induk / Cascading IKU (Sasaran Strategis) wajib dipilih untuk Sasaran Program.'})
            if parent_iku.level != 'STRATEGIS':
                raise serializers.ValidationError({'parent_iku': 'Induk Sasaran Program harus bertingkat Sasaran Strategis Instansi (STRATEGIS).'})
        elif level == 'KEGIATAN':
            if not parent_iku:
                raise serializers.ValidationError({'parent_iku': 'Induk / Cascading IKU (Sasaran Program) wajib dipilih untuk Sasaran Kegiatan / IKU Unit Kerja.'})
            if parent_iku.level != 'PROGRAM':
                raise serializers.ValidationError({'parent_iku': 'Induk Sasaran Kegiatan / IKU Unit Kerja harus bertingkat Sasaran Program (PROGRAM).'})

        return attrs


class CourseSimpleSerializer(serializers.ModelSerializer):
    class Meta:
        model = Course
        fields = ('id', 'title', 'slug', 'total_jam_pelatihan', 'platform_status')


class ForumTopicSimpleSerializer(serializers.ModelSerializer):
    category_name = serializers.CharField(source='category.name', read_only=True, default='')

    class Meta:
        model = ForumTopic
        fields = ('id', 'topic_id', 'title', 'category_name', 'visibility')


class HCDPLearningProgramSerializer(serializers.ModelSerializer):
    method_display = serializers.CharField(source='get_method_display', read_only=True)
    pathway_display = serializers.CharField(source='get_pathway_display', read_only=True)
    execution_level_display = serializers.CharField(source='get_execution_level_display', read_only=True)
    linked_course_title = serializers.CharField(source='linked_course.title', read_only=True, default='')
    linked_course_jp = serializers.IntegerField(source='linked_course.total_jam_pelatihan', read_only=True, default=0)
    linked_forum_topic_title = serializers.CharField(source='linked_forum_topic.title', read_only=True, default='')
    competency_name = serializers.CharField(source='competency_need.competency_name', read_only=True)
    competency_type = serializers.CharField(source='competency_need.competency_type', read_only=True)
    mandate_title = serializers.CharField(source='competency_need.mandate.mandate_title', read_only=True)

    class Meta:
        model = HCDPLearningProgram
        fields = (
            'id',
            'competency_need',
            'competency_name',
            'competency_type',
            'mandate_title',
            'learning_objective',
            'target_participants',
            'method',
            'method_display',
            'pathway',
            'pathway_display',
            'content_provider',
            'linked_course',
            'linked_course_title',
            'linked_course_jp',
            'linked_forum_topic',
            'linked_forum_topic_title',
            'execution_level',
            'execution_level_display',
            'yearly_targets',
            'planned_quarter',
            'schedule_notes',
            'estimated_budget',
            'is_verified_clo',
            'is_approved_ppk',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('created_at', 'updated_at')


class CorpuMandatoryCurriculumSerializer(serializers.ModelSerializer):
    courses_detail = serializers.SerializerMethodField()

    class Meta:
        model = CorpuMandatoryCurriculum
        fields = (
            'id',
            'code',
            'title',
            'audience',
            'target_jp',
            'description',
            'courses',
            'courses_detail',
            'display_order',
            'is_active',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('created_at', 'updated_at')

    def get_courses_detail(self, obj):
        return [
            {
                'id': c.id,
                'slug': c.slug,
                'title': c.title,
                'jp': int(getattr(c, 'total_jam_pelatihan', 0) or 4),
            }
            for c in obj.courses.all()
        ]


class HCDPCompetencyNeedSerializer(serializers.ModelSerializer):
    competency_type_display = serializers.CharField(source='get_competency_type_display', read_only=True)
    development_aspect_display = serializers.CharField(source='get_development_aspect_display', read_only=True)
    recommended_method_display = serializers.CharField(source='get_recommended_method_display', read_only=True)
    competency_code = serializers.CharField(source='competency.code', read_only=True, default='')
    mandate_title = serializers.CharField(source='mandate.mandate_title', read_only=True)
    learning_programs = HCDPLearningProgramSerializer(many=True, read_only=True)

    class Meta:
        model = HCDPCompetencyNeed
        fields = (
            'id',
            'mandate',
            'mandate_title',
            'competency',
            'competency_code',
            'competency_name',
            'competency_type',
            'competency_type_display',
            'target_participants',
            'gap_description',
            'development_aspect',
            'development_aspect_display',
            'recommended_method',
            'recommended_method_display',
            'learning_programs',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('created_at', 'updated_at')


class StrategicMandateSerializer(serializers.ModelSerializer):
    scope_display = serializers.CharField(source='get_scope_display', read_only=True)
    responsible_unit_name = serializers.CharField(source='responsible_unit.name', read_only=True, default='Instansi (Setjen DPD RI)')
    iku_code = serializers.CharField(source='iku.code', read_only=True, default='')
    competency_needs = HCDPCompetencyNeedSerializer(many=True, read_only=True)

    class Meta:
        model = StrategicMandate
        fields = (
            'id',
            'hcdp_period',
            'iku',
            'iku_code',
            'mandate_title',
            'scope',
            'scope_display',
            'responsible_unit',
            'responsible_unit_name',
            'learning_problem',
            'non_learning_problem',
            'is_center_of_excellence',
            'competency_needs',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('created_at', 'updated_at')


class HCDPPeriodSerializer(serializers.ModelSerializer):
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    approved_by_name = serializers.CharField(source='approved_by.full_name', read_only=True, default='')
    mandates_count = serializers.IntegerField(source='mandates.count', read_only=True)

    class Meta:
        model = HCDPPeriod
        fields = (
            'id',
            'title',
            'start_year',
            'end_year',
            'status',
            'status_display',
            'executive_summary',
            'sotk_notes',
            'redeployment_strategy',
            'approved_by',
            'approved_by_name',
            'approved_at',
            'sk_number',
            'mandates_count',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('approved_by', 'approved_at', 'created_at', 'updated_at')


class IDPPeriodSerializer(serializers.ModelSerializer):
    hcdp_period_title = serializers.CharField(source='hcdp_period.title', read_only=True, default='')
    hcdp_executive_summary = serializers.CharField(source='hcdp_period.executive_summary', read_only=True, default='')

    class Meta:
        model = IDPPeriod
        fields = (
            'id',
            'year',
            'title',
            'hcdp_period',
            'hcdp_period_title',
            'hcdp_executive_summary',
            'priority_direction',
            'submission_start',
            'submission_end',
            'is_active',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('created_at', 'updated_at')


class IDPPlanItemSerializer(serializers.ModelSerializer):
    competency_category_display = serializers.CharField(source='get_competency_category_display', read_only=True)
    method_display = serializers.CharField(source='get_method_display', read_only=True)
    pathway_display = serializers.CharField(source='get_pathway_display', read_only=True)
    proposed_level_display = serializers.CharField(source='get_proposed_level_display', read_only=True)
    linked_course_title = serializers.CharField(source='linked_course.title', read_only=True, default='')
    linked_course_slug = serializers.CharField(source='linked_course.slug', read_only=True, default='')
    linked_course_jp = serializers.IntegerField(source='linked_course.total_jam_pelatihan', read_only=True, default=0)
    linked_forum_topic_title = serializers.CharField(source='linked_forum_topic.title', read_only=True, default='')
    linked_forum_topic_slug = serializers.CharField(source='linked_forum_topic.topic_id', read_only=True, default='')
    competency_code = serializers.CharField(source='competency.code', read_only=True, default='')
    evidence_verified_by_name = serializers.CharField(source='evidence_verified_by.full_name', read_only=True, default='')

    class Meta:
        model = IDPPlanItem
        fields = (
            'id',
            'idp',
            'relevance_code',
            'learning_goal',
            'learning_output',
            'competency_category',
            'competency_category_display',
            'competency',
            'competency_code',
            'competency_description',
            'method',
            'method_display',
            'pathway',
            'pathway_display',
            'learning_source',
            'linked_course',
            'linked_course_title',
            'linked_course_slug',
            'linked_course_jp',
            'linked_forum_topic',
            'linked_forum_topic_title',
            'linked_forum_topic_slug',
            'hcdp_program',
            'planned_timeframe',
            'proposed_level',
            'proposed_level_display',
            'proposed_executor',
            'verified_method',
            'verified_level',
            'verified_executor',
            'priority',
            'is_verified',
            'target_jp',
            'realized_jp',
            'is_completed',
            'evidence_url',
            'evidence_file',
            'evidence_verified',
            'evidence_verified_by',
            'evidence_verified_by_name',
            'evidence_notes',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('evidence_verified_by', 'created_at', 'updated_at')


class IDPPerformanceDialogSerializer(serializers.ModelSerializer):
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True, default='')

    class Meta:
        model = IDPPerformanceDialog
        fields = (
            'id',
            'idp',
            'scheduled_at',
            'conducted_at',
            'supervisor_notes',
            'employee_notes',
            'agreed_summary',
            'created_by',
            'created_by_name',
            'created_at',
        )
        read_only_fields = ('created_by', 'created_at')


class EmployeeIDPSerializer(serializers.ModelSerializer):
    status_display = serializers.CharField(source='get_status_display', read_only=True)
    user_detail = CorpuUserSummarySerializer(source='user', read_only=True)
    supervisor_detail = CorpuUserSummarySerializer(source='supervisor', read_only=True)
    organization_unit_name = serializers.CharField(source='organization_unit.name', read_only=True, default='')
    period_detail = IDPPeriodSerializer(source='period', read_only=True)
    plan_items = IDPPlanItemSerializer(many=True, read_only=True)
    dialogs = IDPPerformanceDialogSerializer(many=True, read_only=True)
    quarterly_evaluations = serializers.SerializerMethodField()

    class Meta:
        model = EmployeeIDP
        fields = (
            'id',
            'period',
            'period_detail',
            'user',
            'user_detail',
            'supervisor',
            'supervisor_detail',
            'organization_unit',
            'organization_unit_name',
            'status',
            'status_display',
            'profile_snapshot',
            'has_org_direction',
            'analysis_1_1_org_learning',
            'analysis_1_2_hcdp_ref',
            'has_unit_iku',
            'analysis_2_1_strategic_goal',
            'analysis_2_2_program_goal',
            'analysis_2_3_activity_goal',
            'has_individual_perf',
            'analysis_3_1_current_skp',
            'analysis_3_2_last_eval',
            'has_competency_info',
            'analysis_4_1_simantap_snapshot',
            'analysis_4_2_self_assessment',
            'has_career_plan',
            'analysis_5_1_career_overview',
            'analysis_5_2_talent_info',
            'analysis_5_3_career_comp_need',
            'submitted_at',
            'supervisor_approved_at',
            'expert_group_verified_at',
            'clo_approved_at',
            'skp_expectation_notes',
            'plan_items',
            'dialogs',
            'quarterly_evaluations',
            'created_at',
            'updated_at',
        )
        read_only_fields = (
            'user',
            'submitted_at',
            'supervisor_approved_at',
            'expert_group_verified_at',
            'clo_approved_at',
            'created_at',
            'updated_at',
        )

    def get_quarterly_evaluations(self, obj):
        evals = obj.quarterly_evaluations.all().order_by('quarter')
        return IDPTriwulanEvaluationSerializer(evals, many=True).data


class IDPTriwulanEvaluationSerializer(serializers.ModelSerializer):
    quarter_display = serializers.CharField(source='get_quarter_display', read_only=True)

    class Meta:
        model = IDPTriwulanEvaluation
        fields = (
            'id',
            'idp',
            'quarter',
            'quarter_display',
            'plan_execution_alignment',
            'performance_benefit_notes',
            'follow_up_items',
            'supervisor_feedback',
            'kirkpatrick_l3_behavior_score',
            'kirkpatrick_l3_notes',
            'kirkpatrick_l4_impact_score',
            'kirkpatrick_l4_notes',
            'evaluated_at',
        )
        read_only_fields = ('evaluated_at',)


class HCDPEvaluationSerializer(serializers.ModelSerializer):
    program_title = serializers.CharField(source='hcdp_program.competency_need.competency_name', read_only=True)
    pathway_display = serializers.CharField(source='hcdp_program.get_pathway_display', read_only=True)
    evaluated_by_name = serializers.CharField(source='evaluated_by.full_name', read_only=True, default='')

    class Meta:
        model = HCDPEvaluation
        fields = (
            'id',
            'hcdp_program',
            'program_title',
            'pathway_display',
            'evaluation_year',
            'pathway_aligned',
            'schedule_and_quota_aligned',
            'budget_aligned',
            'realized_participants',
            'realized_budget',
            'objective_aligned',
            'participant_aligned',
            'method_aligned',
            'content_aligned',
            'org_target_description',
            'org_realization_description',
            'roti_or_cippo_notes',
            'follow_up_plan',
            'kirkpatrick_l1_score',
            'kirkpatrick_l2_score',
            'kirkpatrick_l3_behavior_score',
            'kirkpatrick_l3_behavior_notes',
            'kirkpatrick_l4_result_score',
            'kirkpatrick_l4_result_notes',
            'evaluated_by',
            'evaluated_by_name',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('evaluated_by', 'created_at', 'updated_at')


class ReentryDisseminationPlanSerializer(serializers.ModelSerializer):
    user_name = serializers.CharField(source='user.full_name', read_only=True, default='')
    user_nip = serializers.CharField(source='user.nip', read_only=True, default='')
    program_type_display = serializers.CharField(source='get_program_type_display', read_only=True)
    dissemination_type_display = serializers.CharField(source='get_dissemination_type_display', read_only=True)
    dissemination_status_display = serializers.CharField(source='get_dissemination_status_display', read_only=True)
    target_placement_unit_name = serializers.CharField(source='target_placement_unit.name', read_only=True, default='')
    forum_topic_title = serializers.CharField(source='linked_forum_topic.title', read_only=True, default='')
    created_by_name = serializers.CharField(source='created_by.full_name', read_only=True, default='')

    class Meta:
        model = ReentryDisseminationPlan
        fields = (
            'id',
            'hcdp_period',
            'user',
            'user_name',
            'user_nip',
            'program_type',
            'program_type_display',
            'institution_and_major',
            'completion_year',
            'target_placement_unit',
            'target_placement_unit_name',
            'target_role_or_position',
            'dissemination_type',
            'dissemination_type_display',
            'dissemination_topic',
            'dissemination_target_date',
            'dissemination_status',
            'dissemination_status_display',
            'linked_forum_topic',
            'forum_topic_title',
            'evidence_notes',
            'created_by',
            'created_by_name',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('created_by', 'created_at', 'updated_at')


class JobCompetencyStandardSerializer(serializers.ModelSerializer):
    rumpun_code = serializers.CharField(source='rumpun.code', read_only=True, default='')
    linked_competencies_count = serializers.SerializerMethodField()
    linked_competency_codes = serializers.SerializerMethodField()
    recommended_course_details = CourseSimpleSerializer(source='recommended_courses', many=True, read_only=True)

    class Meta:
        model = JobCompetencyStandard
        fields = (
            'id',
            'job_title',
            'normalized_title',
            'job_group',
            'rumpun',
            'rumpun_code',
            'job_code',
            'summary',
            'competency_levels',
            'required_trainings',
            'recommended_courses',
            'recommended_course_details',
            'linked_competencies_count',
            'linked_competency_codes',
            'source_regulation',
            'is_active',
            'created_at',
            'updated_at',
        )
        read_only_fields = ('normalized_title', 'created_at', 'updated_at')

    def get_linked_competencies_count(self, obj):
        return obj.competencies.count()

    def get_linked_competency_codes(self, obj):
        return [c.code for c in obj.competencies.all()]
