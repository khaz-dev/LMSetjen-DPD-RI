from django.contrib import admin
from .models import (
    CorpuRoleAssignment,
    CompetencyDictionary,
    JobCompetencyStandard,
    UnitIKU,
    HCDPPeriod,
    StrategicMandate,
    HCDPCompetencyNeed,
    HCDPLearningProgram,
    HCDPEvaluation,
    IDPPeriod,
    EmployeeIDP,
    IDPPlanItem,
    IDPPerformanceDialog,
    IDPTriwulanEvaluation,
)


@admin.register(CorpuRoleAssignment)
class CorpuRoleAssignmentAdmin(admin.ModelAdmin):
    list_display = ('user', 'role_type', 'organization_unit', 'is_chief', 'is_active', 'sk_number')
    list_filter = ('role_type', 'is_chief', 'is_active')
    search_fields = ('user__full_name', 'user__nip', 'user__email', 'expertise_field', 'sk_number')


@admin.register(CompetencyDictionary)
class CompetencyDictionaryAdmin(admin.ModelAdmin):
    list_display = ('code', 'name', 'category', 'target_position_name', 'min_level', 'is_critical_col', 'is_active')
    list_filter = ('category', 'is_critical_col', 'is_active')
    search_fields = ('code', 'name', 'target_position_name')


@admin.register(JobCompetencyStandard)
class JobCompetencyStandardAdmin(admin.ModelAdmin):
    list_display = ('job_title', 'job_group', 'job_code', 'source_regulation', 'is_active')
    list_filter = ('job_group', 'is_active')
    search_fields = ('job_title', 'job_code', 'summary')


@admin.register(UnitIKU)
class UnitIKUAdmin(admin.ModelAdmin):
    list_display = ('year', 'code', 'level', 'organization_unit', 'title', 'target_value', 'is_active')
    list_filter = ('year', 'level', 'is_active')
    search_fields = ('code', 'title', 'indicator_name', 'unit_name_text')


admin.site.register(HCDPPeriod)
admin.site.register(StrategicMandate)
admin.site.register(HCDPCompetencyNeed)
admin.site.register(HCDPLearningProgram)
admin.site.register(HCDPEvaluation)
admin.site.register(IDPPeriod)
admin.site.register(EmployeeIDP)
admin.site.register(IDPPlanItem)
admin.site.register(IDPPerformanceDialog)
admin.site.register(IDPTriwulanEvaluation)
