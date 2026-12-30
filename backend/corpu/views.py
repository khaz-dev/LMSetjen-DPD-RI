import csv
import io
from django.conf import settings
from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q, Avg, Count, Sum
from django.http import HttpResponse
from django.utils import timezone
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.pagination import PageNumberPagination
from rest_framework.parsers import MultiPartParser, FormParser, JSONParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.authentication import JWTAuthentication
import openpyxl

from userauths.models import OrganizationUnit, Position
from api.models import Course, KirkpatrickEvaluation, EnrolledCourse, Notification, ForumTopic, ActivityLog, Certificate, QuizAttempt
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
    HCDPEvaluation,
    IDPPeriod,
    EmployeeIDP,
    IDPPlanItem,
    IDPPerformanceDialog,
    IDPTriwulanEvaluation,
    ReentryDisseminationPlan,
    CorpuMandatoryCurriculum,
)
from .permissions import IsSuperAdminOrAdminForCorpu, IsHCDPManager, IsIDPVerifier, IsCorpuMember, IsKMBridgeAuthorized, is_super_admin_user
from .reminders import dispatch_idp_reminders
from .serializers import (
    CorpuRoleAssignmentSerializer,
    CorpuUserSummarySerializer,
    OrganizationUnitSimpleSerializer,
    PositionSimpleSerializer,
    CompetencyDictionarySerializer,
    JobRumpunSerializer,
    JobCompetencyStandardSerializer,
    UnitIKUSerializer,
    CourseSimpleSerializer,
    ForumTopicSimpleSerializer,
    HCDPPeriodSerializer,
    StrategicMandateSerializer,
    HCDPCompetencyNeedSerializer,
    HCDPLearningProgramSerializer,
    HCDPEvaluationSerializer,
    IDPPeriodSerializer,
    IDPPlanItemSerializer,
    IDPPerformanceDialogSerializer,
    IDPTriwulanEvaluationSerializer,
    EmployeeIDPSerializer,
    ReentryDisseminationPlanSerializer,
    CorpuMandatoryCurriculumSerializer,
)

User = get_user_model()


def _parse_bool(val, default=False):
    if isinstance(val, bool):
        return val
    if val is None:
        return default
    s = str(val).strip().lower()
    if s in ('1', 'true', 'ya', 'yes', 'y', 'aktif'):
        return True
    if s in ('0', 'false', 'tidak', 'no', 'n', 'nonaktif'):
        return False
    return default


def _read_tabular_upload(uploaded_file):
    """Membaca file .xlsx/.xls/.csv menjadi list of dict dengan header lowercase."""
    filename = (uploaded_file.name or '').lower()
    rows = []
    if filename.endswith('.csv'):
        raw = uploaded_file.read().decode('utf-8-sig', errors='replace')
        reader = csv.DictReader(io.StringIO(raw))
        for row in reader:
            rows.append({(k or '').strip().lower(): (v or '').strip() for k, v in row.items()})
        return rows

    if filename.endswith('.xlsx') or filename.endswith('.xlsm'):
        wb = openpyxl.load_workbook(uploaded_file, read_only=True, data_only=True)
        ws = wb.active
        iter_rows = ws.iter_rows(values_only=True)
        headers = next(iter_rows, None)
        if not headers:
            return []
        norm_headers = [str(h or '').strip().lower() for h in headers]
        for values in iter_rows:
            if not any(v is not None and str(v).strip() != '' for v in values):
                continue
            row_dict = {}
            for idx, h in enumerate(norm_headers):
                if h:
                    val = values[idx] if idx < len(values) else ''
                    row_dict[h] = '' if val is None else str(val).strip()
            rows.append(row_dict)
        return rows

    raise ValueError('Format file harus .xlsx atau .csv')


def _count_supervisor_pending_idps(user, period):
    """Hitung IDP bawahan yang menunggu Dialog Kinerja awal ATAU penilaian L3-L4 triwulanan atasan."""
    if not period:
        return 0
    base_qs = EmployeeIDP.objects.filter(period=period)
    if getattr(user, 'nip', None):
        base_qs = base_qs.filter(Q(supervisor=user) | Q(user__profile__atasan_nip=user.nip))
    else:
        base_qs = base_qs.filter(supervisor=user)
    return base_qs.filter(
        Q(status__in=('SUBMITTED_TO_SUPERVISOR', 'PERFORMANCE_DIALOG'))
        | Q(
            status='ACTIVE_SKP',
            quarterly_evaluations__isnull=False,
        ) & (
            Q(quarterly_evaluations__kirkpatrick_l3_behavior_score__isnull=True)
            | Q(quarterly_evaluations__kirkpatrick_l4_impact_score__isnull=True)
        )
    ).distinct().count()


class CorpuMyRolesAPIView(APIView):
    """Mengembalikan ringkasan peran ASN Corpu user yang sedang login."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        assignments = CorpuRoleAssignment.objects.filter(
            user=user,
            is_active=True,
        ).select_related('organization_unit')

        profile = getattr(user, 'profile', None)
        has_subordinates = bool(profile and getattr(profile, 'bawahan_langsung', None))
        if not has_subordinates and getattr(user, 'nip', None):
            has_subordinates = User.objects.filter(profile__atasan_nip=user.nip).exists()
        if not has_subordinates:
            has_subordinates = EmployeeIDP.objects.filter(supervisor=user).exists()

        from datetime import date
        current_year = date.today().year
        active_period = (
            IDPPeriod.objects.filter(is_active=True, year__gte=current_year).order_by('year').first()
            or IDPPeriod.objects.filter(is_active=True).order_by('-year').first()
        )
        is_internal = bool(getattr(user, 'is_internal', False) or getattr(user, 'user_type', '') == 'INTERNAL')
        own_idp = (
            EmployeeIDP.objects.filter(period=active_period, user=user).first()
            if (active_period and is_internal) else None
        )
        own_status = own_idp.status if own_idp else 'NONE'
        needs_own_idp = bool(is_internal and active_period and own_status in ('NONE', 'DRAFT', 'REVISION_REQUESTED'))
        needs_skp_activation = bool(is_internal and active_period and own_status == 'APPROVED_CLO')

        subordinate_pending_count = _count_supervisor_pending_idps(user, active_period)

        kk_pending_count = 0
        clo_pending_count = 0
        evidence_pending_count = 0
        if active_period and (is_super_admin_user(user) or assignments.exists()):
            verifier = IDPVerificationViewSet()
            scope = verifier._get_role_scope(user)
            skj_map = None
            if scope['can_verify_kk']:
                kk_qs = EmployeeIDP.objects.filter(
                    period=active_period,
                    status='VERIFIED_SUPERVISOR',
                ).select_related('user__profile__position', 'organization_unit')
                if not scope['is_super_admin'] and not scope['is_kk_chief'] and (scope['kk_expertise_fields'] or scope['kk_unit_ids']):
                    skj_map = verifier._build_skj_job_group_map()
                    allowed_fields = set(scope['kk_expertise_fields'] or [])
                    allowed_units = set(scope['kk_unit_ids'] or [])
                    kk_pending_count = sum(
                        1 for x in kk_qs
                        if verifier._resolve_idp_job_group(x, skj_map) in allowed_fields or x.organization_unit_id in allowed_units
                    )
                else:
                    kk_pending_count = kk_qs.count()
            if scope['can_approve_clo']:
                clo_pending_count = EmployeeIDP.objects.filter(
                    period=active_period,
                    status='VERIFIED_EXPERT_GROUP',
                ).count()
            if scope['can_verify_kk'] or scope['can_approve_clo']:
                ev_qs = IDPPlanItem.objects.filter(
                    idp__period=active_period,
                    idp__status='ACTIVE_SKP',
                    evidence_verified=False,
                ).filter(
                    (Q(evidence_file__isnull=False) & ~Q(evidence_file=''))
                    | (Q(evidence_url__isnull=False) & ~Q(evidence_url=''))
                ).select_related('idp__user__profile__position', 'idp__organization_unit')
                if not scope['is_super_admin'] and not scope['is_kk_chief'] and not scope['can_approve_clo'] and (scope['kk_expertise_fields'] or scope['kk_unit_ids']):
                    if skj_map is None:
                        skj_map = verifier._build_skj_job_group_map()
                    allowed_fields = set(scope['kk_expertise_fields'] or [])
                    allowed_units = set(scope['kk_unit_ids'] or [])
                    evidence_pending_count = len({
                        it.idp_id for it in ev_qs
                        if verifier._resolve_idp_job_group(it.idp, skj_map) in allowed_fields or it.idp.organization_unit_id in allowed_units
                    })
                else:
                    evidence_pending_count = ev_qs.values('idp_id').distinct().count()
        own_realized_jp = 0
        own_target_jp = 0
        if is_internal and active_period:
            cert_qs = Certificate.objects.filter(
                user=user,
                is_valid=True,
                date__year=active_period.year,
            ).exclude(integrity_status='rejected')
            cert_course_ids = set(cert_qs.values_list('course_id', flat=True))
            cert_jp = int(cert_qs.aggregate(s=Sum('course__total_jam_pelatihan'))['s'] or 0)
            rpl_jp = 0
            if own_idp:
                for it in own_idp.plan_items.all():
                    own_target_jp += int(it.target_jp or 0)
                    if it.evidence_verified and it.linked_course_id not in cert_course_ids:
                        rpl_jp += int(it.realized_jp or 0)
            own_realized_jp = cert_jp + rpl_jp

        corpu_verify_pending_count = kk_pending_count + clo_pending_count + evidence_pending_count

        # Hitung Program HCDP bertarget tahun evaluasi berjalan (current_year = 2026) yang belum dievaluasi pada Tahap 4 (Form 7-9)
        target_yr = active_period.year if active_period else current_year
        hcdp_eval_year = current_year
        role_codes_list = list(assignments.values_list('role_type', flat=True).distinct())
        is_hcdp_mgr = bool(
            is_super_admin_user(user)
            or any(r in ('PENGELOLA_HCDP', 'CLO', 'DEWAN_PENGARAH', 'PPK') for r in role_codes_list)
        )
        hcdp_eval_pending_count = 0
        if is_hcdp_mgr:
            hcdp_p = (
                HCDPPeriod.objects.filter(start_year__lte=hcdp_eval_year, end_year__gte=hcdp_eval_year).first()
                or HCDPPeriod.objects.order_by('-start_year').first()
            )
            if hcdp_p:
                eval_done_ids = set(
                    HCDPEvaluation.objects.filter(evaluation_year=hcdp_eval_year)
                    .values_list('hcdp_program_id', flat=True)
                )
                pending_hcdp_progs = [
                    p for p in HCDPLearningProgram.objects.filter(
                        competency_need__mandate__hcdp_period=hcdp_p
                    )
                    if int((p.yearly_targets or {}).get(str(hcdp_eval_year), 0) or 0) > 0 and p.id not in eval_done_ids
                ]
                hcdp_eval_pending_count = len(pending_hcdp_progs)

            # Notifikasi persisten Form 7-9 (tidak hilang sampai seluruh evaluasi tahun berjalan selesai)
            if any(r in ('PENGELOLA_HCDP', 'CLO') for r in role_codes_list) or is_super_admin_user(user):
                notif_prefix = f"Pengingat Evaluasi HCDP Form 7–9 ({hcdp_eval_year})"
                # Bersihkan notifikasi Form 7-9 tahun lain (mis. siklus IDP 2027) jika masih unread
                Notification.objects.filter(
                    user=user,
                    type='IDP_CORPU',
                    seen=False,
                    title__startswith="Pengingat Evaluasi HCDP Form 7–9 (",
                ).exclude(title__startswith=notif_prefix).update(seen=True)

                if hcdp_eval_pending_count > 0:
                    existing_unread = Notification.objects.filter(
                        user=user,
                        type='IDP_CORPU',
                        seen=False,
                        title__startswith=notif_prefix,
                    ).first()
                    desired_msg = (
                        f"Masih ada {hcdp_eval_pending_count} Program HCDP tahun {hcdp_eval_year} yang belum dievaluasi "
                        f"di Tahap 4 (Form 7–9). Lengkapi pada menu HCDP & Corpu → Tab HCDP Instansi."
                    )
                    if not existing_unread:
                        Notification.objects.create(
                            user=user,
                            type='IDP_CORPU',
                            title=notif_prefix,
                            message=desired_msg,
                            seen=False,
                        )
                    elif existing_unread.message != desired_msg:
                        existing_unread.message = desired_msg
                        existing_unread.save(update_fields=['message'])
                else:
                    Notification.objects.filter(
                        user=user,
                        type='IDP_CORPU',
                        seen=False,
                        title__startswith=notif_prefix,
                    ).update(seen=True)

        return Response({
            'is_super_admin': is_super_admin_user(user),
            'is_supervisor': has_subordinates,
            'roles': CorpuRoleAssignmentSerializer(assignments, many=True).data,
            'role_codes': role_codes_list,
            'idp_alerts': {
                'active_year': target_yr,
                'needs_own_idp': needs_own_idp,
                'needs_skp_activation': needs_skp_activation,
                'own_idp_status': own_status,
                'own_realized_jp': own_realized_jp,
                'own_target_jp': own_target_jp,
                'subordinate_pending_count': subordinate_pending_count,
                'kk_pending_count': kk_pending_count,
                'clo_pending_count': clo_pending_count,
                'evidence_pending_count': evidence_pending_count,
                'corpu_verify_pending_count': corpu_verify_pending_count,
                'hcdp_eval_pending_count': hcdp_eval_pending_count,
            },
        })


class CorpuLookupOptionsAPIView(APIView):
    """Opsi Pegawai Internal, Unit Organisasi, dan Jabatan untuk form Corpu (Admin & Pejabat Corpu)."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsCorpuMember]

    def get(self, request):
        q = (request.query_params.get('q') or '').strip()
        users_qs = User.objects.filter(
            Q(is_internal=True) | Q(user_type='INTERNAL')
        ).select_related('profile', 'profile__organization_unit', 'profile__position').order_by('full_name')
        if q:
            users_qs = users_qs.filter(
                Q(full_name__icontains=q) | Q(nip__icontains=q) | Q(email__icontains=q)
            )
        users_qs = users_qs[:50]

        units = OrganizationUnit.objects.all().order_by('name')
        positions = Position.objects.all().order_by('name')[:200]
        courses = _get_deduplicated_published_courses(limit=200)
        forum_topics = ForumTopic.objects.order_by('-id')[:100]
        _ensure_default_rumpuns()
        rumpun_names = set(
            JobRumpun.objects.filter(is_active=True).values_list('name', flat=True)
        )
        rumpun_names.update(
            JobCompetencyStandard.objects.filter(is_active=True)
            .exclude(job_group='')
            .values_list('job_group', flat=True)
        )
        job_groups = sorted(rumpun_names)
        job_titles = list(
            JobCompetencyStandard.objects.filter(is_active=True)
            .exclude(job_title='')
            .values_list('job_title', flat=True)
            .distinct()
            .order_by('job_title')
        )

        return Response({
            'users': CorpuUserSummarySerializer(users_qs, many=True).data,
            'organization_units': OrganizationUnitSimpleSerializer(units, many=True).data,
            'positions': PositionSimpleSerializer(positions, many=True).data,
            'courses': CourseSimpleSerializer(courses, many=True).data,
            'forum_topics': ForumTopicSimpleSerializer(forum_topics, many=True).data,
            'job_groups': job_groups,
            'job_titles': job_titles,
        })


class CorpuPageNumberPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = 'page_size'
    max_page_size = 200


OFFICIAL_DEFAULT_RUMPUNS = (
    ('RMP-01', 'Rumpun 1 — Legislasi, Kebijakan, & Aspirasi Daerah (T.01)', 'Jabatan fungsional dan pelaksana pendukung fungsi legislasi, analisis kebijakan, dan aspirasi daerah.', 1),
    ('RMP-02', 'Rumpun 2 — Persidangan & Risalah Legislatif (T.02)', 'Pengelola persidangan, perisalah legislatif, dan dukungan teknis AKD.', 2),
    ('RMP-03', 'Rumpun 3 — Perancangan & Layanan Hukum (T.03)', 'Perancang peraturan perundang-undangan, analis hukum, dan layanan produk hukum.', 3),
    ('RMP-04', 'Rumpun 4 — TIK, Data, Humas, & Keprotokolan (T.04)', 'Pranata komputer, pengelola data/sistem informasi, pranata humas, pustakawan, dan keprotokolan.', 4),
    ('RMP-05', 'Rumpun 5 — SDM, Arsip, Layanan Umum, & Kesehatan (T.05)', 'Analis SDM aparatur, asesor, arsiparis, tata usaha, layanan umum, dan kesehatan.', 5),
    ('RMP-06', 'Rumpun 6 — Perencanaan, Anggaran, PBJ, & Pengawasan (T.06)', 'Perencana, analis anggaran, pengelola keuangan/BMN, pengadaan barang/jasa, dan auditor/inspektorat.', 6),
    ('RMP-07', 'Rumpun 7 — Pimpinan & Manajerial (JPT / Administrator / Kepala Kantor)', 'Pejabat Pimpinan Tinggi, Administrator, Pengawas, dan Kepala Kantor Daerah.', 7),
)


def _resolve_rumpun_by_name(name):
    clean = (name or '').strip()
    if not clean:
        return None
    return JobRumpun.objects.filter(name__iexact=clean).first()


def _ensure_default_rumpuns():
    """Mengisi Master Rumpun secara idempoten dari 7 rumpun resmi + job_group valid di SKJ."""
    existing_names = {n.strip().lower() for n in JobRumpun.objects.values_list('name', flat=True)}
    existing_codes = {c.strip().upper() for c in JobRumpun.objects.values_list('code', flat=True)}
    if not existing_names:
        for code, name, desc, order in OFFICIAL_DEFAULT_RUMPUNS:
            JobRumpun.objects.get_or_create(
                code=code,
                defaults={'name': name, 'description': desc, 'display_order': order, 'is_active': True},
            )
            existing_names.add(name.lower())
            existing_codes.add(code.upper())

    extra_groups = (
        JobCompetencyStandard.objects.exclude(job_group='')
        .values_list('job_group', flat=True)
        .distinct()
    )
    next_idx = JobRumpun.objects.count() + 1
    for grp in extra_groups:
        g_clean = (grp or '').strip()
        if not g_clean or g_clean.lower() in existing_names:
            continue
        # Jangan pernah membuat rumpun pecahan 'Jabatan Administrasi <angka>'
        if re.match(r'^jabatan\s+administrasi\s+\d+$', g_clean, re.I):
            continue
        code = f'RMP-{next_idx:02d}'
        while code in existing_codes:
            next_idx += 1
            code = f'RMP-{next_idx:02d}'
        JobRumpun.objects.create(
            code=code,
            name=g_clean[:150],
            display_order=next_idx,
            is_active=True,
        )
        existing_names.add(g_clean.lower())
        existing_codes.add(code)
        next_idx += 1


class JobRumpunViewSet(viewsets.ModelViewSet):
    """CRUD Master Rumpun Jabatan dengan Cascade Rename ke JobCompetencyStandard & CorpuRoleAssignment."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsSuperAdminOrAdminForCorpu]
    serializer_class = JobRumpunSerializer
    pagination_class = None

    def get_queryset(self):
        _ensure_default_rumpuns()
        qs = JobRumpun.objects.all().order_by('display_order', 'code', 'name')
        is_active = self.request.query_params.get('is_active')
        if is_active in ('true', 'false'):
            qs = qs.filter(is_active=(is_active == 'true'))
        return qs

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        old_name = (instance.name or '').strip()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)

        with transaction.atomic():
            updated_obj = serializer.save()
            new_name = (updated_obj.name or '').strip()
            updated_jobs = 0
            updated_roles = 0
            updated_comps = 0
            if old_name and new_name and old_name != new_name:
                updated_jobs = JobCompetencyStandard.objects.filter(
                    Q(rumpun=updated_obj) | Q(job_group__iexact=old_name)
                ).update(job_group=new_name, rumpun=updated_obj)
                updated_roles = CorpuRoleAssignment.objects.filter(
                    Q(rumpun=updated_obj) | Q(expertise_field__iexact=old_name)
                ).update(expertise_field=new_name, rumpun=updated_obj)
                for comp in CompetencyDictionary.objects.filter(target_rumpuns=updated_obj):
                    if old_name.lower() in (comp.target_position_name or '').lower():
                        comp.target_position_name = comp.target_position_name.replace(old_name, new_name)[:200]
                        comp.save(update_fields=['target_position_name', 'updated_at'])
                        updated_comps += 1

        data = self.get_serializer(updated_obj).data
        data['cascade_updated_jobs'] = updated_jobs
        data['cascade_updated_roles'] = updated_roles
        data['cascade_updated_competencies'] = updated_comps
        return Response(data)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        jobs_cnt = JobCompetencyStandard.objects.filter(
            Q(rumpun=instance) | Q(rumpun__isnull=True, job_group__iexact=instance.name)
        ).count()
        kk_cnt = CorpuRoleAssignment.objects.filter(role_type='KELOMPOK_KEAHLIAN').filter(
            Q(rumpun=instance) | Q(rumpun__isnull=True, expertise_field__iexact=instance.name)
        ).count()
        if jobs_cnt > 0 or kk_cnt > 0:
            return Response(
                {
                    'detail': (
                        f"Rumpun '{instance.name}' masih digunakan oleh {jobs_cnt} jabatan SKJ "
                        f"dan {kk_cnt} penugasan Kelompok Keahlian. Pindahkan jabatan terlebih dahulu atau nonaktifkan rumpun."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        instance.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)


class JobCompetencyStandardViewSet(viewsets.ModelViewSet):
    """CRUD Master Rumpun Kepakaran & Standar Kompetensi Jabatan (Persesjen 5/2023)."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsSuperAdminOrAdminForCorpu]
    serializer_class = JobCompetencyStandardSerializer
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    pagination_class = CorpuPageNumberPagination

    def get_queryset(self):
        qs = JobCompetencyStandard.objects.select_related('rumpun').prefetch_related(
            'competencies',
            'recommended_courses',
        ).order_by('job_group', 'job_title')
        job_group = (self.request.query_params.get('job_group') or '').strip()
        if job_group:
            qs = qs.filter(job_group__iexact=job_group)
        q = (self.request.query_params.get('q') or '').strip()
        if q:
            qs = qs.filter(
                Q(job_title__icontains=q)
                | Q(job_group__icontains=q)
                | Q(job_code__icontains=q)
                | Q(summary__icontains=q)
            )
        return qs

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        summary = list(
            JobCompetencyStandard.objects.values('job_group')
            .annotate(total=Count('id'))
            .order_by('job_group')
        )
        total_all = JobCompetencyStandard.objects.count()
        if isinstance(response.data, dict):
            response.data['group_summary'] = summary
            response.data['total_all'] = total_all
        return response

    @staticmethod
    def _sync_job_indicator_relations(job_obj):
        """Menormalkan kode indikator SKJ, menyinkronkan M2M CompetencyDictionary, & menautkan kursus terkait."""
        rumpun_to_tcode = {
            'RMP-01': 'T.01',
            'RMP-02': 'T.02',
            'RMP-03': 'T.03',
            'RMP-04': 'T.04',
            'RMP-05': 'T.05',
            'RMP-06': 'T.06',
        }
        rumpun_code = job_obj.rumpun.code if job_obj.rumpun else ''
        fallback_tcode = rumpun_to_tcode.get(rumpun_code, 'T.05')
        comp_map = {c.code.upper(): c for c in CompetencyDictionary.objects.filter(is_active=True)}

        levels = list(job_obj.competency_levels or [])
        normalized_levels = []
        matched_comps = []
        seen_comp_ids = set()
        levels_changed = False

        for item in levels:
            if not isinstance(item, dict):
                continue
            raw_code = str(item.get('code') or '').strip().upper()
            code = fallback_tcode if raw_code == 'TEKNIS' else raw_code
            if code != raw_code:
                levels_changed = True
            comp_obj = comp_map.get(code)
            new_item = dict(item)
            if comp_obj:
                new_item['code'] = comp_obj.code
                if new_item.get('name') != comp_obj.name or new_item.get('category') != comp_obj.category:
                    new_item['name'] = comp_obj.name
                    new_item['category'] = comp_obj.category
                    levels_changed = True
                if comp_obj.id not in seen_comp_ids:
                    matched_comps.append(comp_obj)
                    seen_comp_ids.add(comp_obj.id)
            normalized_levels.append(new_item)

        if levels_changed:
            job_obj.competency_levels = normalized_levels
            job_obj.save(update_fields=['competency_levels', 'updated_at'])

        if matched_comps:
            job_obj.competencies.set(matched_comps)
            # Auto-link kursus wajib/rekomendasi jika belum ada recommended_courses
            if not job_obj.recommended_courses.exists():
                course_ids = list(
                    HCDPLearningProgram.objects.filter(
                        competency_need__competency__in=matched_comps,
                        linked_course__isnull=False,
                    ).values_list('linked_course_id', flat=True).distinct()[:10]
                )
                if course_ids:
                    job_obj.recommended_courses.set(course_ids)

    def _sync_job_rumpun(self, serializer):
        rumpun = serializer.validated_data.get('rumpun')
        job_group = serializer.validated_data.get('job_group')
        extra = {}
        if rumpun is not None:
            extra['job_group'] = rumpun.name[:150]
        elif job_group:
            resolved = _resolve_rumpun_by_name(job_group)
            if resolved:
                extra['rumpun'] = resolved
                extra['job_group'] = resolved.name[:150]
        job_obj = serializer.save(**extra)
        self._sync_job_indicator_relations(job_obj)
        return job_obj

    def perform_create(self, serializer):
        self._sync_job_rumpun(serializer)

    def perform_update(self, serializer):
        self._sync_job_rumpun(serializer)

    @action(detail=False, methods=['post'], url_path='bulk-reassign')
    def bulk_reassign(self, request):
        """Memindahkan beberapa jabatan SKJ sekaligus ke rumpun target."""
        job_ids = request.data.get('job_ids') or []
        job_group = (request.data.get('job_group') or '').strip()
        if not isinstance(job_ids, list) or not job_ids:
            return Response({'detail': 'Pilih minimal 1 jabatan untuk dipindahkan.'}, status=status.HTTP_400_BAD_REQUEST)
        if not job_group:
            return Response({'detail': 'Rumpun tujuan wajib diisi.'}, status=status.HTTP_400_BAD_REQUEST)

        target_rumpun = _resolve_rumpun_by_name(job_group)
        final_group = target_rumpun.name[:150] if target_rumpun else job_group[:150]
        with transaction.atomic():
            updated_count = JobCompetencyStandard.objects.filter(id__in=job_ids).update(
                job_group=final_group,
                rumpun=target_rumpun,
            )
        return Response({'updated_count': updated_count, 'job_group': final_group})

    @action(detail=False, methods=['get'], url_path='import-template')
    def import_template(self, request):
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = 'Master Jabatan SKJ'
        ws.append(['job_title', 'job_group', 'job_code', 'summary', 'source_regulation', 'is_active'])
        ws.append([
            'Analis Kebijakan Ahli Muda',
            'Rumpun 1 — Legislasi, Kebijakan, & Aspirasi Daerah (T.01)',
            'JF-AK-02',
            'Melaksanakan analisis dan perumusan kebijakan di bidang legislasi dan aspirasi daerah.',
            'Persesjen DPD RI No. 5 Tahun 2023',
            'YA',
        ])
        ws2 = wb.create_sheet(title='Detail 15 Indikator SKJ')
        ws2.append(['job_title', 'code', 'category', 'name', 'level'])
        ws2.append(['Analis Kebijakan Ahli Muda', 'M.01', 'MANAJERIAL', 'Integritas', 3])
        ws2.append(['Analis Kebijakan Ahli Muda', 'T.01', 'TEKNIS', 'Analisis Kebijakan, Legislasi, & Aspirasi Daerah', 4])
        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        response = HttpResponse(
            buf.getvalue(),
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        response['Content-Disposition'] = 'attachment; filename="template_master_jabatan_skj.xlsx"'
        return response

    @action(detail=False, methods=['post'], url_path='import-file')
    def import_file(self, request):
        uploaded = request.FILES.get('file')
        if not uploaded:
            return Response({'error': 'File Excel/CSV wajib diunggah.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            rows = _read_tabular_upload(uploaded)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        created_count = 0
        updated_count = 0
        errors = []
        for idx, row in enumerate(rows, start=2):
            title = (row.get('job_title') or '').strip()
            if not title:
                errors.append(f"Baris {idx}: kolom 'job_title' wajib diisi.")
                continue
            raw_group = (row.get('job_group') or '').strip()[:150]
            resolved_rumpun = _resolve_rumpun_by_name(raw_group)
            defaults = {
                'job_group': resolved_rumpun.name[:150] if resolved_rumpun else raw_group,
                'rumpun': resolved_rumpun,
                'job_code': (row.get('job_code') or '').strip()[:50],
                'summary': (row.get('summary') or '').strip(),
                'source_regulation': (row.get('source_regulation') or 'Persesjen DPD RI No. 5 Tahun 2023').strip()[:200],
                'is_active': _parse_bool(row.get('is_active'), True),
            }
            job_obj, created = JobCompetencyStandard.objects.update_or_create(
                job_title=title[:255],
                defaults=defaults,
            )
            self._sync_job_indicator_relations(job_obj)
            if created:
                created_count += 1
            else:
                updated_count += 1

        _ensure_default_rumpuns()

        indicators_updated_jobs = 0
        if (uploaded.name or '').lower().endswith('.xlsx'):
            try:
                uploaded.seek(0)
                wb_ind = openpyxl.load_workbook(uploaded, data_only=True)
                if 'Detail 15 Indikator SKJ' in wb_ind.sheetnames:
                    ws_ind = wb_ind['Detail 15 Indikator SKJ']
                    ind_rows = list(ws_ind.iter_rows(values_only=True))
                    if ind_rows:
                        ind_headers = [str(h or '').strip().lower() for h in ind_rows[0]]
                        grouped_inds = {}
                        for r in ind_rows[1:]:
                            if not any(r):
                                continue
                            rmap = {ind_headers[i]: (r[i] if i < len(r) else '') for i in range(len(ind_headers))}
                            j_title = str(rmap.get('job_title') or '').strip()
                            code = str(rmap.get('code') or '').strip()
                            if not j_title or not code:
                                continue
                            try:
                                lvl = max(1, min(5, int(rmap.get('level') or 1)))
                            except (TypeError, ValueError):
                                lvl = 1
                            norm_t = ' '.join(j_title.lower().split())
                            grouped_inds.setdefault(norm_t, []).append({
                                'code': code,
                                'category': str(rmap.get('category') or 'TEKNIS').strip().upper(),
                                'name': str(rmap.get('name') or code).strip(),
                                'level': lvl,
                            })
                        for norm_t, ind_list in grouped_inds.items():
                            std_obj = JobCompetencyStandard.objects.filter(normalized_title=norm_t).first()
                            if std_obj:
                                std_obj.competency_levels = ind_list
                                std_obj.save(update_fields=['competency_levels', 'updated_at'])
                                indicators_updated_jobs += 1
            except Exception:
                pass

        return Response({
            'created': created_count,
            'updated': updated_count,
            'indicators_updated_jobs': indicators_updated_jobs,
            'errors': errors,
            'total_processed': created_count + updated_count,
        })

    @action(detail=False, methods=['get'], url_path='export-excel')
    def export_excel(self, request):
        from openpyxl.styles import Alignment, Font, PatternFill
        from openpyxl.utils import get_column_letter

        qs = self.get_queryset()
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = 'Master Jabatan SKJ'

        headers = ['No', 'Nama Jabatan', 'Rumpun Kepakaran', 'Kode Jabatan', 'Jumlah Indikator SKJ', 'Ikhtisar Jabatan', 'Regulasi Sumber', 'Status']
        header_fill = PatternFill(start_color='1B365D', end_color='1B365D', fill_type='solid')
        header_font = Font(name='Calibri', size=10, bold=True, color='FFFFFF')
        for col_idx, h in enumerate(headers, start=1):
            c = ws.cell(row=1, column=col_idx, value=h)
            c.font = header_font
            c.fill = header_fill
            c.alignment = Alignment(horizontal='center', vertical='center')

        for idx, item in enumerate(qs, start=1):
            ws.append([
                idx,
                item.job_title,
                item.job_group or '-',
                item.job_code or '-',
                len(item.competency_levels or []),
                item.summary or '',
                item.source_regulation or '',
                'Aktif' if item.is_active else 'Nonaktif',
            ])

        for i, w in enumerate([6, 40, 48, 16, 20, 50, 28, 12], start=1):
            ws.column_dimensions[get_column_letter(i)].width = w

        # Sheet 2: Detail 15 Indikator SKJ per Jabatan
        ws2 = wb.create_sheet(title='Detail 15 Indikator SKJ')
        headers2 = ['job_title', 'code', 'category', 'name', 'level']
        for col_idx, h in enumerate(headers2, start=1):
            c = ws2.cell(row=1, column=col_idx, value=h)
            c.font = header_font
            c.fill = header_fill
            c.alignment = Alignment(horizontal='center', vertical='center')
        for item in qs:
            for ind in (item.competency_levels or []):
                ws2.append([
                    item.job_title,
                    ind.get('code', ''),
                    ind.get('category', ''),
                    ind.get('name', ''),
                    ind.get('level', 1),
                ])
        for i, w in enumerate([40, 12, 18, 48, 10], start=1):
            ws2.column_dimensions[get_column_letter(i)].width = w

        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        response = HttpResponse(
            buf.getvalue(),
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        response['Content-Disposition'] = 'attachment; filename="Master_Jabatan_SKJ_Rumpun.xlsx"'
        return response

    @staticmethod
    def _collect_unmapped_simantap_titles():
        from userauths.models import Profile

        mapped_norm = set(
            JobCompetencyStandard.objects.values_list('normalized_title', flat=True)
        )
        candidates = {}
        for name in Position.objects.exclude(name='').values_list('name', flat=True).distinct():
            clean = ' '.join((name or '').strip().split())
            norm = clean.lower()
            if clean and norm not in mapped_norm and norm not in candidates:
                candidates[norm] = clean
        for jenjang in (
            Profile.objects.filter(user__is_active=True)
            .exclude(asn_jenjang_jabatan__isnull=True)
            .exclude(asn_jenjang_jabatan='')
            .values_list('asn_jenjang_jabatan', flat=True)
            .distinct()
        ):
            clean = ' '.join((jenjang or '').strip().split())
            norm = clean.lower()
            if clean and norm not in mapped_norm and norm not in candidates:
                candidates[norm] = clean
        return sorted(candidates.values(), key=lambda x: x.lower())

    @action(detail=False, methods=['get'], url_path='unmapped-simantap')
    def unmapped_simantap(self, request):
        """Mengembalikan daftar jabatan dari SIMANTAP/Profil yang belum terpetakan di Master SKJ."""
        from corpu.management.commands.reorganize_skj_rumpun import classify_job_title_to_rumpun

        titles = self._collect_unmapped_simantap_titles()
        items = [
            {
                'job_title': t,
                'suggested_rumpun': classify_job_title_to_rumpun(t),
            }
            for t in titles[:100]
        ]
        return Response({'total_unmapped': len(titles), 'items': items})

    @action(detail=False, methods=['post'], url_path='auto-classify-administrasi')
    def auto_classify_administrasi(self, request):
        """Memetakan otomatis jabatan berlabel Jabatan Administrasi (RMP-08) ke RMP-01..RMP-07 berdasarkan kata kunci jabatan."""
        from corpu.management.commands.reorganize_skj_rumpun import classify_job_title_to_rumpun

        candidates = list(
            JobCompetencyStandard.objects.filter(
                Q(rumpun__code='RMP-08') | Q(job_group__iexact='Jabatan Administrasi') | Q(rumpun__isnull=True)
            )
        )
        rumpun_by_name = {r.name.strip().lower(): r for r in JobRumpun.objects.filter(is_active=True)}
        breakdown_map = {}
        updated_count = 0

        with transaction.atomic():
            for item in candidates:
                suggested_name = classify_job_title_to_rumpun(item.job_title)
                target_rumpun = rumpun_by_name.get((suggested_name or '').strip().lower())
                if not target_rumpun or target_rumpun.code == 'RMP-08':
                    continue
                if item.rumpun_id != target_rumpun.id or item.job_group != target_rumpun.name:
                    item.rumpun = target_rumpun
                    item.job_group = target_rumpun.name[:150]
                    item.save(update_fields=['rumpun', 'job_group', 'updated_at'])
                    updated_count += 1
                    key = target_rumpun.code
                    if key not in breakdown_map:
                        breakdown_map[key] = {'code': target_rumpun.code, 'name': target_rumpun.name, 'count': 0}
                    breakdown_map[key]['count'] += 1

        remaining = JobCompetencyStandard.objects.filter(
            Q(rumpun__code='RMP-08') | Q(job_group__iexact='Jabatan Administrasi')
        ).count()
        return Response({
            'total_scanned': len(candidates),
            'updated_count': updated_count,
            'remaining_in_rmp08': remaining,
            'breakdown': sorted(breakdown_map.values(), key=lambda x: x['code']),
        })

    @action(detail=False, methods=['post'], url_path='sync-from-simantap')
    def sync_from_simantap(self, request):
        """Memetakan otomatis jabatan baru SIMANTAP ke Master SKJ dengan 15 indikator standar."""
        from corpu.management.commands.reorganize_skj_rumpun import (
            _default_skj_levels_for,
            classify_job_title_to_rumpun,
        )

        requested_titles = request.data.get('job_titles')
        if isinstance(requested_titles, list) and requested_titles:
            titles = [' '.join(str(t).strip().split()) for t in requested_titles if str(t).strip()]
        else:
            titles = self._collect_unmapped_simantap_titles()

        created_count = 0
        with transaction.atomic():
            for title in titles:
                norm = title.lower()
                if JobCompetencyStandard.objects.filter(normalized_title=norm).exists():
                    continue
                rumpun = classify_job_title_to_rumpun(title)
                JobCompetencyStandard.objects.create(
                    job_title=title[:255],
                    job_group=rumpun[:150],
                    summary=f'Standar Kompetensi Jabatan {title} (sinkronisasi SIMANTAP).',
                    competency_levels=_default_skj_levels_for(title, rumpun),
                    source_regulation='Persesjen DPD RI No. 5 Tahun 2023 (Sync SIMANTAP)',
                    is_active=True,
                )
                created_count += 1
        _ensure_default_rumpuns()
        return Response({'created_count': created_count, 'total_checked': len(titles)})


class CorpuRoleAssignmentViewSet(viewsets.ModelViewSet):
    """CRUD Penugasan Peran ASN Corpu (Dewan Pengarah, PPK, CLO, Kelompok Keahlian)."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsSuperAdminOrAdminForCorpu]
    serializer_class = CorpuRoleAssignmentSerializer

    def get_queryset(self):
        qs = CorpuRoleAssignment.objects.select_related(
            'user',
            'user__profile',
            'user__profile__organization_unit',
            'user__profile__position',
            'organization_unit',
            'assigned_by',
        )
        role_type = self.request.query_params.get('role_type')
        if role_type:
            qs = qs.filter(role_type=role_type)
        is_active = self.request.query_params.get('is_active')
        if is_active in ('true', 'false'):
            qs = qs.filter(is_active=(is_active == 'true'))
        q = (self.request.query_params.get('q') or '').strip()
        if q:
            qs = qs.filter(
                Q(user__full_name__icontains=q)
                | Q(user__nip__icontains=q)
                | Q(expertise_field__icontains=q)
                | Q(organization_unit__name__icontains=q)
            )
        return qs

    def _sync_role_rumpun(self, serializer, **extra):
        rumpun = serializer.validated_data.get('rumpun')
        exp = serializer.validated_data.get('expertise_field')
        if rumpun is not None:
            extra['expertise_field'] = rumpun.name[:150]
        elif exp:
            resolved = _resolve_rumpun_by_name(exp)
            if resolved:
                extra['rumpun'] = resolved
                extra['expertise_field'] = resolved.name[:150]
        return serializer.save(**extra)

    def perform_create(self, serializer):
        self._sync_role_rumpun(serializer, assigned_by=self.request.user)

    def perform_update(self, serializer):
        self._sync_role_rumpun(serializer)


class CompetencyDictionaryViewSet(viewsets.ModelViewSet):
    """CRUD + Impor Excel/CSV Master Data Kamus Kompetensi (SKJ Teknis & Umum)."""
    authentication_classes = [JWTAuthentication]
    serializer_class = CompetencyDictionarySerializer
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    pagination_class = CorpuPageNumberPagination

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [IsCorpuMember()]
        return [IsSuperAdminOrAdminForCorpu()]

    def get_queryset(self):
        qs = CompetencyDictionary.objects.select_related('organization_unit', 'target_position').prefetch_related(
            'target_rumpuns', 'target_job_standards'
        )
        category = self.request.query_params.get('category')
        if category:
            qs = qs.filter(category=category)
        unit_id = self.request.query_params.get('organization_unit')
        if unit_id:
            qs = qs.filter(organization_unit_id=unit_id)
        is_col = self.request.query_params.get('is_critical_col')
        if is_col in ('true', 'false'):
            qs = qs.filter(is_critical_col=(is_col == 'true'))
        q = (self.request.query_params.get('q') or '').strip()
        if q:
            qs = qs.filter(
                Q(code__icontains=q)
                | Q(name__icontains=q)
                | Q(target_position_name__icontains=q)
                | Q(description__icontains=q)
            )
        return qs

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        if isinstance(response.data, dict):
            response.data['category_summary'] = list(
                CompetencyDictionary.objects.values('category')
                .annotate(total=Count('id'))
                .order_by('category')
            )
            response.data['col_count'] = CompetencyDictionary.objects.filter(is_critical_col=True).count()
            response.data['total_all'] = CompetencyDictionary.objects.count()
        return response

    @staticmethod
    def _sync_structured_targets(comp, has_explicit_rumpuns=False, has_explicit_jobs=False):
        txt = (comp.target_position_name or '').strip()
        txt_lower = txt.lower()
        new_scope = 'BY_RUMPUN_JABATAN'

        if 'seluruh asn' in txt_lower or 'seluruh jabatan asn' in txt_lower:
            new_scope = 'ALL_ASN'
        elif 'pejabat pengawas' in txt_lower or 'talent pool' in txt_lower:
            new_scope = 'MANAJERIAL_LEADERS'
            if not has_explicit_rumpuns:
                rmp_07 = list(JobRumpun.objects.filter(code='RMP-07', is_active=True))
                if rmp_07:
                    comp.target_rumpuns.set(rmp_07)
        else:
            if not has_explicit_rumpuns and txt:
                matched_rumpuns = [
                    r for r in JobRumpun.objects.filter(is_active=True)
                    if r.name.lower() in txt_lower
                ]
                if matched_rumpuns:
                    comp.target_rumpuns.set(matched_rumpuns)
            if not has_explicit_jobs and txt:
                matched_jobs = [
                    j for j in JobCompetencyStandard.objects.filter(is_active=True)
                    if j.job_title.lower() in txt_lower
                ]
                if matched_jobs:
                    comp.target_job_standards.set(matched_jobs)

        update_fields = []
        if comp.target_scope != new_scope:
            comp.target_scope = new_scope
            update_fields.append('target_scope')
        if not txt and (comp.target_rumpuns.exists() or comp.target_job_standards.exists()):
            combined = [r.name for r in comp.target_rumpuns.all()] + [j.job_title for j in comp.target_job_standards.all()]
            comp.target_position_name = '; '.join(combined)[:200]
            update_fields.append('target_position_name')
        if update_fields:
            comp.save(update_fields=update_fields + ['updated_at'])

    def perform_create(self, serializer):
        comp = serializer.save(created_by=self.request.user)
        self._sync_structured_targets(
            comp,
            has_explicit_rumpuns='target_rumpuns' in self.request.data,
            has_explicit_jobs='target_job_standards' in self.request.data,
        )

    def perform_update(self, serializer):
        comp = serializer.save()
        self._sync_structured_targets(
            comp,
            has_explicit_rumpuns='target_rumpuns' in self.request.data,
            has_explicit_jobs='target_job_standards' in self.request.data,
        )

    @action(detail=False, methods=['get'], url_path='import-template')
    def import_template(self, request):
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = 'Kamus Kompetensi'
        headers = [
            'code',
            'name',
            'category',
            'target_position_name',
            'min_level',
            'max_level',
            'is_critical_col',
            'description',
            'indicators',
        ]
        ws.append(headers)
        ws.append([
            'TEK-LEG-01',
            'Perancangan Peraturan Perundang-undangan (Legal Drafting)',
            'TEKNIS',
            'Perancang Peraturan Perundang-undangan Ahli Muda',
            3,
            5,
            'YA',
            'Kemampuan menyusun draf RUU, naskah akademik, dan harmonisasi regulasi DPD RI.',
            'Mampu menyusun naskah akademik dan rancangan pasal secara sistematis.',
        ])
        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        response = HttpResponse(
            buf.getvalue(),
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        response['Content-Disposition'] = 'attachment; filename="template_kamus_kompetensi.xlsx"'
        return response

    @action(detail=False, methods=['post'], url_path='import-file')
    def import_file(self, request):
        uploaded = request.FILES.get('file')
        if not uploaded:
            return Response({'error': 'File Excel/CSV wajib diunggah.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            rows = _read_tabular_upload(uploaded)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        created_count = 0
        updated_count = 0
        errors = []

        valid_categories = {'MANAJERIAL', 'SOSIO_KULTURAL', 'TEKNIS', 'CORE', 'GENERIC'}
        for idx, row in enumerate(rows, start=2):
            code = row.get('code', '').strip()
            name = row.get('name', '').strip()
            if not code or not name:
                errors.append(f"Baris {idx}: kolom 'code' dan 'name' wajib diisi.")
                continue

            cat = (row.get('category') or 'TEKNIS').strip().upper()
            if cat not in valid_categories:
                cat = 'TEKNIS'

            try:
                min_lvl = int(row.get('min_level') or 1)
                max_lvl = int(row.get('max_level') or 5)
            except ValueError:
                min_lvl, max_lvl = 1, 5

            defaults = {
                'name': name,
                'category': cat,
                'target_position_name': row.get('target_position_name', ''),
                'min_level': max(1, min(5, min_lvl)),
                'max_level': max(1, min(5, max_lvl)),
                'is_critical_col': _parse_bool(row.get('is_critical_col'), False),
                'description': row.get('description', ''),
                'indicators': row.get('indicators', ''),
                'is_active': True,
                'created_by': request.user,
            }
            _, created = CompetencyDictionary.objects.update_or_create(code=code, defaults=defaults)
            if created:
                created_count += 1
            else:
                updated_count += 1

        return Response({
            'created': created_count,
            'updated': updated_count,
            'errors': errors,
            'total_processed': created_count + updated_count,
        })


# ==============================================================================
# FASE 2: HCDP TINGKAT INSTANSI (KEPKA LAN NOMOR 604/K.1/HKM.02.2/2025)
# ==============================================================================

SE_LAN_9_2025_TARGETS = (
    {
        'key': 'LITERASI_DIGITAL',
        'title': 'Literasi Digital',
        'target_pct': 50,
        'competency_codes': ('GEN-DIG-01', 'GEN-DIG-02', 'GEN-SIS-01'),
        'keywords': ('literasi digital', 'digital mindset', 'sistem informasi internal', 'e-office', 'keamanan informasi', 'spbe'),
    },
    {
        'key': 'ADAPTASI_INOVASI',
        'title': 'Adaptasi dan Inovasi',
        'target_pct': 6,
        'competency_codes': ('GEN-INO-01',),
        'keywords': ('adaptasi', 'inovasi', 'design thinking'),
    },
    {
        'key': 'RAMAH_LINGKUNGAN',
        'title': 'Praktik Ramah Lingkungan',
        'target_pct': 6,
        'competency_codes': ('GEN-ENV-01',),
        'keywords': ('ramah lingkungan', 'green practice', 'paperless', 'keberlanjutan'),
    },
    {
        'key': 'LAYANAN_UNGGUL',
        'title': 'Layanan Unggul (Prima)',
        'target_pct': 50,
        'competency_codes': ('GEN-LAY-01',),
        'keywords': ('layanan unggul', 'pelayanan prima'),
    },
    {
        'key': 'ANTI_KORUPSI',
        'title': 'Anti Korupsi',
        'target_pct': 50,
        'competency_codes': ('GEN-AKR-01',),
        'keywords': ('anti korupsi', 'antikorupsi', 'gratifikasi', 'berintegritas'),
    },
)


def _build_se_lan_9_2025_monitoring(all_programs, active_plan_items):
    """Menghitung capaian target kompetensi generik nasional sesuai SE Kepala LAN No. 9/K.1/HKM.02.2/2025."""
    from api.models import Certificate

    internal_users_rows = list(
        User.objects.filter(
            Q(is_internal=True) | Q(user_type='INTERNAL'),
            is_active=True,
        ).values('id', 'profile__organization_unit_id', 'profile__organization_unit__name')
    )
    total_asn = len(internal_users_rows)
    user_unit_map = {}
    unit_totals = {}
    for row in internal_users_rows:
        uid = row['id']
        unit_id = row.get('profile__organization_unit_id')
        unit_name = (row.get('profile__organization_unit__name') or 'Belum Terpetakan Unit').strip()
        user_unit_map[uid] = (unit_id, unit_name)
        unit_totals.setdefault(unit_name, {'unit_id': unit_id, 'unit_name': unit_name, 'total_asn': 0})
        unit_totals[unit_name]['total_asn'] += 1

    active_dict_codes = set(
        CompetencyDictionary.objects.filter(
            code__in=[c for t in SE_LAN_9_2025_TARGETS for c in t['competency_codes']],
            is_active=True,
        ).values_list('code', flat=True)
    )

    all_linked_course_ids = set()
    programs_by_code = {}
    for need, prog in all_programs:
        code = need.competency.code if need.competency else ''
        if code:
            programs_by_code.setdefault(code, []).append(prog)
            if prog.linked_course_id:
                all_linked_course_ids.add(prog.linked_course_id)

    cert_users_by_course = {}
    if all_linked_course_ids:
        for cid, uid in (
            Certificate.objects.filter(
                course_id__in=all_linked_course_ids,
                is_valid=True,
            )
            .exclude(integrity_status='rejected')
            .values_list('course_id', 'user_id')
        ):
            cert_users_by_course.setdefault(cid, set()).add(uid)
        for cid, uid in (
            EnrolledCourse.objects.filter(
                course_id__in=all_linked_course_ids,
                cached_completion_percentage__gte=100,
            ).values_list('course_id', 'user_id')
        ):
            cert_users_by_course.setdefault(cid, set()).add(uid)

    items = []
    for spec in SE_LAN_9_2025_TARGETS:
        codes = set(spec['competency_codes'])
        keywords = spec['keywords']
        matched_progs = []
        for c in codes:
            matched_progs.extend(programs_by_code.get(c, []))
        course_ids = {p.linked_course_id for p in matched_progs if p.linked_course_id}

        planned_users = set()
        realized_users = set()
        rpl_realized_users = set()
        for it in active_plan_items:
            it_code = it.get('competency__code') or ''
            it_desc = (it.get('competency_description') or '').lower()
            is_match = (
                (it_code in codes)
                or (it.get('linked_course_id') in course_ids)
                or any(kw in it_desc for kw in keywords)
            )
            if not is_match:
                continue
            uid = it.get('idp__user_id')
            if not uid:
                continue
            planned_users.add(uid)
            if int(it.get('realized_jp') or 0) > 0:
                realized_users.add(uid)
                if it.get('pathway') == 'RPL':
                    rpl_realized_users.add(uid)

        for cid in course_ids:
            realized_users.update(cert_users_by_course.get(cid, set()))

        target_pct = spec['target_pct']
        target_asn_count = round(total_asn * target_pct / 100) if total_asn > 0 else 0
        realized_count = len(realized_users)
        planned_count = len(planned_users)
        realized_pct = round((realized_count / total_asn) * 100, 1) if total_asn > 0 else 0.0
        planned_pct = round((planned_count / total_asn) * 100, 1) if total_asn > 0 else 0.0
        gap_pct = max(0.0, round(target_pct - realized_pct, 1))

        unit_planned = {}
        unit_realized = {}
        for uid in planned_users:
            _, uname = user_unit_map.get(uid, (None, 'Belum Terpetakan Unit'))
            unit_planned[uname] = unit_planned.get(uname, 0) + 1
        for uid in realized_users:
            _, uname = user_unit_map.get(uid, (None, 'Belum Terpetakan Unit'))
            unit_realized[uname] = unit_realized.get(uname, 0) + 1

        unit_breakdown = []
        for uname, uinfo in unit_totals.items():
            u_total = uinfo['total_asn']
            if u_total <= 0:
                continue
            u_realized = unit_realized.get(uname, 0)
            u_planned = unit_planned.get(uname, 0)
            u_realized_pct = round((u_realized / u_total) * 100, 1)
            unit_breakdown.append({
                'unit_id': uinfo['unit_id'],
                'unit_name': uname,
                'total_asn': u_total,
                'planned_asn_count': u_planned,
                'realized_asn_count': u_realized,
                'realized_pct': u_realized_pct,
                'gap_pct': max(0.0, round(target_pct - u_realized_pct, 1)),
                'is_target_met': u_realized_pct >= target_pct,
            })
        unit_breakdown.sort(key=lambda x: (x['realized_pct'], -x['total_asn'], x['unit_name']))

        items.append({
            'key': spec['key'],
            'title': spec['title'],
            'target_pct': target_pct,
            'target_asn_count': target_asn_count,
            'competency_codes': list(spec['competency_codes']),
            'dictionary_ready': any(c in active_dict_codes for c in codes),
            'hcdp_programs_count': len(matched_progs),
            'planned_asn_count': planned_count,
            'planned_pct': planned_pct,
            'realized_asn_count': realized_count,
            'rpl_realized_asn_count': len(rpl_realized_users),
            'realized_pct': realized_pct,
            'gap_pct': gap_pct,
            'is_target_met': realized_pct >= target_pct,
            'unit_breakdown': unit_breakdown,
        })

    return {
        'regulation': 'SE Kepala LAN No. 9/K.1/HKM.02.2/2025',
        'total_asn': total_asn,
        'items': items,
    }


class HCDPPeriodViewSet(viewsets.ModelViewSet):
    """CRUD Periode HCDP 5 Tahunan + Ringkasan Formulir 1-6, Verifikasi CLO, Penetapan PPK, & Ekspor Excel."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsHCDPManager]
    serializer_class = HCDPPeriodSerializer

    def get_queryset(self):
        return HCDPPeriod.objects.select_related('approved_by', 'created_by').prefetch_related(
            'mandates__responsible_unit',
            'mandates__iku',
            'mandates__competency_needs__competency',
            'mandates__competency_needs__learning_programs__linked_course',
        )

    def perform_create(self, serializer):
        serializer.save(created_by=self.request.user)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop('partial', False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        updated_obj = serializer.save()

        sync_to_idp = request.data.get('sync_to_idp', True)
        if isinstance(sync_to_idp, str):
            sync_to_idp = sync_to_idp.lower() in ('true', '1', 'yes')
        synced_idp_periods = 0
        if sync_to_idp and (updated_obj.executive_summary or '').strip():
            synced_idp_periods = IDPPeriod.objects.filter(
                hcdp_period=updated_obj
            ).update(priority_direction=updated_obj.executive_summary.strip())

        data = self.get_serializer(updated_obj).data
        data['synced_idp_periods'] = synced_idp_periods
        return Response(data)

    @action(detail=True, methods=['get'], url_path='workspace')
    def workspace(self, request, pk=None):
        """Mengembalikan struktur lengkap Formulir 1-6 untuk satu periode HCDP + ringkasan anggaran & target."""
        period = self.get_object()
        mandates = period.mandates.select_related('responsible_unit', 'iku').prefetch_related(
            'competency_needs__competency',
            'competency_needs__learning_programs__linked_course',
            'competency_needs__learning_programs__linked_forum_topic',
        ).order_by('id')

        years = list(range(period.start_year, period.end_year + 1))
        total_budget = 0
        total_programs = 0
        verified_clo_count = 0
        approved_ppk_count = 0
        linked_courses_count = 0
        linked_forums_count = 0
        yearly_participant_totals = {str(y): 0 for y in years}

        all_programs = []
        for m in mandates:
            for need in m.competency_needs.all():
                for prog in need.learning_programs.all():
                    all_programs.append((need, prog))
                    total_programs += 1
                    total_budget += float(prog.estimated_budget or 0)
                    if prog.is_verified_clo:
                        verified_clo_count += 1
                    if prog.is_approved_ppk:
                        approved_ppk_count += 1
                    if prog.linked_course_id:
                        linked_courses_count += 1
                    if prog.linked_forum_topic_id:
                        linked_forums_count += 1
                    targets = prog.yearly_targets or {}
                    for y in years:
                        val = targets.get(str(y), 0)
                        try:
                            yearly_participant_totals[str(y)] += int(val or 0)
                        except (TypeError, ValueError):
                            pass

        # Realisasi aktual dari IDP Pegawai & Kursus LMS per Program (Form 4-6)
        program_realizations = {}
        active_plan_items = list(
            IDPPlanItem.objects.filter(
                idp__period__year__gte=period.start_year,
                idp__period__year__lte=period.end_year,
                idp__status__in=('APPROVED_CLO', 'ACTIVE_SKP'),
            ).values(
                'idp__user_id',
                'linked_course_id',
                'competency_id',
                'competency__code',
                'competency_description',
                'pathway',
                'realized_jp',
            )
        )
        linked_course_ids = [p.linked_course_id for _, p in all_programs if p.linked_course_id]
        enrolled_by_course = dict(
            EnrolledCourse.objects.filter(course_id__in=linked_course_ids)
            .values('course_id')
            .annotate(cnt=Count('id'))
            .values_list('course_id', 'cnt')
        ) if linked_course_ids else {}

        for need, prog in all_programs:
            comp_id = need.competency_id
            comp_name_lower = (need.competency_name or '').strip().lower()
            matched_users = set()
            realized_jp = 0
            for it in active_plan_items:
                course_match = prog.linked_course_id and it['linked_course_id'] == prog.linked_course_id
                comp_match = (comp_id and it['competency_id'] == comp_id) or (
                    comp_name_lower and comp_name_lower in (it['competency_description'] or '').lower()
                )
                if course_match or comp_match:
                    matched_users.add(it['idp__user_id'])
                    realized_jp += int(it['realized_jp'] or 0)
            program_realizations[str(prog.id)] = {
                'idp_participants': len(matched_users),
                'idp_realized_jp': realized_jp,
                'lms_enrolled': int(enrolled_by_course.get(prog.linked_course_id, 0)) if prog.linked_course_id else 0,
            }

        se_lan_monitoring = _build_se_lan_9_2025_monitoring(all_programs, active_plan_items)

        return Response({
            'period': HCDPPeriodSerializer(period).data,
            'years': years,
            'mandates': StrategicMandateSerializer(mandates, many=True).data,
            'program_realizations': program_realizations,
            'se_lan_9_2025_monitoring': se_lan_monitoring,
            'stats': {
                'mandates_count': mandates.count(),
                'total_programs': total_programs,
                'verified_clo_count': verified_clo_count,
                'approved_ppk_count': approved_ppk_count,
                'linked_courses_count': linked_courses_count,
                'linked_forums_count': linked_forums_count,
                'total_budget': total_budget,
                'yearly_participant_totals': yearly_participant_totals,
            },
        })

    @action(detail=True, methods=['post'], url_path='carry-over')
    def carry_over(self, request, pk=None):
        """Menyalin Mandat, Gap Kompetensi, dan Program Pembelajaran dari periode HCDP sebelumnya ke periode ini."""
        target_period = self.get_object()
        source_id = request.data.get('source_period_id')
        source_period = (
            HCDPPeriod.objects.filter(id=source_id).first()
            if source_id
            else HCDPPeriod.objects.exclude(id=target_period.id).order_by('-end_year').first()
        )
        if not source_period:
            return Response(
                {'error': 'Tidak ditemukan periode HCDP sumber sebelumnya untuk disalin.'},
                status=status.HTTP_404_NOT_FOUND,
            )

        target_years = list(range(target_period.start_year, target_period.end_year + 1))
        existing_mandates = {
            (m.mandate_title or '').strip().lower(): m
            for m in target_period.mandates.all()
        }
        mandates_cloned = 0
        needs_cloned = 0
        programs_cloned = 0

        source_mandates = source_period.mandates.prefetch_related(
            'competency_needs__learning_programs'
        ).order_by('id')

        for sm in source_mandates:
            m_key = (sm.mandate_title or '').strip().lower()
            tm = existing_mandates.get(m_key)
            if not tm:
                tm = StrategicMandate.objects.create(
                    hcdp_period=target_period,
                    scope=sm.scope,
                    responsible_unit=sm.responsible_unit,
                    iku=sm.iku,
                    mandate_title=sm.mandate_title,
                    learning_problem=sm.learning_problem,
                    non_learning_problem=sm.non_learning_problem,
                    is_center_of_excellence=sm.is_center_of_excellence,
                )
                existing_mandates[m_key] = tm
                mandates_cloned += 1

            existing_needs = {
                (n.competency_name or '').strip().lower(): n
                for n in tm.competency_needs.all()
            }
            for sn in sm.competency_needs.all():
                n_key = (sn.competency_name or '').strip().lower()
                tn = existing_needs.get(n_key)
                if not tn:
                    tn = HCDPCompetencyNeed.objects.create(
                        mandate=tm,
                        competency=sn.competency,
                        competency_name=sn.competency_name,
                        competency_type=sn.competency_type,
                        recommended_method=sn.recommended_method,
                        target_participants=sn.target_participants,
                        development_aspect=sn.development_aspect,
                        gap_description=sn.gap_description,
                    )
                    existing_needs[n_key] = tn
                    needs_cloned += 1

                existing_progs = {
                    (p.learning_objective or '').strip().lower()
                    for p in tn.learning_programs.all()
                }
                for sp in sn.learning_programs.all():
                    p_key = (sp.learning_objective or '').strip().lower()
                    if p_key in existing_progs:
                        continue
                    src_vals = [int(v or 0) for v in (sp.yearly_targets or {}).values()]
                    avg_target = round(sum(src_vals) / len(src_vals)) if src_vals else 0
                    new_targets = {str(y): avg_target for y in target_years}
                    HCDPLearningProgram.objects.create(
                        competency_need=tn,
                        learning_objective=sp.learning_objective,
                        target_participants=sp.target_participants,
                        method=sp.method,
                        execution_level=sp.execution_level,
                        pathway=sp.pathway,
                        content_provider=sp.content_provider,
                        linked_course=sp.linked_course,
                        linked_forum_topic=sp.linked_forum_topic,
                        yearly_targets=new_targets,
                        estimated_budget=sp.estimated_budget,
                        is_verified_clo=False,
                        is_approved_ppk=False,
                    )
                    existing_progs.add(p_key)
                    programs_cloned += 1

        _log_corpu_activity(
            request.user,
            'hcdp_carry_over',
            f'Carry-Over Kerangka HCDP ke {target_period.title}',
            f'Disalin dari {source_period.title}: {mandates_cloned} mandat, {needs_cloned} gap, {programs_cloned} program.',
            target_period.id,
        )
        return Response({
            'source_period_title': source_period.title,
            'mandates_cloned': mandates_cloned,
            'needs_cloned': needs_cloned,
            'programs_cloned': programs_cloned,
        })

    @action(detail=True, methods=['post'], url_path='verify-clo')
    def verify_clo(self, request, pk=None):
        """Verifikasi HCDP oleh CLO (Forum Pembelajaran Level Operasional - Formulir 5)."""
        period = self.get_object()
        HCDPLearningProgram.objects.filter(
            competency_need__mandate__hcdp_period=period
        ).update(is_verified_clo=True)
        period.status = 'VERIFICATION_CLO'
        period.save(update_fields=['status', 'updated_at'])
        _log_corpu_activity(request.user, 'hcdp_verify_clo', f'Verifikasi CLO HCDP: {period.title}', 'HCDP diverifikasi pada Forum Operasional oleh CLO.', period.id)
        return Response(HCDPPeriodSerializer(period).data)

    @action(detail=True, methods=['post'], url_path='approve-ppk')
    def approve_ppk(self, request, pk=None):
        """Penetapan HCDP oleh PPK (Forum Pembelajaran Level Strategis - Formulir 6)."""
        period = self.get_object()
        sk_number = (request.data.get('sk_number') or '').strip()
        HCDPLearningProgram.objects.filter(
            competency_need__mandate__hcdp_period=period
        ).update(is_verified_clo=True, is_approved_ppk=True)
        period.status = 'APPROVED_PPK'
        period.approved_by = request.user
        period.approved_at = timezone.now()
        if sk_number:
            period.sk_number = sk_number
        period.save()
        _log_corpu_activity(request.user, 'hcdp_approve_ppk', f'Penetapan PPK HCDP: {period.title}', f'HCDP ditetapkan PPK (SK: {period.sk_number or "-"}).', period.id)
        return Response(HCDPPeriodSerializer(period).data)

    @action(detail=True, methods=['get'], url_path='export-excel')
    def export_excel(self, request, pk=None):
        """Ekspor Matriks Formulir 5 & 6 HCDP ke Excel (.xlsx) dengan format resmi siap cetak."""
        import math
        from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
        from openpyxl.utils import get_column_letter

        period = self.get_object()
        years = list(range(period.start_year, period.end_year + 1))

        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = 'HCDP Formulir 5-6'
        ws.views.sheetView[0].showGridLines = True

        headers = [
            'No',
            'Mandat / Tujuan Strategis',
            'Unit Penanggungjawab',
            'Kebutuhan & Jenis Kompetensi',
            'Tujuan Pembelajaran',
            'Sasaran Peserta',
            'Metode',
            'Jalur Pembelajaran',
            'Konten / Penyelenggara',
            'Level Penyelenggaraan',
            *[f'Target {y}' for y in years],
            'Alokasi Anggaran (IDR)',
            'Verifikasi CLO',
            'Penetapan PPK',
        ]
        total_cols = len(headers)
        last_col_letter = get_column_letter(total_cols)

        # Kop / Judul Resmi
        ws.merge_cells(f'A1:{last_col_letter}1')
        ws['A1'] = 'SEKRETARIAT JENDERAL DEWAN PERWAKILAN DAERAH REPUBLIK INDONESIA'
        ws['A1'].font = Font(name='Calibri', size=13, bold=True, color='1B365D')
        ws['A1'].alignment = Alignment(horizontal='center', vertical='center')
        ws.row_dimensions[1].height = 24

        ws.merge_cells(f'A2:{last_col_letter}2')
        ws['A2'] = f'MATRIKS PROGRAM PEMBELAJARAN & PAGU ANGGARAN HCDP (FORMULIR 5 & 6) — {period.title}'
        ws['A2'].font = Font(name='Calibri', size=11, bold=True, color='0F172A')
        ws['A2'].alignment = Alignment(horizontal='center', vertical='center')
        ws.row_dimensions[2].height = 20

        ws.merge_cells(f'A3:{last_col_letter}3')
        ws['A3'] = f'Periode: {period.start_year}–{period.end_year}  |  Status: {period.get_status_display()}  |  No. SK PPK: {period.sk_number or "-"}'
        ws['A3'].font = Font(name='Calibri', size=10, italic=True, color='475569')
        ws['A3'].alignment = Alignment(horizontal='center', vertical='center')
        ws.row_dimensions[3].height = 18

        ws.row_dimensions[4].height = 8

        # Header Tabel (Baris 5)
        header_row_idx = 5
        ws.append(headers)  # Ini masuk ke baris 4 jika belum ada baris 4, jadi kita isi row 5 eksplisit:
        ws.delete_rows(4, 1)
        ws.row_dimensions[4].height = 8
        for col_idx, h_text in enumerate(headers, start=1):
            cell = ws.cell(row=header_row_idx, column=col_idx, value=h_text)
            cell.font = Font(name='Calibri', size=10, bold=True, color='FFFFFF')
            cell.fill = PatternFill(start_color='1B365D', end_color='1B365D', fill_type='solid')
            cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
            cell.border = Border(
                left=Side(style='thin', color='CBD5E1'),
                right=Side(style='thin', color='CBD5E1'),
                top=Side(style='thin', color='1B365D'),
                bottom=Side(style='medium', color='0F172A'),
            )
        ws.row_dimensions[header_row_idx].height = 30

        # Lebar Kolom Proporsional (mencegah teks terpotong)
        base_widths = [6, 32, 26, 30, 34, 28, 18, 24, 28, 18]
        year_widths = [11 for _ in years]
        tail_widths = [20, 14, 14]
        col_widths = base_widths + year_widths + tail_widths
        for col_idx, w in enumerate(col_widths, start=1):
            ws.column_dimensions[get_column_letter(col_idx)].width = w

        programs = HCDPLearningProgram.objects.filter(
            competency_need__mandate__hcdp_period=period
        ).select_related(
            'competency_need__mandate__responsible_unit',
            'linked_course',
        ).order_by('id')

        thin_border = Border(
            left=Side(style='thin', color='CBD5E1'),
            right=Side(style='thin', color='CBD5E1'),
            top=Side(style='thin', color='CBD5E1'),
            bottom=Side(style='thin', color='CBD5E1'),
        )
        alt_fill = PatternFill(start_color='F8FAFC', end_color='F8FAFC', fill_type='solid')
        white_fill = PatternFill(start_color='FFFFFF', end_color='FFFFFF', fill_type='solid')

        year_totals = [0 for _ in years]
        budget_total = 0.0
        current_row = header_row_idx + 1

        for idx, prog in enumerate(programs, start=1):
            need = prog.competency_need
            mandate = need.mandate
            unit_name = mandate.responsible_unit.name if mandate.responsible_unit else 'Instansi (Setjen DPD RI)'
            targets = prog.yearly_targets or {}
            yr_vals = [int(targets.get(str(y), 0) or 0) for y in years]
            for yi, yv in enumerate(yr_vals):
                year_totals[yi] += yv
            bud_val = float(prog.estimated_budget or 0)
            budget_total += bud_val

            row_vals = [
                idx,
                mandate.mandate_title or '-',
                unit_name,
                f"{need.competency_name} ({need.get_competency_type_display()})",
                prog.learning_objective or '-',
                prog.target_participants or '-',
                prog.get_method_display(),
                prog.get_pathway_display(),
                prog.linked_course.title if prog.linked_course else (prog.content_provider or '-'),
                prog.get_execution_level_display(),
                *yr_vals,
                bud_val,
                'Ya' if prog.is_verified_clo else 'Belum',
                'Ya' if prog.is_approved_ppk else 'Belum',
            ]

            row_fill = alt_fill if idx % 2 == 0 else white_fill
            max_lines = 1
            budget_col_idx = 10 + len(years) + 1
            for col_idx, val in enumerate(row_vals, start=1):
                cell = ws.cell(row=current_row, column=col_idx, value=val)
                cell.font = Font(name='Calibri', size=10, color='0F172A')
                cell.fill = row_fill
                cell.border = thin_border
                if col_idx == 1 or col_idx >= budget_col_idx + 1:
                    cell.alignment = Alignment(horizontal='center', vertical='top', wrap_text=True)
                elif 11 <= col_idx < budget_col_idx:
                    cell.alignment = Alignment(horizontal='right', vertical='top')
                    cell.number_format = '#,##0'
                elif col_idx == budget_col_idx:
                    cell.alignment = Alignment(horizontal='right', vertical='top')
                    cell.number_format = '#,##0'
                else:
                    cell.alignment = Alignment(horizontal='left', vertical='top', wrap_text=True)
                    text_len = len(str(val or ''))
                    col_w = max(col_widths[col_idx - 1] - 2, 10)
                    est_lines = sum(max(1, math.ceil(len(line) / col_w)) for line in str(val or '').split('\n'))
                    max_lines = max(max_lines, est_lines, math.ceil(text_len / col_w))

            ws.row_dimensions[current_row].height = max(22, min(140, max_lines * 14 + 6))
            current_row += 1

        # Baris Total Keseluruhan
        total_fill = PatternFill(start_color='E2E8F0', end_color='E2E8F0', fill_type='solid')
        total_border = Border(
            left=Side(style='thin', color='94A3B8'),
            right=Side(style='thin', color='94A3B8'),
            top=Side(style='medium', color='1B365D'),
            bottom=Side(style='double', color='1B365D'),
        )
        ws.merge_cells(f'A{current_row}:J{current_row}')
        ws.cell(row=current_row, column=1, value=f'TOTAL KESELURUHAN ({programs.count()} PROGRAM)')
        for col_idx in range(1, total_cols + 1):
            c = ws.cell(row=current_row, column=col_idx)
            c.font = Font(name='Calibri', size=10, bold=True, color='0F172A')
            c.fill = total_fill
            c.border = total_border
            if col_idx <= 10:
                c.alignment = Alignment(horizontal='right', vertical='center')
            elif 11 <= col_idx < 11 + len(years):
                c.value = year_totals[col_idx - 11]
                c.alignment = Alignment(horizontal='right', vertical='center')
                c.number_format = '#,##0'
            elif col_idx == 11 + len(years):
                c.value = budget_total
                c.alignment = Alignment(horizontal='right', vertical='center')
                c.number_format = '#,##0'
            else:
                c.value = ''
                c.alignment = Alignment(horizontal='center', vertical='center')
        ws.row_dimensions[current_row].height = 24

        # Freeze panes & Page Setup Landscape A4 Fit-to-1-Page-Wide
        ws.freeze_panes = f'A{header_row_idx + 1}'
        ws.page_setup.orientation = ws.ORIENTATION_LANDSCAPE
        ws.page_setup.paperSize = ws.PAPERSIZE_A4
        ws.sheet_properties.pageSetUpPr.fitToPage = True
        ws.page_setup.fitToWidth = 1
        ws.page_setup.fitToHeight = 0

        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        response = HttpResponse(
            buf.getvalue(),
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        response['Content-Disposition'] = f'attachment; filename="HCDP_{period.start_year}_{period.end_year}.xlsx"'
        return response

    @action(detail=True, methods=['get'], url_path='export-se-lan-9-2025')
    def export_se_lan_9_2025(self, request, pk=None):
        """Ekspor Laporan Capaian Kompetensi Generik Nasional (SE Kepala LAN No. 9/K.1/HKM.02.2/2025) ke Excel (.xlsx)."""
        from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
        from openpyxl.utils import get_column_letter

        period = self.get_object()
        mandates = period.mandates.prefetch_related(
            'competency_needs__competency',
            'competency_needs__learning_programs',
        )
        all_programs = [
            (need, prog)
            for m in mandates
            for need in m.competency_needs.all()
            for prog in need.learning_programs.all()
        ]
        active_plan_items = list(
            IDPPlanItem.objects.filter(
                idp__period__year__gte=period.start_year,
                idp__period__year__lte=period.end_year,
                idp__status__in=('APPROVED_CLO', 'ACTIVE_SKP'),
            ).values(
                'idp__user_id',
                'linked_course_id',
                'competency_id',
                'competency__code',
                'competency_description',
                'pathway',
                'realized_jp',
            )
        )
        monitoring = _build_se_lan_9_2025_monitoring(all_programs, active_plan_items)

        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = 'Ringkasan SE LAN 9-2025'

        header_fill = PatternFill(start_color='1B365D', end_color='1B365D', fill_type='solid')
        header_font = Font(name='Calibri', size=10, bold=True, color='FFFFFF')
        thin_border = Border(
            left=Side(style='thin', color='CBD5E1'),
            right=Side(style='thin', color='CBD5E1'),
            top=Side(style='thin', color='CBD5E1'),
            bottom=Side(style='thin', color='CBD5E1'),
        )

        ws.merge_cells('A1:J1')
        ws['A1'] = 'SEKRETARIAT JENDERAL DEWAN PERWAKILAN DAERAH REPUBLIK INDONESIA'
        ws['A1'].font = Font(name='Calibri', size=13, bold=True, color='1B365D')
        ws['A1'].alignment = Alignment(horizontal='center', vertical='center')

        ws.merge_cells('A2:J2')
        ws['A2'] = f'LAPORAN CAPAIAN KOMPETENSI GENERIK NASIONAL ({monitoring["regulation"]})'
        ws['A2'].font = Font(name='Calibri', size=11, bold=True, color='0F172A')
        ws['A2'].alignment = Alignment(horizontal='center', vertical='center')

        ws.merge_cells('A3:J3')
        ws['A3'] = f'Periode HCDP: {period.start_year}–{period.end_year}  |  Populasi ASN Internal Aktif: {monitoring["total_asn"]} Pegawai'
        ws['A3'].font = Font(name='Calibri', size=10, italic=True, color='475569')
        ws['A3'].alignment = Alignment(horizontal='center', vertical='center')

        headers = [
            'No',
            'Kompetensi Generik Nasional',
            'Kode SKJ',
            'Target (%)',
            'Target (ASN)',
            'Rencana IDP (ASN)',
            'Realisasi Total (ASN)',
            'Realisasi RPL/MOOC (ASN)',
            'Realisasi (%)',
            'Status Capaian',
        ]
        for col_idx, h in enumerate(headers, start=1):
            c = ws.cell(row=5, column=col_idx, value=h)
            c.font = header_font
            c.fill = header_fill
            c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
            c.border = thin_border

        for idx, item in enumerate(monitoring['items'], start=1):
            r = 5 + idx
            vals = [
                idx,
                item['title'],
                ', '.join(item['competency_codes']),
                f"{item['target_pct']}%",
                item['target_asn_count'],
                item['planned_asn_count'],
                item['realized_asn_count'],
                item.get('rpl_realized_asn_count', 0),
                f"{item['realized_pct']}%",
                'Tercapai' if item['is_target_met'] else f"Gap {item['gap_pct']}%",
            ]
            for col_idx, v in enumerate(vals, start=1):
                c = ws.cell(row=r, column=col_idx, value=v)
                c.border = thin_border
                c.alignment = Alignment(
                    horizontal='left' if col_idx in (2, 3) else 'center',
                    vertical='center',
                )

        col_widths = [6, 30, 28, 13, 14, 18, 20, 22, 14, 16]
        for i, w in enumerate(col_widths, start=1):
            ws.column_dimensions[get_column_letter(i)].width = w

        # Sheet 2: Drill-down per Unit Kerja
        ws2 = wb.create_sheet(title='Detail per Unit Kerja')
        ws2.merge_cells('A1:H1')
        ws2['A1'] = f'DRILL-DOWN CAPAIAN PER UNIT KERJA — {monitoring["regulation"]}'
        ws2['A1'].font = Font(name='Calibri', size=12, bold=True, color='1B365D')
        ws2['A1'].alignment = Alignment(horizontal='center', vertical='center')

        headers2 = [
            'Kompetensi Generik',
            'Unit Kerja',
            'Total ASN',
            'Rencana IDP',
            'Realisasi (ASN)',
            'Realisasi (%)',
            'Target (%)',
            'Status',
        ]
        for col_idx, h in enumerate(headers2, start=1):
            c = ws2.cell(row=3, column=col_idx, value=h)
            c.font = header_font
            c.fill = header_fill
            c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
            c.border = thin_border

        row_ptr = 4
        for item in monitoring['items']:
            for u in item.get('unit_breakdown', []):
                vals2 = [
                    item['title'],
                    u['unit_name'],
                    u['total_asn'],
                    u['planned_asn_count'],
                    u['realized_asn_count'],
                    f"{u['realized_pct']}%",
                    f"{item['target_pct']}%",
                    'Tercapai' if u['is_target_met'] else f"Gap {u['gap_pct']}%",
                ]
                for col_idx, v in enumerate(vals2, start=1):
                    c = ws2.cell(row=row_ptr, column=col_idx, value=v)
                    c.border = thin_border
                    c.alignment = Alignment(
                        horizontal='left' if col_idx in (1, 2) else 'center',
                        vertical='center',
                    )
                row_ptr += 1

        for i, w in enumerate([28, 42, 12, 14, 16, 14, 12, 16], start=1):
            ws2.column_dimensions[get_column_letter(i)].width = w

        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        response = HttpResponse(
            buf.getvalue(),
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        response['Content-Disposition'] = f'attachment; filename="Laporan_Capaian_SE_LAN_9_2025_{period.start_year}_{period.end_year}.xlsx"'
        return response

    @action(detail=True, methods=['get'], url_path='kerangka-document')
    def kerangka_document(self, request, pk=None):
        """
        Generator Dokumen Resmi HCDP sesuai Kerangka 1 Anak Lampiran 3 Kepka LAN 604/2025
        dalam format Word (.doc) dengan halaman Portrait (BAB I, II, IV) dan Landscape (BAB III).
        """
        import html as html_lib
        from datetime import date

        period = self.get_object()
        internal_users = User.objects.filter(
            Q(is_internal=True) | Q(user_type='INTERNAL')
        ).select_related('profile', 'profile__organization_unit', 'profile__position')
        total_pegawai = internal_users.count()

        # Demografi by Jenis Jabatan & Golongan
        jabatan_counts = {}
        golongan_counts = {}
        for u in internal_users:
            jab = (u.jenis_jabatan or (u.profile.asn_jenjang_jabatan if getattr(u, 'profile', None) else '') or 'Belum Terpetakan').strip()
            gol = (u.golongan or (u.profile.pangkat_golongan if getattr(u, 'profile', None) else '') or 'Belum Terpetakan').strip()
            jabatan_counts[jab] = jabatan_counts.get(jab, 0) + 1
            golongan_counts[gol] = golongan_counts.get(gol, 0) + 1

        roles = CorpuRoleAssignment.objects.filter(is_active=True).select_related('user', 'organization_unit')
        mandates = period.mandates.select_related('responsible_unit').prefetch_related(
            'competency_needs__learning_programs__linked_course'
        ).order_by('id')

        def _format_bullets_html(raw_text):
            txt = (raw_text or '').strip()
            if not txt or txt == '-':
                return '-'
            lines = [ln.strip().lstrip('-*•').strip() for ln in txt.replace('•', '\n').splitlines() if ln.strip().lstrip('-*•').strip()]
            if len(lines) <= 1:
                return html_lib.escape(lines[0]) if lines else '-'
            li_html = ''.join(f'<li style="margin:0 0 2pt 0;">{html_lib.escape(ln)}</li>' for ln in lines)
            return f'<ul style="margin:0; padding-left:14pt;">{li_html}</ul>'

        jab_rows = ''.join(
            f'<tr><td>{html_lib.escape(k)}</td><td align="center">{v:,}</td></tr>'
            for k, v in sorted(jabatan_counts.items())
        )
        gol_rows = ''.join(
            f'<tr><td>{html_lib.escape(k)}</td><td align="center">{v:,}</td></tr>'
            for k, v in sorted(golongan_counts.items())
        )
        role_rows = ''.join(
            f'<tr><td>{html_lib.escape(r.get_role_type_display())}</td><td>{html_lib.escape(r.user.full_name or r.user.username)}</td><td>{html_lib.escape(r.organization_unit.name if r.organization_unit else "Instansi (Setjen DPD RI)")}</td></tr>'
            for r in roles
        )

        mandate_rows = []
        prog_rows = []
        total_budget = 0.0
        total_targets_5yr = 0
        m_idx = 1
        idx = 1
        for m in mandates:
            unit_m = m.responsible_unit.name if m.responsible_unit else 'Instansi (Setjen DPD RI)'
            mandate_rows.append(
                f'<tr><td align="center">{m_idx}</td>'
                f'<td><strong>{html_lib.escape(m.mandate_title)}</strong><br/><span style="color:#475569;font-size:8.5pt;">Unit: {html_lib.escape(unit_m)}</span></td>'
                f'<td>{_format_bullets_html(m.learning_problem)}</td>'
                f'<td>{_format_bullets_html(m.non_learning_problem)}</td></tr>'
            )
            m_idx += 1
            for n in m.competency_needs.all():
                for p in n.learning_programs.all():
                    bud = float(p.estimated_budget or 0)
                    total_budget += bud
                    yt = p.yearly_targets or {}
                    p_tgt = sum(int(yt.get(str(yr), 0) or 0) for yr in range(period.start_year, period.end_year + 1))
                    total_targets_5yr += p_tgt
                    prog_rows.append(
                        f'<tr><td align="center">{idx}</td>'
                        f'<td>{html_lib.escape(m.mandate_title)}</td>'
                        f'<td>{html_lib.escape(n.competency_name)}<br/><span style="color:#475569;font-size:8pt;">({html_lib.escape(n.get_competency_type_display())})</span></td>'
                        f'<td><strong>{html_lib.escape(p.get_method_display())}</strong><br/>{html_lib.escape(p.get_pathway_display())}</td>'
                        f'<td>{html_lib.escape(p.target_participants or "-")}<br/><span style="color:#475569;font-size:8pt;">Target 5 Thn: {p_tgt:,} org</span></td>'
                        f'<td align="right">Rp {bud:,.0f}</td></tr>'
                    )
                    idx += 1

        total_programs_count = idx - 1
        today_str = date.today().strftime('%d-%m-%Y')
        doc_html = f"""
        <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
        <head><meta charset="utf-8"><title>{html_lib.escape(period.title)}</title>
        <!--[if gte mso 9]><xml>
        <w:WordDocument>
            <w:View>Print</w:View>
            <w:Zoom>100</w:Zoom>
            <w:DoNotOptimizeForBrowser/>
        </w:WordDocument>
        </xml><![endif]-->
        <style>
            @page Section1 {{
                size: 21cm 29.7cm;
                margin: 2cm 2cm 2cm 2cm;
                mso-header-margin: 1cm;
                mso-footer-margin: 1cm;
                mso-paper-source: 0;
            }}
            @page SectionLandscape {{
                size: 29.7cm 21cm;
                mso-page-orientation: landscape;
                margin: 1.8cm 2cm 1.8cm 2cm;
                mso-header-margin: 1cm;
                mso-footer-margin: 1cm;
                mso-paper-source: 0;
            }}
            div.Section1 {{ page: Section1; }}
            div.SectionLandscape {{ page: SectionLandscape; }}
            body {{ font-family: 'Times New Roman', serif; font-size: 11.5pt; line-height: 1.45; color: #111827; margin: 0; }}
            h2 {{ font-size: 13pt; color: #1B365D; margin: 16pt 0 8pt 0; page-break-after: avoid; border-bottom: 1pt solid #CBD5E1; padding-bottom: 3pt; }}
            h3 {{ font-size: 11.5pt; color: #0F172A; margin: 12pt 0 6pt 0; page-break-after: avoid; }}
            p {{ margin: 0 0 8pt 0; text-align: justify; }}
            table {{
                width: 100%;
                border-collapse: collapse;
                table-layout: fixed;
                margin: 6pt 0 14pt 0;
                font-size: 9.5pt;
                mso-table-lspace: 0pt;
                mso-table-rspace: 0pt;
            }}
            thead {{ display: table-header-group; }}
            tr {{ page-break-inside: avoid; }}
            th, td {{
                border: 1px solid #475569;
                padding: 4.5pt 6pt;
                vertical-align: top;
                word-wrap: break-word;
                overflow-wrap: break-word;
            }}
            th {{ background-color: #1B365D; color: #FFFFFF; font-weight: bold; text-align: left; }}
            .total-row td {{ background-color: #E2E8F0; font-weight: bold; }}
        </style></head>
        <body>
        <div class="Section1">
            <div style="text-align:center; border-bottom: 3pt double #000000; padding-bottom: 10pt; margin-bottom: 14pt;">
                <div style="font-size:13pt; font-weight:bold; color:#1B365D;">SEKRETARIAT JENDERAL DEWAN PERWAKILAN DAERAH REPUBLIK INDONESIA</div>
                <div style="font-size:12pt; font-weight:bold; margin-top:4pt;">DOKUMEN RENCANA PENGEMBANGAN KOMPETENSI TINGKAT INSTANSI (HCDP)</div>
                <div style="font-size:11pt; font-weight:bold; margin-top:4pt;">{html_lib.escape(period.title)} ({period.start_year}–{period.end_year})</div>
                <div style="font-size:9.5pt; color:#475569; margin-top:3pt;">Disusun Berdasarkan Keputusan Kepala LAN Nomor 604/K.1/HKM.02.2/2025 &amp; SE Kepala LAN Nomor 9/K.1/HKM.02.2/2025</div>
            </div>

            <table style="font-size:9.5pt; margin-bottom:14pt;">
                <colgroup><col style="width:28%;"/><col style="width:72%;"/></colgroup>
                <tbody>
                    <tr><td style="background-color:#F8FAFC;font-weight:bold;">Dokumen HCDP</td><td>{html_lib.escape(period.title)}</td></tr>
                    <tr><td style="background-color:#F8FAFC;font-weight:bold;">Periode Siklus</td><td>{period.start_year} – {period.end_year} (5 Tahun)</td></tr>
                    <tr><td style="background-color:#F8FAFC;font-weight:bold;">Status Dokumen</td><td>{html_lib.escape(period.get_status_display())} (No. SK PPK: {html_lib.escape(period.sk_number or '-')})</td></tr>
                    <tr><td style="background-color:#F8FAFC;font-weight:bold;">Ringkasan Kuantitatif</td><td>{len(mandate_rows)} Mandat Strategis • {total_programs_count} Program Pembelajaran • Target {total_targets_5yr:,} Orang • Pagu Rp {total_budget:,.0f}</td></tr>
                    <tr><td style="background-color:#F8FAFC;font-weight:bold;">Tanggal Cetak</td><td>{today_str}</td></tr>
                </tbody>
            </table>

            <h2>BAB I. PENDAHULUAN</h2>
            <h3>1.1 Latar Belakang, Ringkasan Eksekutif, &amp; Tujuan</h3>
            <p>{html_lib.escape(period.executive_summary or 'Dokumen HCDP ini disusun sebagai acuan strategis penyelenggaraan pengembangan kompetensi ASN Setjen DPD RI secara terintegrasi (Corporate University) selama 5 tahun.')}</p>
            <h3>1.2 Dasar Hukum</h3>
            <p>UU Nomor 20 Tahun 2023 tentang Aparatur Sipil Negara; PP Nomor 11 Tahun 2017 jo. PP Nomor 17 Tahun 2020; Peraturan LAN Nomor 6 Tahun 2023; Persesjen DPD RI Nomor 5 Tahun 2023 tentang SKJ; Keputusan Kepala LAN Nomor 604/K.1/HKM.02.2/2025; dan Surat Edaran Kepala LAN Nomor 9/K.1/HKM.02.2/2025 tentang Akselerasi Penerapan Sistem Pembelajaran Terintegrasi (Corporate University) di Instansi Pemerintah.</p>

            <h2>BAB II. GAMBARAN UMUM STRATEGI INSTANSI &amp; PROFIL ASN</h2>
            <h3>2.1 Susunan Organisasi, Tata Kerja, &amp; Struktur ASN Corpu</h3>
            <p>{html_lib.escape(period.sotk_notes or 'Struktur tata kelola ASN Corporate University Setjen DPD RI meliputi Dewan Pengarah Pembelajaran, Pejabat Pembina Kepegawaian (PPK), Koordinator Pembelajaran (CLO), dan Kelompok Keahlian.')}</p>
            <table>
                <colgroup><col style="width:32%;"/><col style="width:34%;"/><col style="width:34%;"/></colgroup>
                <thead><tr><th>Peran ASN Corpu</th><th>Pejabat / Pegawai</th><th>Lingkup / Unit</th></tr></thead>
                <tbody>{role_rows or '<tr><td colspan="3" align="center">Belum ditetapkan</td></tr>'}</tbody>
            </table>

            <h3>2.2 Profil Pegawai Instansi (Total Pegawai Internal Terdaftar: {total_pegawai:,} Pegawai)</h3>
            <table>
                <colgroup><col style="width:75%;"/><col style="width:25%;"/></colgroup>
                <thead><tr><th>Jenis / Jenjang Jabatan</th><th style="text-align:center;">Jumlah</th></tr></thead>
                <tbody>
                    {jab_rows or '<tr><td colspan="2">-</td></tr>'}
                    <tr class="total-row"><td>Total Pegawai Internal</td><td align="center">{total_pegawai:,}</td></tr>
                </tbody>
            </table>
            <table>
                <colgroup><col style="width:75%;"/><col style="width:25%;"/></colgroup>
                <thead><tr><th>Pangkat / Golongan</th><th style="text-align:center;">Jumlah</th></tr></thead>
                <tbody>
                    {gol_rows or '<tr><td colspan="2">-</td></tr>'}
                    <tr class="total-row"><td>Total Pegawai Internal</td><td align="center">{total_pegawai:,}</td></tr>
                </tbody>
            </table>
        </div>

        <br clear="all" style="page-break-before:always; mso-break-type:section-break" />

        <div class="SectionLandscape">
            <h2>BAB III. ANALISIS ORGANISASI (FORMULIR 1) &amp; KEBUTUHAN PEMBELAJARAN (FORMULIR 4–6)</h2>
            <h3>3.1 Mandat Strategis &amp; Pemetaan Masalah Pembelajaran (Formulir 1)</h3>
            <table style="font-size:9pt;">
                <colgroup><col style="width:5%;"/><col style="width:25%;"/><col style="width:38%;"/><col style="width:32%;"/></colgroup>
                <thead><tr><th style="text-align:center;">No</th><th>Mandat &amp; Unit</th><th>Learning Problem (Solusi Pembelajaran)</th><th>Non-Learning Problem (Sistem/SOP/SDM)</th></tr></thead>
                <tbody>{''.join(mandate_rows) or '<tr><td colspan="4" align="center">Belum ada mandat strategis</td></tr>'}</tbody>
            </table>

            <h3>3.2 Matriks Program Pembelajaran &amp; Pagu Anggaran 5 Tahun (Formulir 4–6)</h3>
            <table style="font-size:9pt;">
                <colgroup><col style="width:5%;"/><col style="width:21%;"/><col style="width:21%;"/><col style="width:18%;"/><col style="width:21%;"/><col style="width:14%;"/></colgroup>
                <thead><tr><th style="text-align:center;">No</th><th>Mandat / Sasaran Strategis</th><th>Kebutuhan Kompetensi</th><th>Metode &amp; Jalur</th><th>Sasaran Peserta</th><th style="text-align:right;">Alokasi Anggaran</th></tr></thead>
                <tbody>
                    {''.join(prog_rows) or '<tr><td colspan="6" align="center">Belum ada program strategis</td></tr>'}
                    <tr class="total-row">
                        <td colspan="4" align="right">TOTAL KESELURUHAN ({total_programs_count} PROGRAM)</td>
                        <td>Target 5 Thn: {total_targets_5yr:,} org</td>
                        <td align="right">Rp {total_budget:,.0f}</td>
                    </tr>
                </tbody>
            </table>
        </div>

        <br clear="all" style="page-break-before:always; mso-break-type:section-break" />

        <div class="Section1">
            <h2>BAB IV. RENCANA PENEMPATAN KEMBALI &amp; PENETAPAN</h2>
            <p>{html_lib.escape(period.redeployment_strategy or 'Penempatan kembali ASN pasca pendidikan/pelatihan dilaksanakan terintegrasi dengan Manajemen Talenta dan jalur karier Setjen DPD RI.')}</p>
            <div style="margin-top:24pt; page-break-inside: avoid;">
                <table style="border:none; width:100%;">
                    <colgroup><col style="width:55%;"/><col style="width:45%;"/></colgroup>
                    <tr>
                        <td style="border:none;"></td>
                        <td style="border:none; text-align:center;">
                            Ditetapkan di Jakarta<br/>
                            <strong>Pejabat Pembina Kepegawaian (PPK)</strong><br/><br/><br/><br/>
                            <strong><u>{html_lib.escape(period.approved_by.full_name if period.approved_by else 'Menunggu Penetapan')}</u></strong><br/>
                            Nomor SK: {html_lib.escape(period.sk_number or '-')}
                        </td>
                    </tr>
                </table>
            </div>
        </div>
        </body></html>
        """
        resp = HttpResponse(doc_html, content_type='application/msword')
        resp['Content-Disposition'] = f'attachment; filename="Dokumen_HCDP_Kerangka1_{period.start_year}_{period.end_year}.doc"'
        return resp


class StrategicMandateViewSet(viewsets.ModelViewSet):
    """CRUD Formulir 1 HCDP: Analisis Organisasi (Mandat, Learning vs Non-Learning Problem)."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsHCDPManager]
    serializer_class = StrategicMandateSerializer

    def get_queryset(self):
        qs = StrategicMandate.objects.select_related('hcdp_period', 'iku', 'responsible_unit')
        period_id = self.request.query_params.get('hcdp_period')
        if period_id:
            qs = qs.filter(hcdp_period_id=period_id)
        return qs


class HCDPCompetencyNeedViewSet(viewsets.ModelViewSet):
    """CRUD Formulir 2 & 3 HCDP: Analisis Jenis, Kebutuhan, & Kesenjangan Kompetensi."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsHCDPManager]
    serializer_class = HCDPCompetencyNeedSerializer

    def get_queryset(self):
        qs = HCDPCompetencyNeed.objects.select_related('mandate', 'competency')
        period_id = self.request.query_params.get('hcdp_period')
        if period_id:
            qs = qs.filter(mandate__hcdp_period_id=period_id)
        mandate_id = self.request.query_params.get('mandate')
        if mandate_id:
            qs = qs.filter(mandate_id=mandate_id)
        return qs


class HCDPLearningProgramViewSet(viewsets.ModelViewSet):
    """CRUD Formulir 4, 5, & 6 HCDP: Desain Pembelajaran, Jadwal 5 Tahun, & Anggaran."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsHCDPManager]
    serializer_class = HCDPLearningProgramSerializer

    def get_queryset(self):
        qs = HCDPLearningProgram.objects.select_related(
            'competency_need__mandate',
            'linked_course',
        )
        period_id = self.request.query_params.get('hcdp_period')
        if period_id:
            qs = qs.filter(competency_need__mandate__hcdp_period_id=period_id)
        need_id = self.request.query_params.get('competency_need')
        if need_id:
            qs = qs.filter(competency_need_id=need_id)
        level = self.request.query_params.get('execution_level')
        if level:
            qs = qs.filter(execution_level=level)
        return qs

    @action(detail=False, methods=['post'], url_path='generate-forum-topics')
    def generate_forum_topics(self, request):
        from corpu.management.commands.generate_hcdp_forum_topics import sync_hcdp_forum_topics
        stats = sync_hcdp_forum_topics(actor_user=request.user)
        return Response(stats, status=status.HTTP_200_OK)

    @action(detail=False, methods=['post'], url_path='estimate-recommendation')
    def estimate_recommendation(self, request):
        """
        Menghitung rekomendasi Target Peserta 5 Tahun & Estimasi Pagu Anggaran
        berdasarkan data real pegawai internal, rumpun SKJ, usulan IDP, dan benchmark program HCDP eksisting.
        """
        target_text = (request.data.get('target_participants') or '').strip()
        method = (request.data.get('method') or 'FORMAL').strip().upper()
        pathway = (request.data.get('pathway') or 'E_LEARNING').strip().upper()
        need_id = request.data.get('competency_need_id')
        years = request.data.get('years') or [2025, 2026, 2027, 2028, 2029]
        years = [int(y) for y in years] if years else [2025, 2026, 2027, 2028, 2029]

        internal_qs = User.objects.filter(
            Q(is_internal=True) | Q(profile__user_type='INTERNAL')
        ).select_related('profile', 'profile__position', 'profile__organization_unit').distinct()
        total_internal = internal_qs.count()

        tokens = [t.strip() for t in target_text.split(',') if t.strip()]
        matched_count = 0
        match_basis = 'Estimasi default (belum ada sasaran spesifik)'

        if any('seluruh asn' in t.lower() or 'semua asn' in t.lower() for t in tokens):
            matched_count = total_internal
            match_basis = f'Seluruh ASN internal aktif ({total_internal} pegawai)'
        elif tokens:
            combined_q = Q()
            for tok in tokens:
                if tok.lower().startswith('rumpun '):
                    rumpun_titles = list(
                        JobCompetencyStandard.objects.filter(
                            is_active=True,
                            job_group__icontains=tok.split('—')[0].strip(),
                        ).values_list('job_title', flat=True)
                    )
                    if rumpun_titles:
                        combined_q |= Q(profile__position__name__in=rumpun_titles)
                else:
                    combined_q |= (
                        Q(profile__position__name__icontains=tok)
                        | Q(profile__organization_unit__name__icontains=tok)
                        | Q(profile__unor_nama__icontains=tok)
                        | Q(profile__unor_induk_nama__icontains=tok)
                        | Q(profile__asn_jenjang_jabatan__icontains=tok)
                        | Q(full_name__icontains=tok)
                    )
            matched_count = internal_qs.filter(combined_q).count()
            match_basis = f'{matched_count} pegawai internal sesuai kata kunci sasaran'

        idp_demand_count = 0
        if need_id:
            need_obj = HCDPCompetencyNeed.objects.filter(id=need_id).first()
            if need_obj and need_obj.competency_id:
                idp_demand_count = IDPPlanItem.objects.filter(competency_id=need_obj.competency_id).count()

        recommended_total = matched_count if matched_count > 0 else max(15, idp_demand_count)
        n_years = max(1, len(years))
        base_per_year = recommended_total // n_years
        remainder = recommended_total % n_years
        yearly_targets = {}
        # Distribusikan sisa ke tahun-tahun aktif berikutnya (dari belakang)
        for idx, yr in enumerate(years):
            extra = 1 if idx >= (n_years - remainder) else 0
            yearly_targets[str(yr)] = base_per_year + extra

        # Hitung satuan biaya dari historis HCDPLearningProgram dengan jalur sama, atau benchmark standar
        hist_progs = HCDPLearningProgram.objects.filter(pathway=pathway, estimated_budget__gt=0)
        hist_unit_costs = []
        for hp in hist_progs:
            hp_total = sum(int(v or 0) for v in (hp.yearly_targets or {}).values())
            if hp_total > 0:
                hist_unit_costs.append(float(hp.estimated_budget) / hp_total)

        default_unit_costs = {
            'PENDIDIKAN_BERJENJANG': 35000000,
            'PELATIHAN': 3500000,
            'PENATARAN': 2500000,
            'WORKSHOP_LOKAKARYA': 1500000,
            'SEMINAR_KONFERENSI': 1000000,
            'BIMTEK': 1500000,
            'KURSUS': 1500000,
            'SOSIALISASI': 500000,
            'E_LEARNING': 250000,
            'PELATIHAN_JARAK_JAUH': 500000,
            'COACHING': 400000,
            'MENTORING': 400000,
            'KOMUNITAS_KEPAKARAN': 250000,
            'KOMUNITAS_PROBLEM_SOLVING': 250000,
            'PATOK_BANDING': 2500000,
            'PERTUKARAN_ASN': 2500000,
            'SQUAD_TEAM': 0,
            'MAGANG': 0,
            'DETASERING': 0,
            'BIMBINGAN_TEMPAT_KERJA': 0,
            'OUTBOUND': 1000000,
            'RPL': 0,
        }

        if hist_unit_costs:
            unit_cost = int(round(sum(hist_unit_costs) / len(hist_unit_costs), -4))
            cost_source = f'Rata-rata historis {len(hist_unit_costs)} program {pathway} di sistem'
        else:
            unit_cost = default_unit_costs.get(pathway, 0 if method == 'EXPERIENTIAL' else 1000000)
            cost_source = 'Standar estimasi biaya per peserta (SBM / Kepka LAN)'

        recommended_budget = int(recommended_total * unit_cost)

        return Response({
            'matched_employees_count': matched_count,
            'idp_demand_count': idp_demand_count,
            'recommended_total_participants': recommended_total,
            'yearly_targets': yearly_targets,
            'unit_cost': unit_cost,
            'cost_source': cost_source,
            'recommended_budget': recommended_budget,
            'match_basis': match_basis,
        })

    @action(detail=True, methods=['post'], url_path='toggle-verify-clo')
    def toggle_verify_clo(self, request, pk=None):
        prog = self.get_object()
        prog.is_verified_clo = not prog.is_verified_clo
        prog.save(update_fields=['is_verified_clo', 'updated_at'])
        return Response(HCDPLearningProgramSerializer(prog).data)


# ==============================================================================
# FASE 3: IDP PEGAWAI ASN & DIALOG KINERJA ATASAN (KEPKA LAN 605/2025)
# ==============================================================================

def _build_profile_snapshot(user):
    from userauths.models import build_position_hierarchy_summary
    profile = getattr(user, 'profile', None)
    return {
        'nama': user.full_name or user.username,
        'nip': user.nip or '',
        'pangkat_golongan': (getattr(profile, 'pangkat_golongan', None) or user.golongan or ''),
        'jabatan': (profile.position.name if profile and profile.position else getattr(profile, 'asn_jenjang_jabatan', '') or ''),
        'unit_kerja': (profile.organization_unit.name if profile and profile.organization_unit else getattr(profile, 'unor_nama', '') or ''),
        'unit_organisasi_induk': getattr(profile, 'unor_induk_nama', '') or '',
        'position_hierarchy_summary': build_position_hierarchy_summary(user=user, profile=profile),
        'atasan_nip': getattr(profile, 'atasan_nip', '') or '',
        'atasan_nama': getattr(profile, 'atasan_nama', '') or '',
        'atasan_jabatan': getattr(profile, 'atasan_jabatan', '') or '',
    }


SKJ_TEKNIS_DOMAINS = [
    ('T.01', 'Dukungan Legislasi, Representasi & Pengawasan', ('legislasi', 'representasi', 'aspirasi', 'asmasda', 'pengawasan', 'ruu', 'perda')),
    ('T.02', 'Pengelolaan Persidangan', ('persidangan', 'sidang', 'paripurna', 'e-parliament')),
    ('T.03', 'Layanan Hukum & Produk Hukum', ('hukum', 'peraturan', 'legal drafting', 'puu')),
    ('T.04', 'Data, Informasi & Keprotokolan', ('data', 'informasi', 'sistem informasi', 'teknologi', 'digital', 'protokol', 'humas', 'keprotokolan', 'media')),
    ('T.05', 'SDM, Organisasi & Layanan Umum', ('sdm', 'kepegawaian', 'organisasi', 'talenta', 'layanan umum', 'arsip', 'kerumahtanggaan')),
    ('T.06', 'Program, Anggaran, Kinerja & Pengawasan Internal', ('program', 'anggaran', 'kinerja', 'renstra', 'iku', 'audit', 'pengawasan internal', 'keuangan')),
]


def _classify_skj_teknis_code(code_str, text_str):
    code_up = (code_str or '').strip().upper()
    if code_up in {'T.01', 'T.02', 'T.03', 'T.04', 'T.05', 'T.06'}:
        return code_up
    low = (text_str or '').lower()
    for t_code, _, kws in SKJ_TEKNIS_DOMAINS:
        if f'[{t_code.lower()}]' in low or t_code.lower() in low:
            return t_code
    for t_code, _, kws in SKJ_TEKNIS_DOMAINS:
        if any(kw in low for kw in kws):
            return t_code
    return None


def _compute_skj_domain_summary(plan_items, hcdp_period=None):
    buckets = {
        code: {
            'code': code,
            'name': name,
            'idp_items_count': 0,
            'target_jp': 0,
            'realized_jp': 0,
            'hcdp_needs_count': 0,
        }
        for code, name, _ in SKJ_TEKNIS_DOMAINS
    }
    for it in plan_items:
        comp_code = it.competency.code if it.competency else ''
        comp_text = f"{it.competency.name if it.competency else ''} {it.competency_description or ''} {it.learning_goal or ''}"
        matched = _classify_skj_teknis_code(comp_code, comp_text)
        if matched and matched in buckets:
            b = buckets[matched]
            b['idp_items_count'] += 1
            b['target_jp'] += int(it.target_jp or 0)
            b['realized_jp'] += int(it.realized_jp or 0)
    if hcdp_period:
        for need in HCDPCompetencyNeed.objects.filter(mandate__hcdp_period=hcdp_period).select_related('competency'):
            comp_code = need.competency.code if need.competency else ''
            comp_text = f"{need.competency.name if need.competency else ''} {need.competency_name or ''} {need.gap_description or ''}"
            matched = _classify_skj_teknis_code(comp_code, comp_text)
            if matched and matched in buckets:
                buckets[matched]['hcdp_needs_count'] += 1
    return list(buckets.values())


def _get_deduplicated_published_courses(limit=150):
    """Ambil daftar kursus terbit yang bersih dari judul uji coba dan duplikat judul."""
    import re
    raw_qs = Course.objects.filter(platform_status='Published').order_by('title', '-total_jam_pelatihan', '-id')
    seen_titles = set()
    cleaned = []
    for c in raw_qs:
        title_norm = re.sub(r'\s+', ' ', (c.title or '').strip().lower())
        if not title_norm or title_norm in seen_titles:
            continue
        if any(tok in title_norm for tok in ('test course', 'xtoscorm', 'uji coba')):
            continue
        seen_titles.add(title_norm)
        cleaned.append(c)
        if len(cleaned) >= limit:
            break
    return cleaned


def _resolve_job_skj_standard(user, profile_snap=None):
    """Cocokkan jabatan pegawai dengan Standar Kompetensi Jabatan (Persesjen 5/2023)."""
    import re
    snap = profile_snap or _build_profile_snapshot(user)
    jabatan = (snap.get('jabatan') or '').strip()
    if not jabatan:
        return None
    norm = re.sub(r'\s+', ' ', jabatan.lower()).strip()

    exact = JobCompetencyStandard.objects.filter(is_active=True, normalized_title=norm).first()
    if exact:
        return {
            'matched': True,
            'match_type': 'exact',
            'job_title': exact.job_title,
            'job_group': exact.job_group,
            'job_code': exact.job_code,
            'summary': exact.summary,
            'competency_levels': exact.competency_levels or [],
            'required_trainings': exact.required_trainings or {},
            'recommended_courses': list(
                exact.recommended_courses.filter(platform_status='Published')
                .values('id', 'title', 'total_jam_pelatihan')
            ),
            'source_regulation': exact.source_regulation,
        }

    stop_words = {
        'dan', 'di', 'pada', 'atau', 'yang', 'serta', 'untuk', 'dalam',
        'ahli', 'pertama', 'muda', 'madya', 'utama', 'terampil', 'mahir', 'penyelia',
        'bagian', 'subbagian', 'biro', 'pusat', 'deputi', 'sekretariat', 'jenderal',
    }
    jab_tokens = {t for t in re.findall(r'[a-z0-9]+', norm) if len(t) >= 3 and t not in stop_words}
    unit_tokens = {
        t for t in re.findall(r'[a-z0-9]+', (snap.get('unit_kerja') or '').lower())
        if len(t) >= 4 and t not in stop_words
    }
    if not jab_tokens:
        return None

    best_obj = None
    best_score = 0.0
    for row in JobCompetencyStandard.objects.filter(is_active=True).only(
        'id', 'job_title', 'normalized_title', 'job_group', 'job_code',
        'summary', 'competency_levels', 'required_trainings', 'source_regulation'
    ):
        row_tokens = {t for t in re.findall(r'[a-z0-9]+', row.normalized_title or '') if len(t) >= 3 and t not in stop_words}
        if not row_tokens:
            continue
        overlap = len(jab_tokens & row_tokens)
        if overlap == 0:
            continue
        score = overlap * 3.0 + len(unit_tokens & row_tokens) * 1.0 - abs(len(jab_tokens) - len(row_tokens)) * 0.25
        if score > best_score:
            best_score = score
            best_obj = row

    if not best_obj or best_score < 2.5:
        return None

    return {
        'matched': True,
        'match_type': 'similar',
        'job_title': best_obj.job_title,
        'job_group': best_obj.job_group,
        'job_code': best_obj.job_code,
        'summary': best_obj.summary,
        'competency_levels': best_obj.competency_levels or [],
        'required_trainings': best_obj.required_trainings or {},
        'recommended_courses': list(
            best_obj.recommended_courses.filter(platform_status='Published')
            .values('id', 'title', 'total_jam_pelatihan')
        ),
        'source_regulation': best_obj.source_regulation,
    }


def _fetch_simantap_snapshot(user):
    nip = getattr(user, 'nip', None)
    if not nip:
        return {}
    profile = getattr(user, 'profile', None)
    try:
        from api.simantap_service import build_competency_gap_report
        return build_competency_gap_report(
            nip=nip,
            asn_jenjang_jabatan=getattr(profile, 'asn_jenjang_jabatan', None),
            force_refresh=False,
        )
    except Exception:
        return {}


def _resolve_supervisor_user(user):
    profile = getattr(user, 'profile', None)
    atasan_nip = getattr(profile, 'atasan_nip', None) if profile else None
    if not atasan_nip:
        return None
    return User.objects.filter(nip=atasan_nip).first()


def _send_corpu_notification(user, title, message):
    if not user:
        return
    try:
        Notification.objects.create(
            user=user,
            type='IDP_CORPU',
            title=title,
            message=message,
            seen=False,
        )
    except Exception:
        pass


def _log_corpu_activity(user, action_code, title, description, related_id='', metadata=None):
    if not user:
        return
    try:
        ActivityLog.objects.create(
            user=user,
            activity_type='corpu_governance',
            role_at_time=getattr(user, 'current_role', None) or 'student',
            title=title[:255],
            description=description,
            related_content_id=str(related_id),
            metadata={'corpu_action': action_code, **(metadata or {})},
            is_verified=True,
        )
    except Exception:
        pass


class IDPPeriodViewSet(viewsets.ModelViewSet):
    """Periode Tahunan IDP (bisa dibaca semua pegawai, dikelola Admin/HCDP Manager)."""
    authentication_classes = [JWTAuthentication]
    serializer_class = IDPPeriodSerializer

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [IsAuthenticated()]
        return [IsHCDPManager()]

    def get_queryset(self):
        qs = IDPPeriod.objects.select_related('hcdp_period').order_by('-year')
        if self.request.method == 'GET' and self.request.query_params.get('active_only') == 'true':
            qs = qs.filter(is_active=True)
        return qs

    @action(detail=False, methods=['post'], url_path='send-reminders', permission_classes=[IsHCDPManager])
    def send_reminders(self, request):
        """Memicu pengingat otomatis penyusunan IDP, Dialog Kinerja Atasan, & Evaluasi Triwulanan."""
        summary = dispatch_idp_reminders(
            year=request.data.get('year'),
            quarter=request.data.get('quarter'),
            mode=request.data.get('mode', 'all'),
            dry_run=_parse_bool(request.data.get('dry_run'), False),
            actor=request.user,
            cooldown_days=int(request.data.get('cooldown_days', 7)),
        )
        if summary.get('error'):
            return Response(summary, status=status.HTTP_404_NOT_FOUND)
        return Response(summary)


def _build_previous_idp_summary(user, current_year):
    """Meringkas capaian IDP tahun sebelumnya serta daftar butir yang belum tuntas untuk carry-over."""
    if not current_year:
        return None
    prev_idp = (
        EmployeeIDP.objects.filter(user=user, period__year__lt=current_year)
        .select_related('period')
        .prefetch_related('plan_items', 'quarterly_evaluations')
        .order_by('-period__year')
        .first()
    )
    if not prev_idp:
        prev_period = IDPPeriod.objects.filter(year__lt=current_year).order_by('-year').first()
        if not prev_period:
            return None
        cert_prev_jp = int(
            Certificate.objects.filter(
                user=user,
                is_valid=True,
                date__year=prev_period.year,
            ).exclude(integrity_status='rejected').aggregate(
                s=Sum('course__total_jam_pelatihan')
            )['s'] or 0
        )
        return {
            'idp_id': None,
            'is_manual_baseline': True,
            'year': prev_period.year,
            'status': 'MANUAL_ARCHIVE',
            'status_display': 'Manual / Luring (Referensi HCDP)',
            'target_jp': 20,
            'realized_jp': cert_prev_jp,
            'avg_l3': None,
            'avg_l4': None,
            'unfinished_items_count': 0,
            'auto_eval_text': (
                f"IDP Tahun {prev_period.year} disusun secara manual/luring dan telah dikonsolidasikan ke RAP Unit Kerja "
                f"serta HCDP 2025–2029 (capaian kursus LMS {prev_period.year}: {cert_prev_jp} JP). "
                f"Pelaksanaan penuh modul IDP digital dimulai pada siklus {current_year}."
            ),
            'unfinished_items': [],
        }

    items = list(prev_idp.plan_items.all())
    target_jp = sum(int(x.target_jp or 0) for x in items)
    realized_jp = sum(int(x.realized_jp or 0) for x in items)
    unfinished = [x for x in items if not x.evidence_verified and not x.is_completed]

    evals = list(prev_idp.quarterly_evaluations.all())
    l3_vals = [x.kirkpatrick_l3_behavior_score for x in evals if x.kirkpatrick_l3_behavior_score]
    l4_vals = [x.kirkpatrick_l4_impact_score for x in evals if x.kirkpatrick_l4_impact_score]
    avg_l3 = round(sum(l3_vals) / len(l3_vals), 1) if l3_vals else None
    avg_l4 = round(sum(l4_vals) / len(l4_vals), 1) if l4_vals else None

    l3_l4_text = (
        f", Rata-rata Skor Atasan L3: {avg_l3}/5 & L4: {avg_l4}/5"
        if (avg_l3 is not None or avg_l4 is not None)
        else ""
    )
    auto_eval_text = (
        f"Capaian IDP Tahun {prev_idp.period.year} ({prev_idp.get_status_display()}): "
        f"Realisasi {realized_jp}/{target_jp} JP{l3_l4_text}. "
        + (
            f"Terdapat {len(unfinished)} butir rencana yang belum tuntas untuk ditindaklanjuti pada siklus {current_year}."
            if unfinished
            else f"Seluruh butir rencana tahun {prev_idp.period.year} telah tuntas; lanjutkan penguatan kompetensi lanjutan di tahun {current_year}."
        )
    )

    return {
        'idp_id': prev_idp.id,
        'year': prev_idp.period.year,
        'status': prev_idp.status,
        'status_display': prev_idp.get_status_display(),
        'target_jp': target_jp,
        'realized_jp': realized_jp,
        'avg_l3': avg_l3,
        'avg_l4': avg_l4,
        'unfinished_items_count': len(unfinished),
        'auto_eval_text': auto_eval_text,
        'unfinished_items': [
            {
                'id': x.id,
                'competency_description': x.competency_description,
                'method': x.method,
                'target_jp': x.target_jp,
            }
            for x in unfinished
        ],
    }


def _carry_over_unfinished_items(target_idp, prev_idp):
    """Menyalin butir rencana tahun sebelumnya yang belum tuntas ke IDP baru tanpa duplikasi."""
    if not target_idp or not prev_idp:
        return 0
    existing_descs = {
        (x.competency_description or '').strip().lower()
        for x in target_idp.plan_items.all()
    }
    added = 0
    for src in prev_idp.plan_items.all():
        if src.evidence_verified or src.is_completed:
            continue
        desc_key = (src.competency_description or '').strip().lower()
        if desc_key in existing_descs:
            continue
        IDPPlanItem.objects.create(
            idp=target_idp,
            relevance_code=src.relevance_code or '3.2',
            learning_goal=src.learning_goal,
            learning_output=src.learning_output,
            competency_category=src.competency_category,
            competency=src.competency,
            competency_description=src.competency_description,
            method=src.method,
            pathway=src.pathway,
            learning_source=src.learning_source,
            linked_course=src.linked_course,
            linked_forum_topic=src.linked_forum_topic,
            planned_timeframe=f"Triwulan I {target_idp.period.year}",
            proposed_level=src.proposed_level,
            priority='TINGGI',
            target_jp=src.target_jp,
        )
        existing_descs.add(desc_key)
        added += 1
    return added


class EmployeeIDPMyWorkspaceAPIView(APIView):
    """
    Endpoint utama Portal IDP Pegawai (/student/idp/):
    Mengembalikan periode aktif, dokumen IDP pegawai, arah HCDP, IKU unit,
    gap SIMANTAP, kamus kompetensi teknis, dan katalog kursus LMS.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request):
        user = request.user
        periods = IDPPeriod.objects.all().order_by('-year')
        if not periods.exists():
            # Auto-create default current year period if none exists yet
            from datetime import date
            yr = date.today().year
            hcdp = HCDPPeriod.objects.filter(start_year__lte=yr, end_year__gte=yr).first() or HCDPPeriod.objects.first()
            IDPPeriod.objects.get_or_create(
                year=yr,
                defaults={
                    'title': f'Siklus IDP ASN Setjen DPD RI Tahun {yr}',
                    'hcdp_period': hcdp,
                    'priority_direction': 'Penguatan Kompetensi Digital, Legislasi, Tata Kelola Anggaran, dan Pelayanan Publik.',
                    'is_active': True,
                },
            )
            periods = IDPPeriod.objects.all().order_by('-year')

        period_id = request.query_params.get('period_id')
        selected_period = (
            periods.filter(id=period_id).first()
            if period_id
            else (periods.filter(is_active=True).first() or periods.first())
        )
        is_period_archived = bool(selected_period and not selected_period.is_active)

        idp = EmployeeIDP.objects.filter(period=selected_period, user=user).prefetch_related(
            'plan_items__linked_course',
            'plan_items__competency',
            'dialogs__created_by',
        ).first() if selected_period else None

        profile = getattr(user, 'profile', None)
        org_unit = profile.organization_unit if profile else None
        live_profile_snapshot = _build_profile_snapshot(user)
        live_simantap = _fetch_simantap_snapshot(user)

        if idp and not is_period_archived and idp.status in ('DRAFT', 'REVISION_REQUESTED'):
            live_supervisor = _resolve_supervisor_user(user)
            update_fields = []
            if idp.profile_snapshot != live_profile_snapshot:
                idp.profile_snapshot = live_profile_snapshot
                update_fields.append('profile_snapshot')
            if idp.organization_unit_id != (org_unit.id if org_unit else None):
                idp.organization_unit = org_unit
                update_fields.append('organization_unit')
            if idp.supervisor_id != (live_supervisor.id if live_supervisor else None):
                idp.supervisor = live_supervisor
                update_fields.append('supervisor')
            if live_simantap and idp.analysis_4_1_simantap_snapshot != live_simantap:
                idp.analysis_4_1_simantap_snapshot = live_simantap
                update_fields.append('analysis_4_1_simantap_snapshot')
            if update_fields:
                idp.save(update_fields=update_fields + ['updated_at'])

        # Pre-fetch SIMANTAP gap (cached 10m in simantap_service)
        simantap_report = live_simantap or (idp.analysis_4_1_simantap_snapshot if idp else {})

        # HCDP strategic mandates & programs relevant to period
        hcdp_mandates = []
        hcdp_programs = []
        if selected_period and selected_period.hcdp_period:
            mandates_qs = StrategicMandate.objects.filter(
                hcdp_period=selected_period.hcdp_period
            ).select_related('responsible_unit', 'iku').order_by('id')
            hcdp_mandates = [
                {
                    'id': m.id,
                    'scope': m.scope,
                    'scope_display': m.get_scope_display(),
                    'mandate_text': m.mandate_title,
                    'learning_problem': m.learning_problem,
                    'responsible_unit_name': m.responsible_unit.name if m.responsible_unit else 'Instansi (Setjen)',
                    'iku_id': m.iku_id,
                    'iku_title': m.iku.title if m.iku else '',
                }
                for m in mandates_qs
            ]
            progs = HCDPLearningProgram.objects.filter(
                competency_need__mandate__hcdp_period=selected_period.hcdp_period
            ).select_related('competency_need__mandate', 'linked_course', 'linked_forum_topic')[:100]
            hcdp_programs = HCDPLearningProgramSerializer(progs, many=True).data

        # Live JP Compliance & Subordinate Stats for current user
        target_year = selected_period.year if selected_period else timezone.localdate().year
        cert_jp = int(
            Certificate.objects.filter(
                user=user,
                is_valid=True,
                date__year=target_year,
            ).exclude(integrity_status='rejected').aggregate(
                s=Sum('course__total_jam_pelatihan')
            )['s'] or 0
        )
        external_idp_jp = int(
            IDPPlanItem.objects.filter(
                idp__user=user,
                idp__period__year=target_year,
                evidence_verified=True,
                linked_course__isnull=True,
            ).aggregate(s=Sum('realized_jp'))['s'] or 0
        )
        total_live_jp = cert_jp + external_idp_jp
        subordinate_count = 0
        subordinate_pending_count = 0
        if getattr(user, 'nip', None):
            sub_users = User.objects.filter(profile__atasan_nip=user.nip, is_active=True)
            subordinate_count = sub_users.count()
        if selected_period:
            subordinate_pending_count = _count_supervisor_pending_idps(user, selected_period)

        # Hierarchical unit lineage via OrganizationUnit.parent chain (plus unor_induk fallback)
        effective_unit = org_unit or (idp.organization_unit if idp else None)
        relevant_unit_ids = []
        if effective_unit:
            seen_unit_ids = set()
            curr_unit = effective_unit
            for _ in range(12):
                if not curr_unit or curr_unit.id in seen_unit_ids:
                    break
                seen_unit_ids.add(curr_unit.id)
                relevant_unit_ids.append(curr_unit.id)
                if not curr_unit.parent_id:
                    break
                curr_unit = OrganizationUnit.objects.filter(id=curr_unit.parent_id).first()

            # Fallback: include unit_organisasi_induk if not already in parent chain
            induk_name = (live_profile_snapshot.get('unit_organisasi_induk') or '').strip()
            if induk_name:
                for u_match in OrganizationUnit.objects.filter(name__iexact=induk_name)[:3]:
                    if u_match.id not in seen_unit_ids:
                        seen_unit_ids.add(u_match.id)
                        relevant_unit_ids.append(u_match.id)

            # Legacy name-token fallback only if unit still has no parent in SOTK
            if not effective_unit.parent_id:
                unit_name_low = (effective_unit.name or '').lower()
                for prefix in ('subbagian pengembangan kapasitas ', 'subbagian ', 'subbidang ', 'seksi '):
                    if unit_name_low.startswith(prefix):
                        core_part = unit_name_low[len(prefix):].strip()
                        if len(core_part) >= 6:
                            for u_match in OrganizationUnit.objects.filter(name__icontains=core_part)[:5]:
                                if u_match.id not in seen_unit_ids:
                                    seen_unit_ids.add(u_match.id)
                                    relevant_unit_ids.append(u_match.id)
                        break

        # IKU list for selected year (always include all STRATEGIS & PROGRAM level Renstra goals + unit lineage)
        ikus_qs = UnitIKU.objects.filter(year=selected_period.year, is_active=True) if selected_period else UnitIKU.objects.none()
        if relevant_unit_ids:
            ikus_qs = ikus_qs.filter(
                Q(level__in=('STRATEGIS', 'PROGRAM')) | Q(organization_unit_id__in=relevant_unit_ids) | Q(organization_unit__isnull=True)
            )

        # Technical Competency Dictionary
        comp_qs = (
            CompetencyDictionary.objects.filter(is_active=True)
            .prefetch_related('target_rumpuns', 'target_job_standards')
            .order_by('category', 'code')[:100]
        )

        # Published LMS Courses (deduplicated & excluding test courses)
        courses = _get_deduplicated_published_courses(limit=150)
        forum_topics = ForumTopic.objects.select_related('category').order_by('-updated_at')[:80]

        profile_snap = _build_profile_snapshot(user)
        job_skj_standard = _resolve_job_skj_standard(user, profile_snap)

        previous_idp_summary = _build_previous_idp_summary(user, selected_period.year) if selected_period else None

        return Response({
            'periods': IDPPeriodSerializer(periods, many=True).data,
            'selected_period': IDPPeriodSerializer(selected_period).data if selected_period else None,
            'is_period_archived': is_period_archived,
            'previous_idp_summary': previous_idp_summary,
            'idp': EmployeeIDPSerializer(idp).data if idp else None,
            'profile_snapshot': profile_snap,
            'job_skj_standard': job_skj_standard,
            'simantap_report': simantap_report,
            'live_stats': {
                'year': target_year,
                'cert_jp': cert_jp,
                'external_idp_jp': external_idp_jp,
                'total_jp': total_live_jp,
                'target_min_jp': 20,
                'jp_progress_pct': min(100, round((total_live_jp / 20) * 100, 1)),
                'subordinate_count': subordinate_count,
                'subordinate_pending_count': subordinate_pending_count,
            },
            'hcdp_mandates': hcdp_mandates,
            'hcdp_programs': hcdp_programs,
            'relevant_unit_ids': relevant_unit_ids,
            'ikus': UnitIKUSerializer(ikus_qs, many=True).data,
            'competencies': CompetencyDictionarySerializer(comp_qs, many=True).data,
            'courses': CourseSimpleSerializer(courses, many=True).data,
            'forum_topics': ForumTopicSimpleSerializer(forum_topics, many=True).data,
        })


class EmployeeIDPViewSet(viewsets.ModelViewSet):
    """CRUD & Aksi Workflow Dokumen IDP Pegawai ASN."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]
    serializer_class = EmployeeIDPSerializer

    def get_queryset(self):
        user = self.request.user
        return EmployeeIDP.objects.filter(user=user).select_related(
            'period', 'user', 'supervisor', 'organization_unit'
        ).prefetch_related('plan_items__linked_course', 'dialogs')

    def destroy(self, request, *args, **kwargs):
        idp = self.get_object()
        if not idp.period.is_active:
            return Response(
                {'error': f'Siklus IDP Tahun {idp.period.year} telah ditutup (Arsip Read-Only).'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if idp.status != 'DRAFT':
            return Response(
                {'error': 'Hanya dokumen IDP berstatus Draf yang dapat dibatalkan/dihapus.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        return super().destroy(request, *args, **kwargs)

    def perform_update(self, serializer):
        idp = serializer.instance
        if not idp.period.is_active:
            from rest_framework.exceptions import ValidationError
            raise ValidationError({'error': f'Siklus IDP Tahun {idp.period.year} telah ditutup (Arsip Read-Only).'})
        serializer.save()

    def create(self, request, *args, **kwargs):
        period_id = request.data.get('period')
        period = IDPPeriod.objects.filter(id=period_id).first()
        if not period:
            return Response({'error': 'Periode IDP tidak valid.'}, status=status.HTTP_400_BAD_REQUEST)
        if not period.is_active:
            return Response(
                {'error': f'Siklus IDP Tahun {period.year} telah ditutup (Arsip Read-Only) sehingga tidak dapat membuat draf baru.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        profile = getattr(request.user, 'profile', None)
        supervisor = _resolve_supervisor_user(request.user)
        org_unit = profile.organization_unit if profile else None
        prev_summary = _build_previous_idp_summary(request.user, period.year)
        profile_snap = _build_profile_snapshot(request.user)
        simantap_snap = _fetch_simantap_snapshot(request.user) or {}

        # Bangun rantai unit SOTK pegawai untuk auto-prefill Bagian B
        relevant_unit_ids = []
        if org_unit:
            seen_ids = set()
            curr_u = org_unit
            for _ in range(12):
                if not curr_u or curr_u.id in seen_ids:
                    break
                seen_ids.add(curr_u.id)
                relevant_unit_ids.append(curr_u.id)
                if not curr_u.parent_id:
                    break
                curr_u = OrganizationUnit.objects.filter(id=curr_u.parent_id).first()

        # 1.2 Referensi HCDP + Mandat unit terkait
        hcdp_ref_parts = []
        if period.hcdp_period:
            hcdp_ref_parts.append(f"HCDP Setjen DPD RI 2025-2029 ({period.hcdp_period.title})")
            mandate_qs = StrategicMandate.objects.filter(hcdp_period=period.hcdp_period).select_related('responsible_unit')
            matched_mandate = (
                mandate_qs.filter(responsible_unit_id__in=relevant_unit_ids).first()
                if relevant_unit_ids else None
            ) or mandate_qs.first()
            if matched_mandate:
                unit_lbl = matched_mandate.responsible_unit.name if matched_mandate.responsible_unit else '-'
                hcdp_ref_parts.append(f"[Mandat HCDP] {matched_mandate.mandate_title} ({unit_lbl})")

        # 2.3 -> 2.2 -> 2.1 Cascading IKU Renstra berbasis unit SOTK
        year_ikus = list(UnitIKU.objects.filter(year=period.year, is_active=True).select_related('parent_iku'))
        iku_by_id = {x.id: x for x in year_ikus}
        unit_rank = {uid: idx for idx, uid in enumerate(relevant_unit_ids)}
        kegiatan_ikus = sorted(
            [x for x in year_ikus if x.level == 'KEGIATAN'],
            key=lambda x: unit_rank.get(x.organization_unit_id, 999),
        )
        program_ikus = sorted(
            [x for x in year_ikus if x.level == 'PROGRAM'],
            key=lambda x: unit_rank.get(x.organization_unit_id, 999),
        )
        strategis_ikus = [x for x in year_ikus if x.level == 'STRATEGIS']

        sk_obj = kegiatan_ikus[0] if kegiatan_ikus else None
        sp_obj = (iku_by_id.get(sk_obj.parent_iku_id) if sk_obj and sk_obj.parent_iku_id else None) or (program_ikus[0] if program_ikus else None)
        ss_obj = (iku_by_id.get(sp_obj.parent_iku_id) if sp_obj and sp_obj.parent_iku_id else None) or (strategis_ikus[0] if strategis_ikus else None)

        # 3.2 & 5.2 dari SIMANTAP Kinerja & Talenta
        kt = simantap_snap.get('kinerja_talenta') or {}
        skp_info = kt.get('skp') or {}
        eval_lines = []
        if prev_summary and prev_summary.get('auto_eval_text'):
            eval_lines.append(prev_summary['auto_eval_text'])
        predikat = skp_info.get('predikat')
        if predikat and predikat != 'Belum Dinilai':
            nilai_skp = skp_info.get('nilai')
            nilai_kin = kt.get('nilai_kinerja')
            line = f"Predikat SKP Terakhir (SIMANTAP): {predikat}"
            if nilai_skp is not None:
                line += f" (Skor SKP {nilai_skp})"
            if nilai_kin is not None:
                line += f" | Nilai Kinerja SIMANTAP: {nilai_kin}"
            eval_lines.append(line)

        import re as _re
        kotak_raw = str(kt.get('kotak_talenta') or '').strip()
        kotak_match = _re.search(r'\d+', kotak_raw)
        kotak_num = int(kotak_match.group(0)) if kotak_match else None
        is_mapped_talent = bool(kt.get('is_mapped'))
        nilai_pot = kt.get('nilai_potensial')
        nilai_kin = kt.get('nilai_kinerja')

        if not is_mapped_talent or kotak_num is None or nilai_pot is None:
            talent_line = 'Belum Pemetaan'
        elif kotak_num == 9:
            talent_line = 'Talent Pool / Suksesor'
        elif kotak_num in (7, 8):
            talent_line = 'Kinerja Optimal'
        else:
            talent_line = f'Sudah Pemetaan (Kotak {kotak_num})'

        # 4.2 Self-Assessment awal dari gap SIMANTAP atau SKJ teknis
        sa_manajerial, sa_soskul, sa_teknis = [], [], []
        for item in (simantap_snap.get('items') or []):
            if item.get('status') is False or item.get('is_met') is False or (item.get('gap') is not None and item.get('gap') < 0):
                cat = str(item.get('category') or item.get('jenis') or '').upper()
                lbl = f"{item.get('name') or item.get('competency_name') or 'Kompetensi'} (Gap SIMANTAP)"
                if 'MANAJERIAL' in cat:
                    sa_manajerial.append(lbl)
                elif 'SOS' in cat:
                    sa_soskul.append(lbl)
                else:
                    sa_teknis.append(lbl)
        if not sa_teknis:
            job_skj = _resolve_job_skj_standard(request.user, profile_snap) or {}
            teknis_lvls = [
                tc for tc in (job_skj.get('competency_levels') or [])
                if isinstance(tc, dict) and tc.get('name') and 'TEKNIS' in str(tc.get('category') or 'TEKNIS').upper()
            ]
            for tc in teknis_lvls[:2]:
                sa_teknis.append(f"[{tc.get('code', 'SKJ')}] {tc.get('name')} (Target Level {tc.get('level', '-')})")

        idp, created = EmployeeIDP.objects.get_or_create(
            period=period,
            user=request.user,
            defaults={
                'supervisor': supervisor,
                'organization_unit': org_unit,
                'profile_snapshot': profile_snap,
                'analysis_1_1_org_learning': period.priority_direction or '',
                'analysis_1_2_hcdp_ref': '\n'.join(hcdp_ref_parts),
                'analysis_2_1_strategic_goal': f"[{ss_obj.code}] {ss_obj.title}" if ss_obj else '',
                'analysis_2_2_program_goal': f"[{sp_obj.code}] {sp_obj.title}" if sp_obj else '',
                'analysis_2_3_activity_goal': f"[{sk_obj.code}] {sk_obj.title}" if sk_obj else '',
                'analysis_3_2_last_eval': '\n'.join(eval_lines),
                'analysis_4_1_simantap_snapshot': simantap_snap,
                'analysis_4_2_self_assessment': {
                    'manajerial': '\n'.join(sa_manajerial),
                    'soskul': '\n'.join(sa_soskul),
                    'teknis': '\n'.join(sa_teknis[:3]),
                },
                'analysis_5_2_talent_info': talent_line,
            },
        )
        if request.data.get('carry_over_unfinished') and prev_summary:
            prev_idp = EmployeeIDP.objects.filter(id=prev_summary['idp_id'], user=request.user).prefetch_related('plan_items').first()
            _carry_over_unfinished_items(idp, prev_idp)
            idp.refresh_from_db()

        return Response(
            EmployeeIDPSerializer(idp).data,
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )

    @action(detail=True, methods=['post'], url_path='carry-over')
    def carry_over(self, request, pk=None):
        """Menyalin butir rencana tahun sebelumnya yang belum tuntas ke IDP tahun berjalan."""
        idp = self.get_object()
        if not idp.period.is_active:
            return Response(
                {'error': f'Siklus IDP Tahun {idp.period.year} telah ditutup (Arsip Read-Only).'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if idp.status not in ('DRAFT', 'REVISION_REQUESTED'):
            return Response(
                {'error': 'Carry-over butir hanya dapat dilakukan saat IDP berstatus Draf atau Revisi.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        prev_idp = (
            EmployeeIDP.objects.filter(user=request.user, period__year__lt=idp.period.year)
            .prefetch_related('plan_items')
            .order_by('-period__year')
            .first()
        )
        if not prev_idp:
            return Response({'error': 'Tidak ditemukan dokumen IDP tahun sebelumnya.'}, status=status.HTTP_404_NOT_FOUND)
        added = _carry_over_unfinished_items(idp, prev_idp)
        idp.refresh_from_db()
        return Response({'added_count': added, 'idp': EmployeeIDPSerializer(idp).data})

    @action(detail=True, methods=['post'], url_path='submit-supervisor')
    def submit_supervisor(self, request, pk=None):
        idp = self.get_object()
        if not idp.period.is_active:
            return Response(
                {'error': f'Siklus IDP Tahun {idp.period.year} telah ditutup (Arsip Read-Only).'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if idp.status not in ('DRAFT', 'REVISION_REQUESTED'):
            return Response({'error': 'IDP sudah diajukan atau sedang diverifikasi.'}, status=status.HTTP_400_BAD_REQUEST)
        if not idp.plan_items.exists():
            return Response({'error': 'Tambahkan minimal 1 butir rencana pengembangan kompetensi sebelum mengajukan.'}, status=status.HTTP_400_BAD_REQUEST)

        total_jp = sum(int(x.target_jp or 0) for x in idp.plan_items.all())
        if total_jp < 20:
            return Response(
                {'error': f'Total target rencana pembelajaran saat ini {total_jp} JP, masih di bawah batas minimal 20 JP/tahun. Lengkapi rencana di Bagian C.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        sa = idp.analysis_4_2_self_assessment or {}
        has_bagian_b = any([
            (idp.analysis_1_1_org_learning or '').strip(),
            (idp.analysis_1_2_hcdp_ref or '').strip(),
            (idp.analysis_2_1_strategic_goal or '').strip(),
            (idp.analysis_2_2_program_goal or '').strip(),
            (idp.analysis_2_3_activity_goal or '').strip(),
            (idp.analysis_3_1_current_skp or '').strip(),
            (idp.analysis_3_2_last_eval or '').strip(),
            bool(idp.analysis_4_1_simantap_snapshot),
            bool((sa.get('manajerial') or '').strip() or (sa.get('soskul') or '').strip() or (sa.get('teknis') or '').strip()),
            (idp.analysis_5_1_career_overview or '').strip(),
            (idp.analysis_5_2_talent_info or '').strip(),
            (idp.analysis_5_3_career_comp_need or '').strip(),
        ])
        if not has_bagian_b:
            return Response(
                {'error': 'Lengkapi minimal 1 pilar Diagnosis Kebutuhan (Bagian B) sebelum mengajukan IDP.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Refresh supervisor, unit, and profile snapshot from live profile
        resolved_sup = _resolve_supervisor_user(request.user)
        if resolved_sup:
            idp.supervisor = resolved_sup
        if not idp.supervisor:
            return Response(
                {'error': 'Atasan Langsung belum diatur. Perbarui Atasan Langsung pada Edit Profil → Tab Kepegawaian DPD RI sebelum mengajukan IDP.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        user_profile = getattr(request.user, 'profile', None)
        if user_profile and getattr(user_profile, 'organization_unit', None):
            idp.organization_unit = user_profile.organization_unit
        idp.profile_snapshot = _build_profile_snapshot(request.user)

        idp.status = 'SUBMITTED_TO_SUPERVISOR'
        idp.submitted_at = timezone.now()
        idp.save(update_fields=['supervisor', 'organization_unit', 'profile_snapshot', 'status', 'submitted_at', 'updated_at'])
        _send_corpu_notification(
            idp.supervisor,
            f"Pengajuan IDP Baru: {request.user.full_name or request.user.username}",
            f"Pegawai mengajukan draf IDP Tahun {idp.period.year} untuk dilaksanakan Dialog Kinerja.",
        )
        _log_corpu_activity(request.user, 'idp_submit', f'Ajukan IDP {idp.period.year}', f'{request.user.full_name or request.user.username} mengajukan IDP ke Atasan.', idp.id)
        return Response(EmployeeIDPSerializer(idp).data)

    @action(detail=True, methods=['post'], url_path='ai-recommend')
    def ai_recommend(self, request, pk=None):
        """
        Penilaian Mandiri Berbasis Kecerdasan Buatan (Kepka LAN 605/2025 Bab II.A.2):
        Menganalisis gap SIMANTAP + Kamus Kompetensi + Katalog Kursus LMS.
        """
        idp = self.get_object()
        simantap = idp.analysis_4_1_simantap_snapshot or _fetch_simantap_snapshot(request.user)
        deficits = []
        for group_key in ('manajerial_soskul', 'potensi_talenta'):
            group = simantap.get(group_key)
            items = group if isinstance(group, list) else (group.get('items', []) if isinstance(group, dict) else [])
            for item in items:
                if item.get('status') == 'kurang' or (item.get('gap') is not None and item.get('gap') < 0):
                    std_val = item.get('standar_minimal') if item.get('standar_minimal') is not None else item.get('standar')
                    deficits.append(f"{item.get('nama')} (Nilai: {item.get('nilai')}, Standar: {std_val}, Gap: {item.get('gap')})")

        unique_courses = [
            {'id': c.id, 'title': c.title, 'total_jam_pelatihan': c.total_jam_pelatihan}
            for c in _get_deduplicated_published_courses(limit=100)
        ]

        # Rank courses by HCDP alignment + keyword match with SIMANTAP deficits & profile unit/jabatan
        hcdp_linked_ids = set(
            HCDPLearningProgram.objects.filter(linked_course__isnull=False).values_list('linked_course_id', flat=True)
        )
        snap = idp.profile_snapshot or _build_profile_snapshot(request.user)
        job_skj = _resolve_job_skj_standard(request.user, snap)
        skj_teknis = [
            c for c in (job_skj.get('competency_levels') if job_skj else [])
            if c.get('category') == 'TEKNIS'
        ]
        skj_trainings = (job_skj.get('required_trainings') or {}) if job_skj else {}
        skj_course_ids = {c['id'] for c in (job_skj.get('recommended_courses') or []) if c.get('id')} if job_skj else set()
        context_tokens = set()
        for txt in (
            ' '.join(deficits),
            snap.get('jabatan', ''),
            snap.get('unit_kerja', ''),
            snap.get('unit_organisasi_induk', ''),
            ' '.join([c.get('name', '') for c in skj_teknis]),
            skj_trainings.get('teknis', ''),
            skj_trainings.get('fungsional', ''),
        ):
            for w in (txt or '').lower().split():
                if len(w) >= 4:
                    context_tokens.add(w)

        def _course_score(c):
            t = (c.get('title') or '').lower()
            score = 5 if c['id'] in skj_course_ids else 0
            score += 2 if c['id'] in hcdp_linked_ids else 0
            score += sum(1 for tok in context_tokens if tok in t)
            return score

        ranked_courses = sorted(unique_courses, key=lambda c: (-_course_score(c), c['title']))
        courses = ranked_courses[:4]
        recommendations = []

        # Build deterministic baseline recommendations from deficits & SKJ technical standards
        for d in deficits[:3]:
            recommendations.append({
                'kompetensi': d.split(' (')[0],
                'klasifikasi': 'MANAJERIAL',
                'metode': 'SOCIAL' if 'komunikasi' in d.lower() or 'kepemimpinan' in d.lower() else 'FORMAL',
                'jalur': 'COACHING' if 'komunikasi' in d.lower() else 'E_LEARNING',
                'alasan': f'Teridentifikasi kesenjangan pada hasil pemetaan SIMANTAP: {d}.',
            })
        for tc in skj_teknis[:2]:
            recommendations.append({
                'kompetensi': f"[{tc.get('code')}] {tc.get('name')} (Target Level {tc.get('level')})",
                'klasifikasi': 'TEKNIS',
                'metode': 'FORMAL',
                'jalur': 'PELATIHAN',
                'alasan': f"Diprasyaratkan pada Standar Kompetensi Jabatan ({job_skj.get('job_title')}) Persesjen 5/2023.",
            })

        # Optional Gemini AI enhancement if configured
        gemini_summary = ''
        gemini_key = getattr(settings, 'GEMINI_API_KEY', None)
        if gemini_key:
            try:
                import google.generativeai as genai
                genai.configure(api_key=gemini_key)
                model = genai.GenerativeModel('gemini-2.0-flash')
                course_titles = ', '.join([f"{c['title']} ({c['total_jam_pelatihan'] or 0} JP)" for c in courses[:15]])
                prompt = (
                    f"Anda adalah asisten ASN Corporate University Setjen DPD RI sesuai Kepka LAN 605/2025.\n"
                    f"Profil Pegawai: {idp.profile_snapshot}.\n"
                    f"Defisit Kompetensi SIMANTAP: {deficits or 'Tidak ada defisit signifikan'}.\n"
                    f"Kursus tersedia di LMS: {course_titles or 'Belum ada'}.\n"
                    f"Berikan ringkasan singkat (maksimal 4 poin) rekomendasi kompetensi prioritas dan metode belajar (Formal/Social/Experiential) dalam Bahasa Indonesia."
                )
                resp = model.generate_content(prompt)
                gemini_summary = getattr(resp, 'text', '') or ''
            except Exception:
                gemini_summary = ''

        if not gemini_summary:
            if deficits:
                gemini_summary = (
                    "Berdasarkan pemetaan SIMANTAP dan standar PermenpanRB 38/2017, "
                    f"terdapat {len(deficits)} aspek kompetensi yang perlu ditingkatkan: {'; '.join(deficits[:3])}. "
                    "Disarankan memadukan E-Learning/Pelatihan di LMSetjen DPD RI untuk penguatan pengetahuan "
                    "serta Coaching/Mentoring bersama atasan langsung untuk penerapan perilaku kerja."
                )
            else:
                gemini_summary = (
                    "Kompetensi Manajerial & Sosial Kultural Anda telah memenuhi standar minimal jabatan. "
                    "Fokuskan IDP tahun ini pada penguatan Kompetensi Teknis sesuai IKU unit kerja dan target minimal 20 JP melalui katalog kursus LMSetjen DPD RI."
                )

        return Response({
            'summary': gemini_summary,
            'deficits': deficits,
            'recommendations': recommendations,
            'suggested_courses': courses,
            'recommendation_basis': (
                'Disaring dari kursus terbit (non-uji coba), dideduplikasi judulnya, dan diprioritaskan berdasarkan '
                'tautan Program HCDP 2025-2029 serta kesesuaian kata kunci SIMANTAP/jabatan/unit.'
            ),
        })


class IDPPlanItemViewSet(viewsets.ModelViewSet):
    """CRUD Butir Rencana Pengembangan Kompetensi (Formulir 1 Bagian C) + Upload Bukti Eksternal/RPL."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]
    serializer_class = IDPPlanItemSerializer
    parser_classes = [JSONParser, MultiPartParser, FormParser]

    def get_queryset(self):
        user = self.request.user
        # Allow owner or supervisor of the IDP
        return IDPPlanItem.objects.filter(
            Q(idp__user=user) | Q(idp__supervisor=user) | Q(idp__user__profile__atasan_nip=user.nip or '__none__')
        ).select_related('idp', 'linked_course', 'competency')

    def _ensure_editable_item(self, item):
        if item.idp.user_id != self.request.user.id and not (self.request.user.is_staff or getattr(self.request.user, 'is_admin', False)):
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied('Hanya pemilik IDP yang dapat mengubah butir rencana ini.')
        if not item.idp.period.is_active:
            from rest_framework.exceptions import ValidationError
            raise ValidationError({'error': f'Siklus IDP Tahun {item.idp.period.year} telah ditutup (Arsip Read-Only).'})
        if item.idp.status not in ('DRAFT', 'REVISION_REQUESTED'):
            from rest_framework.exceptions import ValidationError
            raise ValidationError({'error': 'Butir rencana hanya dapat diubah saat IDP berstatus Draf atau Revisi.'})

    def perform_create(self, serializer):
        idp = serializer.validated_data.get('idp')
        if idp and not idp.period.is_active:
            from rest_framework.exceptions import ValidationError
            raise ValidationError({'error': f'Siklus IDP Tahun {idp.period.year} telah ditutup (Arsip Read-Only).'})
        serializer.save()

    def perform_update(self, serializer):
        self._ensure_editable_item(serializer.instance)
        serializer.save()

    def perform_destroy(self, instance):
        self._ensure_editable_item(instance)
        instance.delete()

    @action(detail=True, methods=['post'], url_path='upload-evidence')
    def upload_evidence(self, request, pk=None):
        import os
        item = self.get_object()
        if not item.idp.period.is_active:
            return Response(
                {'error': f'Siklus IDP Tahun {item.idp.period.year} telah ditutup (Arsip Read-Only).'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if item.idp.status != 'ACTIVE_SKP':
            return Response(
                {'error': 'Unggah bukti / RPL hanya dapat dilakukan setelah IDP berstatus Aktif di SKP (klik "Tandai Aktif di SKP" pada Langkah 5 / Bagian D).'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        uploaded = request.FILES.get('evidence_file')
        evidence_url = (request.data.get('evidence_url') or '').strip()
        evidence_notes = (request.data.get('evidence_notes') or '').strip()
        if not uploaded and not evidence_url:
            return Response({'error': 'Unggah file bukti atau masukkan tautan bukti terlebih dahulu.'}, status=status.HTTP_400_BAD_REQUEST)

        if uploaded:
            ext = os.path.splitext(uploaded.name or '')[1].lower()
            if ext not in ('.pdf', '.jpg', '.jpeg', '.png'):
                return Response(
                    {'error': 'Format file tidak didukung. Hanya file PDF, JPG, JPEG, atau PNG yang diperbolehkan.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if uploaded.size > 5 * 1024 * 1024:
                return Response(
                    {'error': 'Ukuran file terlalu besar (maksimal 5 MB).'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            head = uploaded.read(8)
            uploaded.seek(0)
            valid_magic = (
                (ext == '.pdf' and head.startswith(b'%PDF-'))
                or (ext in ('.jpg', '.jpeg') and head.startswith(b'\xff\xd8\xff'))
                or (ext == '.png' and head.startswith(b'\x89PNG\r\n\x1a\n'))
            )
            if not valid_magic:
                return Response(
                    {'error': 'Isi file tidak cocok dengan ekstensi yang diunggah (potensi file rusak atau tidak valid).'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if item.evidence_file:
                try:
                    item.evidence_file.delete(save=False)
                except Exception:
                    pass
            item.evidence_file = uploaded

        if evidence_url:
            item.evidence_url = evidence_url
        if 'evidence_notes' in request.data:
            item.evidence_notes = evidence_notes
        elif (item.evidence_notes or '').startswith('Ditolak oleh'):
            item.evidence_notes = ''
        item.evidence_verified = False
        item.evidence_verified_by = None
        if not item.is_completed:
            item.realized_jp = 0
        item.save()

        emp_name = item.idp.user.full_name or item.idp.user.username
        verifier_users = User.objects.filter(
            corpu_roles__role_type__in=('EXPERT_GROUP_MEMBER', 'EXPERT_GROUP_CHIEF', 'CLO'),
            corpu_roles__is_active=True,
        ).distinct()
        for vu in verifier_users:
            _send_corpu_notification(
                vu,
                f"Bukti RPL Baru Diunggah ({emp_name})",
                f"{emp_name} mengunggah bukti/RPL untuk butir '{item.competency_description}' ({item.target_jp} JP). Silakan telaah di menu Verifikasi IDP (Kel. Keahlian & CLO).",
            )

        return Response(IDPPlanItemSerializer(item).data)

    @action(detail=True, methods=['delete', 'post'], url_path='delete-evidence')
    def delete_evidence(self, request, pk=None):
        item = self.get_object()
        if item.idp.user_id != request.user.id and not is_super_admin_user(request.user):
            return Response({'error': 'Anda tidak berwenang menghapus bukti ini.'}, status=status.HTTP_403_FORBIDDEN)
        if not item.idp.period.is_active:
            return Response(
                {'error': f'Siklus IDP Tahun {item.idp.period.year} telah ditutup (Arsip Read-Only).'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if item.evidence_verified:
            return Response(
                {'error': 'Bukti yang sudah disahkan oleh KK/CLO tidak dapat dihapus.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if item.evidence_file:
            try:
                item.evidence_file.delete(save=False)
            except Exception:
                pass
        item.evidence_file = None
        item.evidence_url = ''
        item.evidence_notes = ''
        item.evidence_verified = False
        item.evidence_verified_by = None
        if not item.is_completed:
            item.realized_jp = 0
        item.save()
        return Response(IDPPlanItemSerializer(item).data)


class SupervisorIDPViewSet(viewsets.ViewSet):
    """Portal Atasan Langsung: Daftar Bawahan, Pencatatan Dialog Kinerja, & Persetujuan IDP."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def _get_subordinate_idps(self, user, period_id=None):
        nip = getattr(user, 'nip', None)
        q_filter = Q(supervisor=user)
        if nip:
            q_filter |= Q(user__profile__atasan_nip=nip)
        qs = EmployeeIDP.objects.filter(q_filter).select_related(
            'period', 'user', 'user__profile', 'organization_unit'
        ).prefetch_related('plan_items__linked_course', 'dialogs__created_by').distinct()
        if period_id:
            qs = qs.filter(period_id=period_id)
        return qs

    @action(detail=False, methods=['get'], url_path='subordinates')
    def subordinates(self, request):
        period_id = request.query_params.get('period_id')
        periods = IDPPeriod.objects.filter(is_active=True).order_by('-year')
        selected_period = periods.filter(id=period_id).first() if period_id else periods.first()
        if selected_period:
            period_id = selected_period.id

        idps = self._get_subordinate_idps(request.user, period_id=period_id)
        idp_by_user = {idp.user_id: idp for idp in idps}

        nip = getattr(request.user, 'nip', None)
        sub_users = (
            User.objects.filter(profile__atasan_nip=nip, is_active=True)
            .select_related('profile', 'profile__organization_unit', 'profile__position')
            .order_by('full_name')
            if nip
            else User.objects.none()
        )
        all_sub_ids = set(sub_users.values_list('id', flat=True)) | set(idp_by_user.keys())
        display_users = (
            User.objects.filter(id__in=all_sub_ids, is_active=True)
            .select_related('profile', 'profile__organization_unit', 'profile__position')
            .order_by('full_name')
            if all_sub_ids
            else User.objects.none()
        )
        target_year = selected_period.year if selected_period else timezone.localdate().year

        cert_jp_map = dict(
            Certificate.objects.filter(
                user_id__in=all_sub_ids,
                is_valid=True,
                date__year=target_year,
            ).exclude(integrity_status='rejected').values('user_id').annotate(
                jp=Sum('course__total_jam_pelatihan')
            ).values_list('user_id', 'jp')
        )
        ext_jp_map = dict(
            IDPPlanItem.objects.filter(
                idp__user_id__in=all_sub_ids,
                idp__period__year=target_year,
                evidence_verified=True,
                linked_course__isnull=True,
            ).values('idp__user_id').annotate(
                jp=Sum('realized_jp')
            ).values_list('idp__user_id', 'jp')
        )

        subordinates_data = []
        jp_compliant = 0
        pending_dialog = 0
        approved_or_active = 0
        with_idp = 0
        for u in display_users:
            u_idp = idp_by_user.get(u.id)
            live_jp = int(cert_jp_map.get(u.id) or 0) + int(ext_jp_map.get(u.id) or 0)
            if live_jp >= 20:
                jp_compliant += 1
            if u_idp:
                with_idp += 1
                if u_idp.status in ('SUBMITTED_TO_SUPERVISOR', 'PERFORMANCE_DIALOG'):
                    pending_dialog += 1
                if u_idp.status in ('VERIFIED_SUPERVISOR', 'VERIFIED_EXPERT_GROUP', 'APPROVED_CLO', 'ACTIVE_SKP'):
                    approved_or_active += 1
            serialized_u = CorpuUserSummarySerializer(u).data
            serialized_u.update({
                'live_jp': live_jp,
                'idp_id': u_idp.id if u_idp else None,
                'idp_status': u_idp.status if u_idp else 'NOT_CREATED',
                'idp_status_display': u_idp.get_status_display() if u_idp else 'Belum Membuat IDP',
                'plan_items_count': u_idp.plan_items.count() if u_idp else 0,
                'target_jp': sum(int(it.target_jp or 0) for it in u_idp.plan_items.all()) if u_idp else 0,
            })
            subordinates_data.append(serialized_u)

        serialized_idps = EmployeeIDPSerializer(idps, many=True).data
        for item in serialized_idps:
            uid = item.get('user')
            item['live_jp'] = int(cert_jp_map.get(uid) or 0) + int(ext_jp_map.get(uid) or 0)

        return Response({
            'periods': IDPPeriodSerializer(periods, many=True).data,
            'selected_period_id': int(period_id) if period_id else None,
            'selected_year': target_year,
            'idps': serialized_idps,
            'subordinates': subordinates_data,
            'summary': {
                'total_subordinates': len(subordinates_data),
                'with_idp': with_idp,
                'without_idp': max(0, len(subordinates_data) - with_idp),
                'pending_dialog': pending_dialog,
                'approved_or_active': approved_or_active,
                'jp_compliant': jp_compliant,
            },
        })

    @action(detail=False, methods=['post'], url_path='remind-subordinate')
    def remind_subordinate(self, request):
        target_user_id = request.data.get('user_id')
        year = request.data.get('year') or timezone.localdate().year
        nip = getattr(request.user, 'nip', None)
        sub_user = User.objects.filter(id=target_user_id, profile__atasan_nip=nip).first() if nip else None
        if not sub_user:
            return Response({'error': 'Pegawai bawahan tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)
        _send_corpu_notification(
            sub_user,
            f"Pengingat Penyusunan IDP Tahun {year} dari Atasan",
            f"{request.user.full_name or request.user.username} mengingatkan Anda untuk segera menyusun dan mengajukan draf Formulir 1 IDP Tahun {year}.",
        )
        return Response({'message': f"Pengingat berhasil dikirim ke {sub_user.full_name or sub_user.username}."})

    @action(detail=True, methods=['post'], url_path='dialog')
    def record_dialog(self, request, pk=None):
        idp = self._get_subordinate_idps(request.user).filter(id=pk).first()
        if not idp:
            return Response({'error': 'Dokumen IDP bawahan tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)
        if idp.status not in ('SUBMITTED_TO_SUPERVISOR', 'PERFORMANCE_DIALOG'):
            return Response(
                {'error': 'Catatan Dialog Kinerja hanya dapat ditambahkan saat IDP menunggu tindakan Atasan Langsung.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        dialog = IDPPerformanceDialog.objects.create(
            idp=idp,
            scheduled_at=request.data.get('scheduled_at') or None,
            conducted_at=request.data.get('conducted_at') or timezone.now(),
            supervisor_notes=request.data.get('supervisor_notes', ''),
            employee_notes=request.data.get('employee_notes', ''),
            agreed_summary=request.data.get('agreed_summary', ''),
            created_by=request.user,
        )
        if idp.status == 'SUBMITTED_TO_SUPERVISOR':
            idp.status = 'PERFORMANCE_DIALOG'
            idp.save(update_fields=['status', 'updated_at'])

        return Response({
            'dialog': IDPPerformanceDialogSerializer(dialog).data,
            'idp': EmployeeIDPSerializer(idp).data,
        })

    @action(detail=True, methods=['post'], url_path='approve')
    def approve(self, request, pk=None):
        idp = self._get_subordinate_idps(request.user).filter(id=pk).first()
        if not idp:
            return Response({'error': 'Dokumen IDP bawahan tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)
        if idp.status not in ('SUBMITTED_TO_SUPERVISOR', 'PERFORMANCE_DIALOG'):
            return Response(
                {'error': 'IDP hanya dapat disetujui Atasan saat berstatus Menunggu Dialog Kinerja Atasan.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        expectation = request.data.get('skp_expectation_notes', '').strip()
        if expectation:
            idp.skp_expectation_notes = expectation
        idp.supervisor = request.user
        idp.status = 'VERIFIED_SUPERVISOR'
        idp.supervisor_approved_at = timezone.now()
        idp.save()
        _send_corpu_notification(
            idp.user,
            f"IDP Tahun {idp.period.year} Disetujui Atasan",
            "Atasan langsung Anda telah menyetujui IDP dan meneruskannya ke Kelompok Keahlian.",
        )
        # Kirim notifikasi ke anggota/koordinator Kelompok Keahlian sesuai Rumpun SKJ / Unit
        verifier = IDPVerificationViewSet()
        skj_map = verifier._build_skj_job_group_map()
        jg = verifier._resolve_idp_job_group(idp, skj_map)
        kk_filter = Q(is_chief=True) | (Q(expertise_field='') & Q(organization_unit__isnull=True))
        if jg:
            kk_filter |= Q(expertise_field=jg)
        if idp.organization_unit_id:
            kk_filter |= Q(organization_unit_id=idp.organization_unit_id)
        kk_assignments = CorpuRoleAssignment.objects.filter(
            role_type='KELOMPOK_KEAHLIAN',
            is_active=True,
        ).filter(kk_filter).select_related('user')
        notified_kk_ids = set()
        emp_name = idp.user.full_name or idp.user.username
        for ra in kk_assignments:
            if ra.user_id and ra.user_id not in notified_kk_ids:
                notified_kk_ids.add(ra.user_id)
                _send_corpu_notification(
                    ra.user,
                    f"IDP Tahun {idp.period.year} Menunggu Verifikasi Kelompok Keahlian",
                    f"IDP {emp_name} ({jg or 'Lintas Rumpun'}) telah disetujui Atasan Langsung dan menunggu telaah Kelompok Keahlian.",
                )
        _log_corpu_activity(request.user, 'idp_supervisor_approve', f'Persetujuan Atasan IDP: {emp_name}', 'Atasan menyetujui IDP dan meneruskan ke Kelompok Keahlian.', idp.id)
        return Response(EmployeeIDPSerializer(idp).data)

    @action(detail=True, methods=['post'], url_path='request-revision')
    def request_revision(self, request, pk=None):
        idp = self._get_subordinate_idps(request.user).filter(id=pk).first()
        if not idp:
            return Response({'error': 'Dokumen IDP bawahan tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)
        if idp.status not in ('SUBMITTED_TO_SUPERVISOR', 'PERFORMANCE_DIALOG'):
            return Response(
                {'error': 'IDP hanya dapat dikembalikan untuk revisi saat berstatus Menunggu Dialog Kinerja Atasan.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        notes = (request.data.get('supervisor_notes') or '').strip()
        IDPPerformanceDialog.objects.create(
            idp=idp,
            conducted_at=timezone.now(),
            supervisor_notes=notes or 'Atasan langsung meminta penyesuaian pada usulan rencana IDP Anda.',
            agreed_summary='Dikembalikan oleh Atasan Langsung kepada pegawai untuk revisi.',
            created_by=request.user,
        )
        idp.plan_items.update(is_verified=False)
        idp.status = 'REVISION_REQUESTED'
        idp.save(update_fields=['status', 'updated_at'])
        _send_corpu_notification(
            idp.user,
            f"IDP Tahun {idp.period.year} Perlu Revisi (Atasan Langsung)",
            f"[Atasan Langsung] {notes}" if notes else "[Atasan Langsung] Meminta penyesuaian pada usulan rencana IDP Anda.",
        )
        _log_corpu_activity(request.user, 'idp_supervisor_revise', f'Permintaan Revisi Atasan Langsung IDP: {idp.user.full_name or idp.user.username}', notes or 'Dikembalikan oleh Atasan Langsung untuk revisi.', idp.id)
        return Response(EmployeeIDPSerializer(idp).data)


# ==============================================================================
# FASE 4: VERIFIKASI KELOMPOK KEAHLIAN & CLO, SKP, & EVALUASI (605 & 604)
# ==============================================================================

class EmployeeIDPExportAndSKPAPIView(APIView):
    """Ekspor Formulir 1 IDP & Ringkasan Cascading SKP ke Excel (.xlsx) serta aktivasi SKP."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request, pk):
        idp = EmployeeIDP.objects.filter(id=pk).select_related(
            'period', 'user', 'user__profile', 'supervisor', 'organization_unit'
        ).prefetch_related('plan_items__linked_course', 'quarterly_evaluations').first()
        if not idp:
            return Response({'error': 'IDP tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)

        user = request.user
        atasan_nip = getattr(getattr(idp.user, 'profile', None), 'atasan_nip', None)
        is_owner = idp.user_id == user.id
        is_sup = idp.supervisor_id == user.id or (atasan_nip and atasan_nip == getattr(user, 'nip', None))
        is_verifier = IsIDPVerifier().has_permission(request, self)
        if not (is_owner or is_sup or is_verifier or is_super_admin_user(user)):
            return Response({'error': 'Anda tidak berwenang mengekspor IDP ini.'}, status=status.HTTP_403_FORBIDDEN)

        import math
        from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
        from openpyxl.utils import get_column_letter

        wb = openpyxl.Workbook()
        snap = idp.profile_snapshot or {}
        thin_b = Border(
            left=Side(style='thin', color='CBD5E1'),
            right=Side(style='thin', color='CBD5E1'),
            top=Side(style='thin', color='CBD5E1'),
            bottom=Side(style='thin', color='CBD5E1'),
        )
        hdr_fill = PatternFill(start_color='1E3A8A', end_color='1E3A8A', fill_type='solid')
        hdr_border = Border(
            left=Side(style='thin', color='CBD5E1'),
            right=Side(style='thin', color='CBD5E1'),
            top=Side(style='thin', color='1E3A8A'),
            bottom=Side(style='medium', color='0F172A'),
        )
        alt_fill = PatternFill(start_color='F8FAFC', end_color='F8FAFC', fill_type='solid')
        wht_fill = PatternFill(start_color='FFFFFF', end_color='FFFFFF', fill_type='solid')
        meta_fill = PatternFill(start_color='F1F5F9', end_color='F1F5F9', fill_type='solid')

        def _setup_kop(ws_obj, subtitle_txt, col_count):
            ws_obj.views.sheetView[0].showGridLines = True
            last_c = get_column_letter(col_count)
            ws_obj.merge_cells(f'A1:{last_c}1')
            ws_obj['A1'] = 'SEKRETARIAT JENDERAL DEWAN PERWAKILAN DAERAH REPUBLIK INDONESIA'
            ws_obj['A1'].font = Font(name='Calibri', size=13, bold=True, color='1E3A8A')
            ws_obj['A1'].alignment = Alignment(horizontal='center', vertical='center')
            ws_obj.row_dimensions[1].height = 24

            ws_obj.merge_cells(f'A2:{last_c}2')
            ws_obj['A2'] = subtitle_txt
            ws_obj['A2'].font = Font(name='Calibri', size=11, bold=True, color='0F172A')
            ws_obj['A2'].alignment = Alignment(horizontal='center', vertical='center')
            ws_obj.row_dimensions[2].height = 20

            ws_obj.merge_cells(f'A3:{last_c}3')
            ws_obj['A3'] = f"Pegawai: {snap.get('nama', '-')} (NIP: {snap.get('nip', '-')})  |  Periode: {idp.period.title}  |  Status: {idp.get_status_display()}"
            ws_obj['A3'].font = Font(name='Calibri', size=9.5, italic=True, color='475569')
            ws_obj['A3'].alignment = Alignment(horizontal='center', vertical='center')
            ws_obj.row_dimensions[3].height = 18

        def _write_table(ws_obj, start_row, headers, rows, widths, right_cols=(), center_cols=()):
            for c_idx, h_txt in enumerate(headers, start=1):
                c = ws_obj.cell(row=start_row, column=c_idx, value=h_txt)
                c.font = Font(name='Calibri', size=10, bold=True, color='FFFFFF')
                c.fill = hdr_fill
                c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
                c.border = hdr_border
                ws_obj.column_dimensions[get_column_letter(c_idx)].width = widths[c_idx - 1]
            ws_obj.row_dimensions[start_row].height = 28

            r_ptr = start_row + 1
            for r_i, r_vals in enumerate(rows, start=1):
                rf = alt_fill if r_i % 2 == 0 else wht_fill
                max_ln = 1
                for c_idx, val in enumerate(r_vals, start=1):
                    c = ws_obj.cell(row=r_ptr, column=c_idx, value=val)
                    c.font = Font(name='Calibri', size=10, color='0F172A')
                    c.fill = rf
                    c.border = thin_b
                    if c_idx in right_cols:
                        c.number_format = '#,##0'
                        c.alignment = Alignment(horizontal='right', vertical='top')
                    elif c_idx in center_cols:
                        c.alignment = Alignment(horizontal='center', vertical='top', wrap_text=True)
                    else:
                        c.alignment = Alignment(horizontal='left', vertical='top', wrap_text=True)
                        col_w = max(widths[c_idx - 1] - 2, 10)
                        est_ln = sum(max(1, math.ceil(len(ln) / col_w)) for ln in str(val or '').split('\n'))
                        max_ln = max(max_ln, est_ln)
                ws_obj.row_dimensions[r_ptr].height = max(20, min(140, max_ln * 14 + 6))
                r_ptr += 1

            ws_obj.freeze_panes = f'A{start_row + 1}'
            ws_obj.page_setup.orientation = ws_obj.ORIENTATION_LANDSCAPE
            ws_obj.page_setup.paperSize = ws_obj.PAPERSIZE_A4
            ws_obj.sheet_properties.pageSetUpPr.fitToPage = True
            ws_obj.page_setup.fitToWidth = 1
            ws_obj.page_setup.fitToHeight = 0
            return r_ptr

        # Sheet 1: Formulir 1 IDP
        ws1 = wb.active
        ws1.title = 'Formulir 1 IDP'
        headers1 = [
            'No', 'Relevansi', 'Kompetensi yang Dikembangkan', 'Tujuan Pembelajaran', 'Output',
            'Klasifikasi', 'Metode', 'Jalur', 'Sumber / Kursus LMS',
            'Waktu', 'Level', 'Prioritas', 'Target JP', 'Realisasi JP'
        ]
        widths1 = [6, 11, 28, 32, 24, 16, 14, 20, 26, 16, 14, 12, 11, 12]
        _setup_kop(ws1, 'FORMULIR 1 — RENCANA PENGEMBANGAN KOMPETENSI INDIVIDU (KEPKA LAN 605/2025)', len(headers1))

        # Identitas ringkas pada baris 5-6
        meta_rows = [
            ('Nama / NIP', f"{snap.get('nama', '-')} / {snap.get('nip', '-')}", 'Pangkat / Golongan', snap.get('pangkat_golongan', '-')),
            ('Jabatan / Unit', f"{snap.get('jabatan', '-')} / {snap.get('unit_kerja', '-')}", 'Atasan Langsung', f"{snap.get('atasan_nama', '-')} ({snap.get('atasan_nip', '-')})"),
        ]
        for idx_m, (k1, v1, k2, v2) in enumerate(meta_rows, start=5):
            ws1.merge_cells(f'A{idx_m}:B{idx_m}')
            ws1.merge_cells(f'C{idx_m}:G{idx_m}')
            ws1.merge_cells(f'H{idx_m}:I{idx_m}')
            ws1.merge_cells(f'J{idx_m}:N{idx_m}')
            ws1[f'A{idx_m}'] = k1
            ws1[f'C{idx_m}'] = v1
            ws1[f'H{idx_m}'] = k2
            ws1[f'J{idx_m}'] = v2
            for col_let in ('A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N'):
                cell_m = ws1[f'{col_let}{idx_m}']
                cell_m.border = thin_b
                cell_m.fill = meta_fill if col_let in ('A', 'B', 'H', 'I') else wht_fill
                cell_m.font = Font(name='Calibri', size=9.5, bold=(col_let in ('A', 'H')), color='0F172A')
                cell_m.alignment = Alignment(horizontal='left', vertical='center', wrap_text=True)
            ws1.row_dimensions[idx_m].height = 22
        ws1.row_dimensions[7].height = 8

        items_list = list(idp.plan_items.all())
        rows1 = []
        total_tgt_jp = 0
        total_real_jp = 0
        for idx, it in enumerate(items_list, start=1):
            t_jp = int(it.target_jp or 0)
            r_jp = int(it.realized_jp or 0)
            total_tgt_jp += t_jp
            total_real_jp += r_jp
            rows1.append([
                idx,
                it.relevance_code or '-',
                it.competency_description or '-',
                it.learning_goal or '-',
                it.learning_output or '-',
                it.get_competency_category_display(),
                it.verified_method or it.method,
                it.get_pathway_display(),
                it.linked_course.title if it.linked_course else (it.learning_source or '-'),
                it.planned_timeframe or '-',
                it.verified_level or it.proposed_level,
                it.priority,
                t_jp,
                r_jp,
            ])
        end_r1 = _write_table(ws1, 8, headers1, rows1, widths1, right_cols=(13, 14), center_cols=(1, 2, 11, 12))
        tot_fill = PatternFill(start_color='E2E8F0', end_color='E2E8F0', fill_type='solid')
        tot_border = Border(left=Side(style='thin', color='94A3B8'), right=Side(style='thin', color='94A3B8'), top=Side(style='medium', color='1E3A8A'), bottom=Side(style='double', color='1E3A8A'))
        ws1.merge_cells(f'A{end_r1}:L{end_r1}')
        ws1.cell(row=end_r1, column=1, value=f'TOTAL KESELURUHAN ({len(items_list)} BUTIR RENCANA)')
        for c_i in range(1, len(headers1) + 1):
            c = ws1.cell(row=end_r1, column=c_i)
            c.font = Font(name='Calibri', size=10, bold=True, color='0F172A')
            c.fill = tot_fill
            c.border = tot_border
            if c_i == 13:
                c.value = total_tgt_jp
                c.number_format = '#,##0'
                c.alignment = Alignment(horizontal='right', vertical='center')
            elif c_i == 14:
                c.value = total_real_jp
                c.number_format = '#,##0'
                c.alignment = Alignment(horizontal='right', vertical='center')
            else:
                c.alignment = Alignment(horizontal='right', vertical='center')
        ws1.row_dimensions[end_r1].height = 24

        # Sheet 2: Cascading SKP (Bagian D)
        ws2 = wb.create_sheet('Cascading SKP (Bagian D)')
        headers2 = ['Rencana Hasil Kerja (RHK)', 'Aspek', 'Indikator Kinerja Individu', 'Target Tahunan (e-Kinerja BKN)']
        widths2 = [34, 14, 38, 38]
        _setup_kop(ws2, 'BAGIAN D — RINGKASAN CASCADING SKP (SIAP SALIN KE e-KINERJA BKN)', len(headers2))
        ws2.merge_cells('A5:D5')
        ws2['A5'] = f"Ekspektasi Khusus Pimpinan (Nilai Kompeten): {idp.skp_expectation_notes or '-'}"
        ws2['A5'].font = Font(name='Calibri', size=10, bold=True, color='1E3A8A')
        ws2['A5'].fill = meta_fill
        ws2['A5'].alignment = Alignment(horizontal='left', vertical='center', wrap_text=True)
        for col_let in ('A', 'B', 'C', 'D'):
            ws2[f'{col_let}5'].border = thin_b
        ws2.row_dimensions[5].height = 30
        ws2.row_dimensions[6].height = 8

        done_count = sum(1 for it in items_list if it.is_completed or it.evidence_verified)
        verified_count = sum(1 for it in items_list if it.is_verified)
        rows2 = [
            ['Pelaksanaan Pengembangan Kompetensi', 'Kuantitas', 'Program Pengembangan Kompetensi', f'{len(items_list)} Program ({total_tgt_jp} JP)'],
            ['Pelaksanaan Pengembangan Kompetensi', 'Kualitas', 'Kesesuaian dengan Kebutuhan Pengembangan', f'100% Sesuai Rencana (Verifikasi KK: {verified_count}/{len(items_list)} • Bukti Selesai: {done_count}/{len(items_list)})'],
        ]
        _write_table(ws2, 7, headers2, rows2, widths2, center_cols=(2,))

        # Sheet 3: Evaluasi Triwulan (Bagian E)
        ws3 = wb.create_sheet('Evaluasi Triwulan (Bagian E)')
        headers3 = [
            'Triwulan', 'Kesesuaian Rencana vs Pelaksanaan', 'Kemanfaatan terhadap Kinerja & IKU',
            'Umpan Balik Atasan', 'Kirkpatrick L3 Behavior (1-5)', 'Kirkpatrick L4 Impact (1-5)'
        ]
        widths3 = [16, 36, 38, 34, 18, 18]
        _setup_kop(ws3, 'BAGIAN E — EVALUASI KINERJA TRIWULANAN & DAMPAK KIRKPATRICK (L3–L4)', len(headers3))
        ws3.row_dimensions[4].height = 8
        rows3 = [
            [
                ev.get_quarter_display(),
                ev.plan_execution_alignment or '-',
                ev.performance_benefit_notes or '-',
                ev.supervisor_feedback or '-',
                ev.kirkpatrick_l3_behavior_score or '-',
                ev.kirkpatrick_l4_impact_score or '-',
            ]
            for ev in idp.quarterly_evaluations.all().order_by('quarter')
        ] or [['Belum ada laporan evaluasi triwulanan', '-', '-', '-', '-', '-']]
        _write_table(ws3, 5, headers3, rows3, widths3, center_cols=(1, 5, 6))

        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        response = HttpResponse(
            buf.getvalue(),
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        response['Content-Disposition'] = f'attachment; filename="IDP_{idp.period.year}_{snap.get("nip", idp.id)}.xlsx"'
        return response

    def post(self, request, pk):
        """Aktivasi IDP yang sudah disetujui CLO ke status ACTIVE_SKP."""
        idp = EmployeeIDP.objects.select_related('period').filter(id=pk, user=request.user).first()
        if not idp:
            return Response({'error': 'IDP tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)
        if not idp.period.is_active:
            return Response({'error': f'Siklus IDP Tahun {idp.period.year} telah ditutup (Arsip Read-Only).'}, status=status.HTTP_400_BAD_REQUEST)
        if idp.status != 'APPROVED_CLO':
            return Response({'error': 'IDP harus berstatus Disetujui CLO terlebih dahulu.'}, status=status.HTTP_400_BAD_REQUEST)
        idp.status = 'ACTIVE_SKP'
        idp.save(update_fields=['status', 'updated_at'])
        Notification.objects.filter(
            user=request.user,
            type='IDP_CORPU',
            seen=False,
        ).filter(
            Q(title__icontains='Disetujui CLO') | Q(title__icontains='Aktivasi SKP')
        ).update(seen=True)
        _send_corpu_notification(
            request.user,
            f"IDP Tahun {idp.period.year} Aktif di SKP",
            "IDP Anda telah ditandai Aktif di SKP. Fitur unggah Bukti/RPL (Bagian C) dan Evaluasi Triwulanan (Bagian E) kini telah terbuka.",
        )
        return Response(EmployeeIDPSerializer(idp).data)


class IDPTriwulanEvaluationViewSet(viewsets.ModelViewSet):
    """CRUD Evaluasi Kinerja Triwulanan IDP (Formulir 1 Bagian E)."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]
    serializer_class = IDPTriwulanEvaluationSerializer

    def get_queryset(self):
        user = self.request.user
        return IDPTriwulanEvaluation.objects.filter(
            Q(idp__user=user) | Q(idp__supervisor=user) | Q(idp__user__profile__atasan_nip=user.nip or '__none__')
        )

    def create(self, request, *args, **kwargs):
        idp_id = request.data.get('idp')
        quarter = request.data.get('quarter')
        if not idp_id or not quarter:
            return Response({'error': 'idp dan quarter wajib diisi.'}, status=status.HTTP_400_BAD_REQUEST)

        idp = EmployeeIDP.objects.select_related('user__profile', 'period').filter(id=idp_id).first()
        if not idp:
            return Response({'error': 'Dokumen IDP tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)
        if not idp.period.is_active:
            return Response(
                {'error': f'Siklus IDP Tahun {idp.period.year} telah ditutup (Arsip Read-Only).'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if idp.status != 'ACTIVE_SKP':
            return Response(
                {'error': 'Evaluasi Triwulanan (Bagian E) & Penilaian Kirkpatrick L3–L4 hanya dapat diisi setelah IDP berstatus Aktif di SKP (pegawai mengklik "Tandai Aktif di SKP" pada Bagian D).'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        user = request.user
        atasan_nip = getattr(getattr(idp.user, 'profile', None), 'atasan_nip', None)
        is_owner = idp.user_id == user.id
        is_sup = idp.supervisor_id == user.id or (atasan_nip and atasan_nip == getattr(user, 'nip', None))
        if not (is_owner or is_sup or is_super_admin_user(user)):
            return Response({'error': 'Anda tidak berwenang menilai IDP ini.'}, status=status.HTTP_403_FORBIDDEN)

        existing = IDPTriwulanEvaluation.objects.filter(idp_id=idp_id, quarter=int(quarter)).first()
        has_sup_scores = (
            request.data.get('kirkpatrick_l3_behavior_score') not in (None, '', 0, '0')
            or request.data.get('kirkpatrick_l4_impact_score') not in (None, '', 0, '0')
        )
        if not is_owner and not existing:
            return Response(
                {'error': f'Pegawai belum mengisi laporan kemajuan Bagian E untuk Triwulan {quarter}. Penilaian Kirkpatrick L3–L4 hanya dapat dilakukan setelah pegawai melaporkan Bagian E.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if is_owner and not has_sup_scores and not existing:
            has_higher_scored = IDPTriwulanEvaluation.objects.filter(
                idp_id=idp_id,
                quarter__gt=int(quarter),
            ).filter(
                Q(kirkpatrick_l3_behavior_score__isnull=False)
                | Q(kirkpatrick_l4_impact_score__isnull=False)
            ).exists()
            if has_higher_scored:
                return Response(
                    {'error': f'Triwulan {quarter} telah terlewat dan ditutup karena Triwulan berikutnya sudah dinilai oleh Atasan.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        if existing and (existing.kirkpatrick_l3_behavior_score or existing.kirkpatrick_l4_impact_score):
            if is_owner and not has_sup_scores:
                return Response(
                    {'error': f'Evaluasi Triwulan {quarter} sudah dinilai oleh Atasan (Kirkpatrick L3–L4) dan dikunci untuk menjaga integritas penilaian.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            if is_sup and has_sup_scores and IDPTriwulanEvaluation.objects.filter(idp_id=idp_id, quarter__gt=int(quarter)).exists():
                return Response(
                    {'error': f'Penilaian Triwulan {quarter} merupakan periode sebelumnya yang sudah ditutup karena evaluasi triwulan berikutnya telah berjalan.'},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        defaults = {
            'plan_execution_alignment': request.data.get(
                'plan_execution_alignment',
                existing.plan_execution_alignment if existing else '',
            ),
            'performance_benefit_notes': request.data.get(
                'performance_benefit_notes',
                existing.performance_benefit_notes if existing else '',
            ),
            'follow_up_items': request.data.get(
                'follow_up_items',
                existing.follow_up_items if existing else [],
            ),
            'supervisor_feedback': request.data.get(
                'supervisor_feedback',
                existing.supervisor_feedback if existing else '',
            ),
            'kirkpatrick_l3_behavior_score': (
                request.data.get('kirkpatrick_l3_behavior_score') or None
                if 'kirkpatrick_l3_behavior_score' in request.data
                else (existing.kirkpatrick_l3_behavior_score if existing else None)
            ),
            'kirkpatrick_l3_notes': request.data.get(
                'kirkpatrick_l3_notes',
                existing.kirkpatrick_l3_notes if existing else '',
            ),
            'kirkpatrick_l4_impact_score': (
                request.data.get('kirkpatrick_l4_impact_score') or None
                if 'kirkpatrick_l4_impact_score' in request.data
                else (existing.kirkpatrick_l4_impact_score if existing else None)
            ),
            'kirkpatrick_l4_notes': request.data.get(
                'kirkpatrick_l4_notes',
                existing.kirkpatrick_l4_notes if existing else '',
            ),
        }
        obj, _ = IDPTriwulanEvaluation.objects.update_or_create(
            idp_id=idp_id,
            quarter=int(quarter),
            defaults=defaults,
        )
        emp_name = idp.user.full_name or idp.user.username
        if is_owner and not has_sup_scores:
            sup_user = idp.supervisor or _resolve_supervisor_user(idp.user)
            if sup_user:
                _send_corpu_notification(
                    sup_user,
                    f"Laporan Triwulan {quarter} IDP {emp_name} Menunggu Penilaian L3–L4",
                    f"{emp_name} telah mengisi Evaluasi Triwulan {quarter} (Bagian E). Silakan berikan umpan balik dan nilai Kirkpatrick L3–L4 di tab Dialog Kinerja Bawahan.",
                )
            if not sup_user or sup_user.id != user.id:
                _send_corpu_notification(
                    idp.user,
                    f"Evaluasi Triwulan {quarter} IDP Terkirim ke Atasan",
                    f"Laporan kemajuan Triwulan {quarter} (Bagian E) Anda telah tersimpan dan diteruskan ke Atasan Langsung untuk penilaian Kirkpatrick L3–L4.",
                )
        elif is_sup and has_sup_scores:
            _send_corpu_notification(
                idp.user,
                f"Evaluasi Triwulan {quarter} IDP Anda Dinilai Atasan",
                f"Atasan langsung telah memberikan umpan balik dan penilaian Kirkpatrick L3–L4 untuk Triwulan {quarter}.",
            )
        return Response(IDPTriwulanEvaluationSerializer(obj).data)


class IDPVerificationViewSet(viewsets.ViewSet):
    """
    Portal Verifikasi & Rekapitulasi Kelompok Keahlian dan CLO (Formulir 2 IDP).
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsIDPVerifier]

    def _get_role_scope(self, user):
        is_sa = is_super_admin_user(user)
        is_admin_or_super = is_sa or getattr(user, 'role', '') == 'admin'
        roles = list(CorpuRoleAssignment.objects.filter(user=user, is_active=True))
        role_codes = {r.role_type for r in roles}
        kk_roles = [r for r in roles if r.role_type == 'KELOMPOK_KEAHLIAN']
        has_kk = bool(kk_roles)
        has_clo = 'CLO' in role_codes or 'DEWAN_PENGARAH' in role_codes
        is_kk_chief = any(r.is_chief for r in kk_roles)
        kk_fields = sorted({(r.expertise_field or '').strip() for r in kk_roles if (r.expertise_field or '').strip()})
        kk_unit_ids = [r.organization_unit_id for r in kk_roles if r.organization_unit_id]
        return {
            'is_super_admin': is_sa,
            'is_admin_or_super': is_admin_or_super,
            'can_delete_idp': is_admin_or_super,
            'role_codes': sorted(role_codes),
            'can_verify_kk': is_sa or has_kk,
            'can_approve_clo': is_sa or has_clo,
            'is_kk_only': (not is_sa) and has_kk and (not has_clo),
            'is_clo_only': (not is_sa) and has_clo and (not has_kk),
            'is_kk_chief': is_kk_chief,
            'kk_expertise_fields': kk_fields,
            'kk_unit_ids': kk_unit_ids,
        }

    def _build_skj_job_group_map(self):
        return {
            (s.job_title or '').strip().lower(): (s.job_group or '').strip()
            for s in JobCompetencyStandard.objects.filter(is_active=True).exclude(job_group='')
            if (s.job_title or '').strip()
        }

    def _resolve_idp_job_group(self, idp, skj_map):
        snap = idp.profile_snapshot or {}
        jab = (snap.get('jabatan') or '').strip()
        if not jab and getattr(idp.user, 'profile', None) and idp.user.profile.position:
            jab = (idp.user.profile.position.name or '').strip()
        if not jab:
            return ''
        jab_low = jab.lower()
        if jab_low in skj_map:
            return skj_map[jab_low]
        for title_low, grp in skj_map.items():
            if title_low in jab_low or jab_low in title_low:
                return grp
        return ''

    @action(detail=False, methods=['get'], url_path='rekap')
    def rekap(self, request):
        period_id = request.query_params.get('period_id')
        periods = IDPPeriod.objects.order_by('-year')
        if not period_id and periods.exists():
            period_id = periods.first().id

        scope = self._get_role_scope(request.user)
        skj_map = self._build_skj_job_group_map()

        if scope['is_admin_or_super']:
            qs = EmployeeIDP.objects.all()
        else:
            qs = EmployeeIDP.objects.filter(
                status__in=('VERIFIED_SUPERVISOR', 'VERIFIED_EXPERT_GROUP', 'APPROVED_CLO', 'ACTIVE_SKP')
            )
        qs = qs.select_related(
            'period', 'user', 'user__profile', 'user__profile__position', 'supervisor', 'organization_unit'
        ).prefetch_related('plan_items__linked_course', 'dialogs').order_by('-updated_at')

        if period_id:
            qs = qs.filter(period_id=period_id)
        unit_id = request.query_params.get('organization_unit')
        if unit_id:
            qs = qs.filter(organization_unit_id=unit_id)
        st = request.query_params.get('status')
        if st:
            qs = qs.filter(status=st)

        rumpun_param = (request.query_params.get('rumpun') or '').strip()
        include_all_rumpun = str(request.query_params.get('include_all_rumpun') or '').lower() in ('1', 'true', 'yes')

        idp_objs = list(qs)
        idps_serialized = EmployeeIDPSerializer(idp_objs, many=True).data

        # Lampirkan job_group (Rumpun SKJ) dan terapkan filter rumpun untuk anggota KK
        filtered_pairs = []
        all_job_groups = set(skj_map.values())
        for obj, data in zip(idp_objs, idps_serialized):
            jg = self._resolve_idp_job_group(obj, skj_map)
            data['job_group'] = jg
            if jg:
                all_job_groups.add(jg)

            # Anggota KK biasa (bukan Ketua KK, bukan CLO, bukan Super Admin) terfilter ke rumpun/unit binaannya secara default
            if scope['is_kk_only'] and not scope['is_kk_chief'] and not include_all_rumpun:
                kk_fields = scope['kk_expertise_fields']
                kk_units = scope['kk_unit_ids']
                if kk_fields or kk_units:
                    match_field = bool(jg and any(f.lower() == jg.lower() or f.lower() in jg.lower() or jg.lower() in f.lower() for f in kk_fields))
                    match_unit = bool(obj.organization_unit_id and obj.organization_unit_id in kk_units)
                    if not (match_field or match_unit):
                        continue

            if rumpun_param and jg.lower() != rumpun_param.lower():
                continue
            filtered_pairs.append((obj, data))

        filtered_objs = [p[0] for p in filtered_pairs]
        idps_data = [p[1] for p in filtered_pairs]

        # Summary counts by level & priority (Formulir 2 CLO)
        items_qs = IDPPlanItem.objects.filter(idp__in=filtered_objs)
        level_summary = items_qs.values('proposed_level').annotate(total=Count('id'))
        priority_summary = items_qs.values('priority').annotate(total=Count('id'))

        return Response({
            'periods': IDPPeriodSerializer(periods, many=True).data,
            'selected_period_id': int(period_id) if period_id else None,
            'idps': idps_data,
            'level_summary': list(level_summary),
            'priority_summary': list(priority_summary),
            'job_groups': sorted(all_job_groups),
            'user_role_scope': scope,
        })

    def _delete_employee_idps_with_cleanup(self, idp_qs, actor):
        """Hapus permanen EmployeeIDP beserta file bukti fisik & catat log audit."""
        import logging
        audit_logger = logging.getLogger('corpu.audit')
        deleted_ids = []
        deleted_items_count = 0

        with transaction.atomic():
            targets = list(idp_qs.select_related('user', 'period').prefetch_related('plan_items'))
            for idp in targets:
                items = list(idp.plan_items.all())
                deleted_items_count += len(items)
                for it in items:
                    if it.evidence_file:
                        try:
                            it.evidence_file.delete(save=False)
                        except Exception:
                            pass
                audit_logger.warning(
                    "[IDP_RESET_DELETE] actor=%s target_user=%s nip=%s period=%s status=%s plan_items=%s",
                    getattr(actor, 'username', actor),
                    getattr(idp.user, 'username', idp.user_id),
                    getattr(idp.user, 'nip', ''),
                    getattr(idp.period, 'year', idp.period_id),
                    idp.status,
                    len(items),
                )
                deleted_ids.append(idp.id)
                idp.delete()

        return {
            'deleted_count': len(deleted_ids),
            'deleted_items_count': deleted_items_count,
            'deleted_ids': deleted_ids,
        }

    @action(detail=True, methods=['post'], url_path='reset-to-draft', permission_classes=[IsSuperAdminOrAdminForCorpu])
    def reset_to_draft(self, request, pk=None):
        """Mengembalikan status IDP ke DRAFT tanpa menghapus butir rencana belajar (khusus Admin / Super Admin)."""
        import logging
        audit_logger = logging.getLogger('corpu.audit')
        idp = EmployeeIDP.objects.select_related('user', 'period').filter(id=pk).first()
        if not idp:
            return Response({'error': 'IDP tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)
        if idp.status == 'DRAFT':
            return Response({'error': 'IDP sudah berstatus Draf.'}, status=status.HTTP_400_BAD_REQUEST)

        prev_status = idp.status
        with transaction.atomic():
            idp.status = 'DRAFT'
            idp.submitted_at = None
            idp.supervisor_approved_at = None
            idp.expert_group_verified_at = None
            idp.clo_approved_at = None
            idp.save(update_fields=[
                'status',
                'submitted_at',
                'supervisor_approved_at',
                'expert_group_verified_at',
                'clo_approved_at',
                'updated_at',
            ])
            idp.plan_items.update(is_verified=False)
            audit_logger.warning(
                "[IDP_RESET_TO_DRAFT] actor=%s target_user=%s period=%s prev_status=%s plan_items=%s",
                getattr(request.user, 'username', request.user),
                getattr(idp.user, 'username', idp.user_id),
                getattr(idp.period, 'year', idp.period_id),
                prev_status,
                idp.plan_items.count(),
            )

        return Response({
            'id': idp.id,
            'status': idp.status,
            'previous_status': prev_status,
            'plan_items_count': idp.plan_items.count(),
        })

    @action(detail=True, methods=['delete'], url_path='delete-idp', permission_classes=[IsSuperAdminOrAdminForCorpu])
    def delete_idp(self, request, pk=None):
        """Menghapus / mereset 1 IDP Pegawai pada siklus tertentu (khusus Admin / Super Admin)."""
        idp_qs = EmployeeIDP.objects.filter(id=pk)
        if not idp_qs.exists():
            return Response({'error': 'IDP tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)
        result = self._delete_employee_idps_with_cleanup(idp_qs, request.user)
        return Response(result)

    @action(detail=False, methods=['post'], url_path='bulk-delete', permission_classes=[IsSuperAdminOrAdminForCorpu])
    def bulk_delete(self, request):
        """Menghapus / mereset beberapa IDP Pegawai sekaligus (khusus Admin / Super Admin)."""
        idp_ids = request.data.get('idp_ids') or []
        if not isinstance(idp_ids, list) or not idp_ids:
            return Response({'error': 'Pilih minimal 1 IDP untuk dihapus.'}, status=status.HTTP_400_BAD_REQUEST)
        clean_ids = [int(x) for x in idp_ids if str(x).isdigit()]
        idp_qs = EmployeeIDP.objects.filter(id__in=clean_ids)
        if not idp_qs.exists():
            return Response({'error': 'Data IDP yang dipilih tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)
        result = self._delete_employee_idps_with_cleanup(idp_qs, request.user)
        return Response(result)

    @action(detail=False, methods=['patch'], url_path='plan-item/(?P<item_id>[^/.]+)')
    def verify_plan_item(self, request, item_id=None):
        scope = self._get_role_scope(request.user)
        if not scope['can_verify_kk']:
            return Response(
                {'error': 'Hanya Kelompok Keahlian atau Admin Corpu yang dapat memverifikasi butir rencana.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        item = IDPPlanItem.objects.select_related('idp').filter(id=item_id).first()
        if not item:
            return Response({'error': 'Butir rencana tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)
        kk_fields = ('verified_method', 'verified_level', 'verified_executor', 'priority', 'is_verified')
        if any(f in request.data for f in kk_fields) and item.idp.status != 'VERIFIED_SUPERVISOR':
            return Response(
                {'error': 'Verifikasi butir, level pelaksanaan, dan prioritas hanya dapat diubah saat IDP berada pada tahap telaah Kelompok Keahlian.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        for field in ('verified_method', 'verified_level', 'verified_executor', 'priority', 'is_verified', 'realized_jp', 'is_completed'):
            if field in request.data:
                setattr(item, field, request.data[field])
        item.save()
        return Response(IDPPlanItemSerializer(item).data)

    @action(detail=False, methods=['post'], url_path='plan-item/(?P<item_id>[^/.]+)/verify-evidence')
    def verify_evidence(self, request, item_id=None):
        scope = self._get_role_scope(request.user)
        if not (scope['can_verify_kk'] or scope['can_approve_clo']):
            return Response(
                {'error': 'Anda tidak memiliki hak verifikasi bukti RPL.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        item = IDPPlanItem.objects.filter(id=item_id).select_related('idp__user', 'idp__period').first()
        if not item:
            return Response({'error': 'Butir rencana tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)
        approved = bool(request.data.get('evidence_verified', True))
        realized_jp = request.data.get('realized_jp')
        notes = (request.data.get('evidence_notes') or '').strip()

        role_label = (
            'CLO'
            if (scope['can_approve_clo'] and not scope['can_verify_kk'])
            else ('CLO / Kelompok Keahlian' if scope['can_approve_clo'] else 'Kelompok Keahlian')
        )

        item.evidence_verified = approved
        item.evidence_verified_by = request.user
        if approved:
            if notes:
                item.evidence_notes = notes
            if realized_jp is not None:
                try:
                    item.realized_jp = max(0, int(realized_jp))
                except (TypeError, ValueError):
                    pass
            item.is_completed = True
        else:
            if item.evidence_file:
                try:
                    item.evidence_file.delete(save=False)
                except Exception:
                    pass
            item.evidence_file = None
            item.evidence_url = ''
            item.evidence_notes = (
                f"Ditolak oleh {role_label}: {notes}"
                if notes
                else f"Ditolak oleh {role_label} (silakan unggah ulang bukti yang sesuai)"
            )
            item.realized_jp = 0
            if not item.linked_course_id:
                item.is_completed = False
        item.save()

        emp_name = item.idp.user.full_name or item.idp.user.username
        Notification.objects.filter(
            user=request.user,
            type='IDP_CORPU',
            seen=False,
            title__icontains='Bukti RPL Baru Diunggah',
        ).update(seen=True)
        has_other_pending_ev = IDPPlanItem.objects.filter(
            idp=item.idp,
            evidence_verified=False,
        ).filter(
            (Q(evidence_file__isnull=False) & ~Q(evidence_file=''))
            | (Q(evidence_url__isnull=False) & ~Q(evidence_url=''))
        ).exists()
        if not has_other_pending_ev:
            Notification.objects.filter(
                type='IDP_CORPU',
                seen=False,
                title=f"Bukti RPL Baru Diunggah ({emp_name})",
            ).update(seen=True)
        if not IDPPlanItem.objects.filter(
            idp__period=item.idp.period,
            idp__status='ACTIVE_SKP',
            evidence_verified=False,
        ).filter(
            (Q(evidence_file__isnull=False) & ~Q(evidence_file=''))
            | (Q(evidence_url__isnull=False) & ~Q(evidence_url=''))
        ).exists():
            Notification.objects.filter(
                type='IDP_CORPU',
                seen=False,
                title=f"Pengingat Pengesahan Bukti Eksternal / RPL ({item.idp.period.year})",
            ).update(seen=True)

        if approved:
            _send_corpu_notification(
                item.idp.user,
                f"Bukti RPL IDP Disahkan ({item.realized_jp} JP) oleh {role_label}",
                f"Bukti untuk '{item.competency_description}' telah disahkan sebesar {item.realized_jp} JP oleh {role_label} dan masuk ke Realisasi Sah IDP Anda.",
            )
        else:
            reason_suffix = f" Catatan: {notes}" if notes else ""
            _send_corpu_notification(
                item.idp.user,
                f"Bukti RPL IDP Ditolak oleh {role_label}",
                f"Bukti untuk '{item.competency_description}' belum dapat disahkan oleh {role_label}.{reason_suffix} Silakan unggah ulang bukti yang sesuai di Bagian C.",
            )
        _log_corpu_activity(request.user, 'idp_verify_evidence', f"Verifikasi Bukti IDP ({item.realized_jp} JP)", f"Bukti untuk {item.competency_description} {'disahkan' if approved else 'ditolak'}.", item.id)
        return Response(IDPPlanItemSerializer(item).data)

    @action(detail=True, methods=['post'], url_path='verify-expert-group')
    def verify_expert_group(self, request, pk=None):
        scope = self._get_role_scope(request.user)
        if not scope['can_verify_kk']:
            return Response(
                {'error': 'Hanya anggota/ketua Kelompok Keahlian yang berwenang melakukan verifikasi tahap ini.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        idp = EmployeeIDP.objects.filter(id=pk).first()
        if not idp:
            return Response({'error': 'IDP tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)
        if idp.status != 'VERIFIED_SUPERVISOR':
            return Response(
                {'error': 'IDP harus berstatus Disetujui Atasan terlebih dahulu sebelum diverifikasi Kelompok Keahlian.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        total_items = idp.plan_items.count()
        if total_items == 0:
            return Response(
                {'error': 'Dokumen IDP belum memiliki butir rencana pembelajaran untuk diverifikasi.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        unverified_count = idp.plan_items.filter(is_verified=False).count()
        if unverified_count > 0:
            return Response(
                {'error': f'Masih terdapat {unverified_count} butir rencana yang belum diverifikasi. Tandai seluruh butir Terverifikasi terlebih dahulu atau klik Minta Revisi.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        idp.status = 'VERIFIED_EXPERT_GROUP'
        idp.expert_group_verified_at = timezone.now()
        idp.save(update_fields=['status', 'expert_group_verified_at', 'updated_at'])
        emp_name = idp.user.full_name or idp.user.username
        Notification.objects.filter(
            type='IDP_CORPU',
            seen=False,
            title__icontains='Menunggu Verifikasi Kelompok Keahlian',
            message__icontains=emp_name,
        ).update(seen=True)
        if not EmployeeIDP.objects.filter(period=idp.period, status='VERIFIED_SUPERVISOR').exists():
            Notification.objects.filter(
                type='IDP_CORPU',
                seen=False,
                title=f"Pengingat Verifikasi IDP Kelompok Keahlian ({idp.period.year})",
            ).update(seen=True)
        _send_corpu_notification(
            idp.user,
            f"IDP Tahun {idp.period.year} Diverifikasi Kelompok Keahlian",
            "Usulan IDP Anda telah diverifikasi oleh Kelompok Keahlian dan diteruskan ke CLO untuk pengesahan akhir.",
        )
        clo_assignments = CorpuRoleAssignment.objects.filter(
            role_type__in=('CLO', 'DEWAN_PENGARAH'),
            is_active=True,
        ).select_related('user')
        notified_clo_ids = set()
        for ra in clo_assignments:
            if ra.user_id and ra.user_id not in notified_clo_ids:
                notified_clo_ids.add(ra.user_id)
                _send_corpu_notification(
                    ra.user,
                    f"IDP Tahun {idp.period.year} Menunggu Pengesahan CLO",
                    f"IDP {emp_name} telah diverifikasi Kelompok Keahlian dan menunggu pengesahan akhir CLO.",
                )
        _log_corpu_activity(request.user, 'idp_expert_verify', f'Verifikasi Kelompok Keahlian: {emp_name}', 'IDP diverifikasi oleh Kelompok Keahlian.', idp.id)
        return Response(EmployeeIDPSerializer(idp).data)

    @action(detail=True, methods=['post'], url_path='approve-clo')
    def approve_clo(self, request, pk=None):
        scope = self._get_role_scope(request.user)
        if not scope['can_approve_clo']:
            return Response(
                {'error': 'Pengesahan akhir hanya dapat dilakukan oleh Koordinator Pembelajaran (CLO) atau Dewan Pengarah.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        idp = EmployeeIDP.objects.filter(id=pk).first()
        if not idp:
            return Response({'error': 'IDP tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)
        if idp.status != 'VERIFIED_EXPERT_GROUP':
            return Response(
                {'error': 'IDP harus diverifikasi Kelompok Keahlian terlebih dahulu sebelum disahkan oleh CLO.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        idp.plan_items.update(is_verified=True)
        idp.status = 'APPROVED_CLO'
        idp.clo_approved_at = timezone.now()
        idp.save(update_fields=['status', 'clo_approved_at', 'updated_at'])
        emp_name = idp.user.full_name or idp.user.username
        Notification.objects.filter(
            type='IDP_CORPU',
            seen=False,
            title__icontains='Menunggu Pengesahan CLO',
            message__icontains=emp_name,
        ).update(seen=True)
        if not EmployeeIDP.objects.filter(period=idp.period, status='VERIFIED_EXPERT_GROUP').exists():
            Notification.objects.filter(
                type='IDP_CORPU',
                seen=False,
                title=f"Pengingat Pengesahan Akhir CLO IDP ({idp.period.year})",
            ).update(seen=True)
        _send_corpu_notification(
            idp.user,
            f"IDP Tahun {idp.period.year} Disetujui CLO",
            "IDP Anda telah diverifikasi CLO dan siap dituangkan ke dalam SKP (e-Kinerja BKN).",
        )
        sup_user = idp.supervisor or _resolve_supervisor_user(idp.user)
        if sup_user and sup_user.id != idp.user_id:
            _send_corpu_notification(
                sup_user,
                f"IDP Bawahan ({emp_name}) Disetujui CLO",
                f"IDP Tahun {idp.period.year} milik {emp_name} telah disahkan CLO. Pantau aktivasi SKP, realisasi JP, dan laporan triwulanan di tab Dialog Kinerja Bawahan.",
            )
        _log_corpu_activity(request.user, 'idp_clo_approve', f'Persetujuan CLO IDP: {emp_name}', 'IDP disetujui CLO dan siap Cascading SKP.', idp.id)
        return Response(EmployeeIDPSerializer(idp).data)

    @action(detail=True, methods=['post'], url_path='request-revision')
    def request_revision(self, request, pk=None):
        scope = self._get_role_scope(request.user)
        idp = EmployeeIDP.objects.filter(id=pk).first()
        if not idp:
            return Response({'error': 'IDP tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)
        if idp.status == 'VERIFIED_SUPERVISOR' and not scope['can_verify_kk']:
            return Response({'error': 'Hanya Kelompok Keahlian yang dapat mengembalikan IDP pada tahap ini.'}, status=status.HTTP_403_FORBIDDEN)
        if idp.status == 'VERIFIED_EXPERT_GROUP' and not scope['can_approve_clo']:
            return Response({'error': 'Hanya CLO yang dapat mengembalikan IDP pada tahap pengesahan CLO.'}, status=status.HTTP_403_FORBIDDEN)
        if idp.status not in ('VERIFIED_SUPERVISOR', 'VERIFIED_EXPERT_GROUP'):
            return Response(
                {'error': 'Hanya IDP pada tahap telaah Kelompok Keahlian / CLO yang dapat dikembalikan untuk revisi.'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        notes = (request.data.get('notes') or '').strip()
        if not notes:
            return Response({'error': 'Catatan revisi wajib diisi.'}, status=status.HTTP_400_BAD_REQUEST)
        requester_role = 'CLO' if idp.status == 'VERIFIED_EXPERT_GROUP' else 'Kelompok Keahlian'
        IDPPerformanceDialog.objects.create(
            idp=idp,
            conducted_at=timezone.now(),
            supervisor_notes=notes,
            agreed_summary=f'Dikembalikan oleh {requester_role} kepada pegawai untuk revisi.',
            created_by=request.user,
        )
        idp.plan_items.update(is_verified=False)
        idp.status = 'REVISION_REQUESTED'
        idp.supervisor_approved_at = None
        idp.expert_group_verified_at = None
        idp.clo_approved_at = None
        idp.save(update_fields=['status', 'supervisor_approved_at', 'expert_group_verified_at', 'clo_approved_at', 'updated_at'])
        _send_corpu_notification(
            idp.user,
            f"IDP Tahun {idp.period.year} Perlu Revisi ({requester_role})",
            f"[{requester_role}] {notes}",
        )
        _log_corpu_activity(request.user, 'idp_corpu_revision', f'Permintaan Revisi {requester_role} IDP: {idp.user.full_name or idp.user.username}', notes, idp.id)
        return Response(EmployeeIDPSerializer(idp).data)

    @action(detail=False, methods=['get'], url_path='export-form2')
    def export_form2(self, request):
        import math
        from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
        from openpyxl.utils import get_column_letter

        period_id = request.query_params.get('period_id')
        rumpun_filter = (request.query_params.get('rumpun') or '').strip()
        scope = self._get_role_scope(request.user)
        skj_map = self._build_skj_job_group_map()

        qs = IDPPlanItem.objects.select_related(
            'idp__user', 'idp__organization_unit', 'idp__period', 'linked_course'
        ).order_by('idp__organization_unit__name', 'idp__user__full_name', 'id')
        period_obj = None
        if period_id:
            qs = qs.filter(idp__period_id=period_id)
            period_obj = IDPPeriod.objects.filter(id=period_id).first()

        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = 'Formulir 2 Rekap IDP'
        ws.views.sheetView[0].showGridLines = True

        headers = [
            'No', 'Nama Pegawai', 'NIP', 'Unit Organisasi', 'Rumpun Kepakaran (SKJ)', 'Relevansi',
            'Tujuan / Kompetensi', 'Klasifikasi', 'Metode', 'Sumber / Pelaksana',
            'Waktu', 'Level Pelaksanaan', 'Prioritas', 'Target JP', 'Realisasi JP', 'Status Verifikasi'
        ]
        total_cols = len(headers)
        last_col = get_column_letter(total_cols)

        ws.merge_cells(f'A1:{last_col}1')
        ws['A1'] = 'SEKRETARIAT JENDERAL DEWAN PERWAKILAN DAERAH REPUBLIK INDONESIA'
        ws['A1'].font = Font(name='Calibri', size=13, bold=True, color='1B365D')
        ws['A1'].alignment = Alignment(horizontal='center', vertical='center')
        ws.row_dimensions[1].height = 24

        ws.merge_cells(f'A2:{last_col}2')
        period_title = period_obj.title if period_obj else 'Semua Siklus IDP'
        ws['A2'] = f'FORMULIR 2 — REKAPITULASI & VERIFIKASI IDP ASN CORPU ({period_title})'
        ws['A2'].font = Font(name='Calibri', size=11, bold=True, color='0F172A')
        ws['A2'].alignment = Alignment(horizontal='center', vertical='center')
        ws.row_dimensions[2].height = 20

        raw_items = list(qs)
        items = []
        job_group_cache = {}
        for it in raw_items:
            if it.idp_id not in job_group_cache:
                job_group_cache[it.idp_id] = self._resolve_idp_job_group(it.idp, skj_map)
            jg = job_group_cache[it.idp_id]
            if scope['is_kk_only'] and not scope['is_kk_chief']:
                allowed_fields = set(scope['kk_expertise_fields'] or [])
                allowed_units = set(scope['kk_unit_ids'] or [])
                if (allowed_fields or allowed_units) and (jg not in allowed_fields) and (it.idp.organization_unit_id not in allowed_units):
                    continue
            if rumpun_filter and jg != rumpun_filter:
                continue
            items.append((it, jg))

        verified_cnt = sum(1 for it, _ in items if it.is_verified)
        ws.merge_cells(f'A3:{last_col}3')
        ws['A3'] = f'Total Butir: {len(items)}  |  Terverifikasi: {verified_cnt}  |  Belum Verifikasi: {len(items) - verified_cnt}'
        ws['A3'].font = Font(name='Calibri', size=10, italic=True, color='475569')
        ws['A3'].alignment = Alignment(horizontal='center', vertical='center')
        ws.row_dimensions[3].height = 18
        ws.row_dimensions[4].height = 8

        h_row = 5
        for c_idx, h_txt in enumerate(headers, start=1):
            c = ws.cell(row=h_row, column=c_idx, value=h_txt)
            c.font = Font(name='Calibri', size=10, bold=True, color='FFFFFF')
            c.fill = PatternFill(start_color='1E3A8A', end_color='1E3A8A', fill_type='solid')
            c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
            c.border = Border(
                left=Side(style='thin', color='CBD5E1'),
                right=Side(style='thin', color='CBD5E1'),
                top=Side(style='thin', color='1E3A8A'),
                bottom=Side(style='medium', color='0F172A'),
            )
        ws.row_dimensions[h_row].height = 28

        col_widths = [6, 26, 20, 28, 30, 12, 34, 18, 16, 26, 16, 18, 12, 12, 12, 18]
        for c_idx, w in enumerate(col_widths, start=1):
            ws.column_dimensions[get_column_letter(c_idx)].width = w

        thin_b = Border(
            left=Side(style='thin', color='CBD5E1'),
            right=Side(style='thin', color='CBD5E1'),
            top=Side(style='thin', color='CBD5E1'),
            bottom=Side(style='thin', color='CBD5E1'),
        )
        alt_f = PatternFill(start_color='F8FAFC', end_color='F8FAFC', fill_type='solid')
        wht_f = PatternFill(start_color='FFFFFF', end_color='FFFFFF', fill_type='solid')

        cur_r = h_row + 1
        total_tgt_jp = 0
        total_real_jp = 0
        for idx, (it, jg) in enumerate(items, start=1):
            unit_name = it.idp.organization_unit.name if it.idp.organization_unit else '-'
            tgt_jp = int(it.target_jp or 0)
            real_jp = int(it.realized_jp or 0)
            total_tgt_jp += tgt_jp
            total_real_jp += real_jp
            r_vals = [
                idx,
                it.idp.user.full_name or it.idp.user.username,
                it.idp.user.nip or '-',
                unit_name,
                jg or '-',
                it.relevance_code or '-',
                it.competency_description or '-',
                it.get_competency_category_display(),
                it.verified_method or it.method,
                it.verified_executor or (it.linked_course.title if it.linked_course else (it.learning_source or '-')),
                it.planned_timeframe or '-',
                it.verified_level or it.proposed_level,
                it.priority,
                tgt_jp,
                real_jp,
                'Terverifikasi' if it.is_verified else 'Belum',
            ]
            rf = alt_f if idx % 2 == 0 else wht_f
            max_ln = 1
            for c_idx, val in enumerate(r_vals, start=1):
                c = ws.cell(row=cur_r, column=c_idx, value=val)
                c.font = Font(name='Calibri', size=10, color='0F172A')
                c.fill = rf
                c.border = thin_b
                if c_idx in (14, 15):
                    c.number_format = '#,##0'
                    c.alignment = Alignment(horizontal='right', vertical='top')
                elif c_idx in (1, 3, 6, 12, 13, 16):
                    c.alignment = Alignment(horizontal='center', vertical='top', wrap_text=True)
                else:
                    c.alignment = Alignment(horizontal='left', vertical='top', wrap_text=True)
                    col_w = max(col_widths[c_idx - 1] - 2, 10)
                    est_ln = sum(max(1, math.ceil(len(ln) / col_w)) for ln in str(val or '').split('\n'))
                    max_ln = max(max_ln, est_ln)
            ws.row_dimensions[cur_r].height = max(20, min(120, max_ln * 14 + 6))
            cur_r += 1

        # Baris Total Keseluruhan
        tot_fill = PatternFill(start_color='E2E8F0', end_color='E2E8F0', fill_type='solid')
        tot_border = Border(
            left=Side(style='thin', color='94A3B8'),
            right=Side(style='thin', color='94A3B8'),
            top=Side(style='medium', color='1E3A8A'),
            bottom=Side(style='double', color='1E3A8A'),
        )
        ws.merge_cells(f'A{cur_r}:M{cur_r}')
        ws.cell(row=cur_r, column=1, value=f'TOTAL KESELURUHAN ({len(items)} BUTIR)')
        for c_idx in range(1, total_cols + 1):
            c = ws.cell(row=cur_r, column=c_idx)
            c.font = Font(name='Calibri', size=10, bold=True, color='0F172A')
            c.fill = tot_fill
            c.border = tot_border
            if c_idx == 14:
                c.value = total_tgt_jp
                c.number_format = '#,##0'
                c.alignment = Alignment(horizontal='right', vertical='center')
            elif c_idx == 15:
                c.value = total_real_jp
                c.number_format = '#,##0'
                c.alignment = Alignment(horizontal='right', vertical='center')
            elif c_idx <= 13:
                c.alignment = Alignment(horizontal='right', vertical='center')
            else:
                c.value = f'{verified_cnt}/{len(items)}'
                c.alignment = Alignment(horizontal='center', vertical='center')
        ws.row_dimensions[cur_r].height = 24

        ws.freeze_panes = f'A{h_row + 1}'
        ws.page_setup.orientation = ws.ORIENTATION_LANDSCAPE
        ws.page_setup.paperSize = ws.PAPERSIZE_A4
        ws.sheet_properties.pageSetUpPr.fitToPage = True
        ws.page_setup.fitToWidth = 1
        ws.page_setup.fitToHeight = 0

        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        response = HttpResponse(
            buf.getvalue(),
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        response['Content-Disposition'] = 'attachment; filename="Formulir_2_Rekap_IDP_Corpu.xlsx"'
        return response


class HCDPEvaluationViewSet(viewsets.ModelViewSet):
    """CRUD Evaluasi HCDP Instansi (Formulir 7, 8, & 9) + Integrasi Metrik LMS & Kirkpatrick."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsHCDPManager]
    serializer_class = HCDPEvaluationSerializer

    def get_queryset(self):
        qs = HCDPEvaluation.objects.select_related(
            'hcdp_program__competency_need__mandate',
            'evaluated_by',
        ).order_by('-evaluation_year', 'id')
        period_id = self.request.query_params.get('hcdp_period')
        if period_id:
            qs = qs.filter(hcdp_program__competency_need__mandate__hcdp_period_id=period_id)
        return qs

    def perform_create(self, serializer):
        serializer.save(evaluated_by=self.request.user)

    @action(detail=False, methods=['get'], url_path='lms-metrics')
    def lms_metrics(self, request):
        """Mengambil agregat peserta LMS, Kirkpatrick L1, serta realisasi IDP & L3-L4 Atasan per program HCDP."""
        period_id = request.query_params.get('hcdp_period')
        progs = HCDPLearningProgram.objects.select_related(
            'linked_course', 'competency_need__competency', 'competency_need__mandate__hcdp_period'
        )
        period_obj = None
        if period_id:
            progs = progs.filter(competency_need__mandate__hcdp_period_id=period_id)
            period_obj = HCDPPeriod.objects.filter(id=period_id).first()

        plan_qs = IDPPlanItem.objects.filter(idp__status__in=('APPROVED_CLO', 'ACTIVE_SKP'))
        tri_qs = IDPTriwulanEvaluation.objects.filter(idp__status__in=('APPROVED_CLO', 'ACTIVE_SKP'))
        if period_obj:
            plan_qs = plan_qs.filter(
                idp__period__year__gte=period_obj.start_year,
                idp__period__year__lte=period_obj.end_year,
            )
            tri_qs = tri_qs.filter(
                idp__period__year__gte=period_obj.start_year,
                idp__period__year__lte=period_obj.end_year,
            )

        plan_rows = list(plan_qs.values('idp_id', 'idp__user_id', 'linked_course_id', 'competency_id', 'competency_description', 'realized_jp'))
        tri_rows = list(tri_qs.values('idp_id', 'kirkpatrick_l3_behavior_score', 'kirkpatrick_l4_impact_score'))
        tri_by_idp = {}
        for tr in tri_rows:
            tri_by_idp.setdefault(tr['idp_id'], []).append(tr)

        metrics = []
        for p in progs:
            course = p.linked_course
            enrolled_count = EnrolledCourse.objects.filter(course=course).count() if course else 0
            eval_agg = (
                KirkpatrickEvaluation.objects.filter(course=course).aggregate(
                    avg_score=Avg('average_score'),
                    eval_count=Count('id'),
                )
                if course
                else {'avg_score': 0, 'eval_count': 0}
            )
            l2_agg = {'avg_score': 0, 'attempt_count': 0}
            completion_avg = 0
            pre_test_avg = 0.0
            post_test_avg = 0.0
            n_gain_avg = 0.0
            n_gain_count = 0
            if course:
                post_quiz_qs = QuizAttempt.objects.filter(quiz__course=course).exclude(attempt_type='pre_test')
                if not post_quiz_qs.exists():
                    post_quiz_qs = QuizAttempt.objects.filter(quiz__course=course)
                l2_agg = post_quiz_qs.aggregate(
                    avg_score=Avg('score'),
                    attempt_count=Count('id'),
                )
                pre_qs = QuizAttempt.objects.filter(quiz__course=course, attempt_type='pre_test').order_by('-date_attempted')
                post_only_qs = QuizAttempt.objects.filter(quiz__course=course, attempt_type='post_test').order_by('-date_attempted')
                if pre_qs.exists():
                    pre_test_avg = round(float(pre_qs.aggregate(avg_score=Avg('score'))['avg_score'] or 0), 1)
                if post_only_qs.exists():
                    post_test_avg = round(float(post_only_qs.aggregate(avg_score=Avg('score'))['avg_score'] or 0), 1)
                if pre_qs.exists() and post_only_qs.exists():
                    pre_by_user = {}
                    for uid, sc in pre_qs.values_list('user_id', 'score'):
                        if uid not in pre_by_user and sc is not None:
                            pre_by_user[uid] = float(sc)
                    post_by_user = {}
                    for uid, sc in post_only_qs.values_list('user_id', 'score'):
                        if uid not in post_by_user and sc is not None:
                            post_by_user[uid] = float(sc)
                    n_gains = []
                    for uid, pre_score in pre_by_user.items():
                        if uid not in post_by_user:
                            continue
                        post_score = post_by_user[uid]
                        if pre_score >= 100.0:
                            hake_gain = 100.0 if post_score >= 100.0 else 0.0
                        else:
                            hake_gain = ((post_score - pre_score) / (100.0 - pre_score)) * 100.0
                        n_gains.append(max(0.0, min(100.0, hake_gain)))
                    if n_gains:
                        n_gain_count = len(n_gains)
                        n_gain_avg = round(sum(n_gains) / n_gain_count, 1)
                comp_agg = EnrolledCourse.objects.filter(course=course).aggregate(
                    avg_comp=Avg('cached_completion_percentage'),
                )
                completion_avg = round(float(comp_agg['avg_comp'] or 0), 1)

            comp_id = p.competency_need.competency_id
            comp_name_lower = (p.competency_need.competency_name or '').strip().lower()
            matched_idp_ids = set()
            matched_user_ids = set()
            idp_realized_jp = 0
            for it in plan_rows:
                course_match = p.linked_course_id and it['linked_course_id'] == p.linked_course_id
                comp_match = (comp_id and it['competency_id'] == comp_id) or (
                    comp_name_lower and comp_name_lower in (it['competency_description'] or '').lower()
                )
                if course_match or comp_match:
                    matched_idp_ids.add(it['idp_id'])
                    matched_user_ids.add(it['idp__user_id'])
                    idp_realized_jp += int(it['realized_jp'] or 0)

            l3_scores = []
            l4_scores = []
            for iid in matched_idp_ids:
                for tr in tri_by_idp.get(iid, []):
                    if tr['kirkpatrick_l3_behavior_score']:
                        l3_scores.append(tr['kirkpatrick_l3_behavior_score'])
                    if tr['kirkpatrick_l4_impact_score']:
                        l4_scores.append(tr['kirkpatrick_l4_impact_score'])

            if not (course or matched_idp_ids):
                continue

            metrics.append({
                'hcdp_program_id': p.id,
                'program_name': p.competency_need.competency_name,
                'course_title': course.title if course else f'Program {p.method} ({p.pathway_display})',
                'enrolled_count': enrolled_count,
                'kirkpatrick_avg': round(float(eval_agg['avg_score'] or 0), 2),
                'kirkpatrick_count': eval_agg['eval_count'] or 0,
                'l2_learning_avg': round(float(l2_agg['avg_score'] or 0), 1),
                'l2_attempt_count': l2_agg['attempt_count'] or 0,
                'pre_test_avg': pre_test_avg,
                'post_test_avg': post_test_avg,
                'n_gain_avg': n_gain_avg,
                'n_gain_count': n_gain_count,
                'completion_avg': completion_avg,
                'idp_participants': len(matched_user_ids),
                'idp_realized_jp': idp_realized_jp,
                'avg_l3_behavior': round(sum(l3_scores) / len(l3_scores), 2) if l3_scores else 0,
                'avg_l4_result': round(sum(l4_scores) / len(l4_scores), 2) if l4_scores else 0,
                'l3l4_count': max(len(l3_scores), len(l4_scores)),
            })
        return Response(metrics)


class UnitIKUViewSet(viewsets.ModelViewSet):
    """CRUD + Impor Excel/CSV Master Data IKU & Sasaran Strategis (Renstra)."""
    authentication_classes = [JWTAuthentication]
    serializer_class = UnitIKUSerializer
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    pagination_class = None

    def get_permissions(self):
        if self.request.method in ('GET', 'HEAD', 'OPTIONS'):
            return [IsCorpuMember()]
        return [IsSuperAdminOrAdminForCorpu()]

    def get_queryset(self):
        qs = UnitIKU.objects.select_related('organization_unit', 'parent_iku')
        year = self.request.query_params.get('year')
        if year:
            qs = qs.filter(year=year)
        level = self.request.query_params.get('level')
        if level:
            qs = qs.filter(level=level)
        unit_id = self.request.query_params.get('organization_unit')
        if unit_id:
            qs = qs.filter(organization_unit_id=unit_id)
        q = (self.request.query_params.get('q') or '').strip()
        if q:
            qs = qs.filter(
                Q(code__icontains=q)
                | Q(title__icontains=q)
                | Q(indicator_name__icontains=q)
                | Q(unit_name_text__icontains=q)
                | Q(organization_unit__name__icontains=q)
            )
        return qs

    def _save_with_synced_unit_text(self, serializer, **extra):
        if 'organization_unit' in serializer.validated_data:
            org_unit = serializer.validated_data.get('organization_unit')
            if org_unit is not None:
                extra['unit_name_text'] = org_unit.name
            elif 'unit_name_text' not in serializer.validated_data:
                extra['unit_name_text'] = ''
        return serializer.save(**extra)

    def perform_create(self, serializer):
        self._save_with_synced_unit_text(serializer, created_by=self.request.user)

    def perform_update(self, serializer):
        self._save_with_synced_unit_text(serializer)

    @action(detail=False, methods=['get'], url_path='import-template')
    def import_template(self, request):
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = 'IKU & Sasaran Strategis'
        headers = ['year', 'code', 'level', 'parent_iku_code', 'unit_name', 'title', 'indicator_name', 'target_value']
        ws.append(headers)
        ws.append([
            2026,
            'SS-01',
            'STRATEGIS',
            '',
            'Pusat Perancangan dan Kajian Kebijakan Hukum',
            'Meningkatnya Kualitas Dukungan Legislasi, Pengawasan, dan Anggaran DPD RI',
            'Indeks Kepuasan Anggota DPD RI terhadap Dukungan Keahlian & Administrasi',
            '90%',
        ])
        ws.append([
            2026,
            'SP-01',
            'PROGRAM',
            'SS-01',
            'Biro Persidangan II',
            'Tersedianya dukungan bahan dan keahlian legislasi rancangan undang-undang',
            'Nilai kualitas dukungan bahan & keahlian legislasi RUU sesuai standar',
            'Sesuai Standar',
        ])
        ref_ws = wb.create_sheet(title='Referensi Unit Kerja')
        ref_ws.append(['unit_name'])
        for uname in OrganizationUnit.objects.order_by('name').values_list('name', flat=True):
            ref_ws.append([uname])
        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        response = HttpResponse(
            buf.getvalue(),
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        response['Content-Disposition'] = 'attachment; filename="template_iku_renstra.xlsx"'
        return response

    @action(detail=False, methods=['post'], url_path='import-file')
    def import_file(self, request):
        uploaded = request.FILES.get('file')
        if not uploaded:
            return Response({'error': 'File Excel/CSV wajib diunggah.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            rows = _read_tabular_upload(uploaded)
        except ValueError as exc:
            return Response({'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)

        created_count = 0
        updated_count = 0
        errors = []
        unmatched_units = []
        unmatched_parents = []
        valid_levels = {'STRATEGIS', 'PROGRAM', 'KEGIATAN'}
        level_order = {'STRATEGIS': 0, 'PROGRAM': 1, 'KEGIATAN': 2}
        unit_map = {u.name.strip().lower(): u for u in OrganizationUnit.objects.all()}

        # Urutkan agar STRATEGIS diproses sebelum PROGRAM, dan PROGRAM sebelum KEGIATAN
        indexed_rows = list(enumerate(rows, start=2))
        indexed_rows.sort(key=lambda item: level_order.get((item[1].get('level') or item[1].get('tingkatan') or 'KEGIATAN').strip().upper(), 2))

        for idx, row in indexed_rows:
            code = (row.get('code') or row.get('kode') or '').strip()
            title = (row.get('title') or row.get('sasaran / program / kegiatan') or '').strip()
            if not code or not title:
                errors.append(f"Baris {idx}: kolom 'code' dan 'title' wajib diisi.")
                continue

            try:
                year = int(row.get('year') or row.get('tahun') or 2026)
            except ValueError:
                year = 2026

            level = (row.get('level') or row.get('tingkatan') or 'KEGIATAN').strip().upper()
            if level not in valid_levels:
                level = 'KEGIATAN'

            unit_name = (row.get('unit_name') or row.get('unit kerja') or '').strip()
            matched_unit = unit_map.get(unit_name.lower()) if unit_name else None
            if not matched_unit:
                if unit_name and unit_name not in unmatched_units:
                    unmatched_units.append(unit_name)
                errors.append(
                    f"Baris {idx} ({code}): Unit Kerja '{unit_name or '-'}' wajib diisi dan cocok dengan master OrganizationUnit."
                )
                continue

            parent_code = (row.get('parent_iku_code') or '').strip()
            parent_obj = None
            if level in ('PROGRAM', 'KEGIATAN'):
                required_parent_level = 'STRATEGIS' if level == 'PROGRAM' else 'PROGRAM'
                if not parent_code:
                    errors.append(
                        f"Baris {idx} ({code}): 'parent_iku_code' wajib diisi ({required_parent_level}) untuk tingkatan {level}."
                    )
                    continue
                parent_obj = UnitIKU.objects.filter(year=year, code=parent_code).first()
                if not parent_obj or parent_obj.code == code:
                    label = f"{year}:{parent_code}"
                    if label not in unmatched_parents:
                        unmatched_parents.append(label)
                    errors.append(
                        f"Baris {idx} ({code}): Induk IKU '{parent_code}' tahun {year} tidak ditemukan."
                    )
                    continue
                if parent_obj.level != required_parent_level:
                    errors.append(
                        f"Baris {idx} ({code}): Induk '{parent_code}' bertingkat {parent_obj.level}, seharusnya {required_parent_level}."
                    )
                    continue

            indicator_name = row.get('indicator_name') if 'indicator_name' in row else row.get('indikator kinerja', '')
            target_value = row.get('target_value') if 'target_value' in row else row.get('target', '')

            defaults = {
                'level': level,
                'organization_unit': matched_unit,
                'unit_name_text': matched_unit.name,
                'parent_iku': parent_obj if level != 'STRATEGIS' else None,
                'title': title,
                'indicator_name': indicator_name,
                'target_value': target_value,
                'is_active': True,
                'created_by': request.user,
            }
            _, created = UnitIKU.objects.update_or_create(year=year, code=code, defaults=defaults)
            if created:
                created_count += 1
            else:
                updated_count += 1

        return Response({
            'created': created_count,
            'updated': updated_count,
            'errors': errors,
            'unmatched_units': unmatched_units,
            'unmatched_parents': unmatched_parents,
            'total_processed': created_count + updated_count,
        })

    @action(detail=False, methods=['get'], url_path='export-excel')
    def export_excel(self, request):
        from openpyxl.styles import Alignment, Font, PatternFill
        from openpyxl.utils import get_column_letter

        qs = self.get_queryset()
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = 'Master IKU & Renstra'

        headers = [
            'No',
            'Tahun',
            'Kode',
            'Tingkatan',
            'parent_iku_code',
            'Unit Kerja',
            'Status Keterhubungan Unit',
            'Sasaran / Program / Kegiatan',
            'Indikator Kinerja',
            'Target',
            'Status',
        ]
        header_fill = PatternFill(start_color='1B365D', end_color='1B365D', fill_type='solid')
        header_font = Font(name='Calibri', size=10, bold=True, color='FFFFFF')
        for col_idx, h in enumerate(headers, start=1):
            c = ws.cell(row=1, column=col_idx, value=h)
            c.font = header_font
            c.fill = header_fill
            c.alignment = Alignment(horizontal='center', vertical='center')

        for idx, item in enumerate(qs, start=1):
            if item.organization_unit:
                unit_name = item.organization_unit.name
                link_status = 'Terhubung Unit'
            elif item.level == 'STRATEGIS':
                unit_name = item.unit_name_text or 'Instansi (Setjen DPD RI)'
                link_status = 'Level Instansi'
            else:
                unit_name = item.unit_name_text or 'Instansi (Setjen DPD RI)'
                link_status = 'Teks Fallback'

            ws.append([
                idx,
                item.year,
                item.code,
                item.level,
                item.parent_iku.code if item.parent_iku else '',
                unit_name,
                link_status,
                item.title,
                item.indicator_name or '',
                item.target_value or '',
                'Aktif' if item.is_active else 'Nonaktif',
            ])

        for i, w in enumerate([6, 8, 12, 14, 16, 40, 24, 52, 48, 18, 10], start=1):
            ws.column_dimensions[get_column_letter(i)].width = w

        buf = io.BytesIO()
        wb.save(buf)
        buf.seek(0)
        year_param = request.query_params.get('year')
        filename = f'Master_IKU_Renstra_{year_param}.xlsx' if year_param else 'Master_IKU_Renstra.xlsx'
        response = HttpResponse(
            buf.getvalue(),
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response


class CorpuExecutiveAnalyticsAPIView(APIView):
    """
    Dashboard Analitik Eksekutif ASN Corpu:
    Menggabungkan kepatuhan 20 JP ASN internal, progres IDP per unit kerja,
    serapan anggaran HCDP, serta Audit Trail tata kelola Corpu.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsCorpuMember]

    def get(self, request):
        from datetime import date
        current_year = int(request.query_params.get('year') or date.today().year)

        # 1. Kepatuhan 20 JP ASN Internal (dari Sertifikat Valid + Realisasi IDP terverifikasi)
        internal_users = User.objects.filter(
            Q(is_internal=True) | Q(user_type='INTERNAL')
        ).select_related('profile', 'profile__organization_unit')
        total_internal = internal_users.count()

        cert_jp_by_user = dict(
            Certificate.objects.filter(
                user__in=internal_users,
                is_valid=True,
                date__year=current_year,
            ).exclude(integrity_status='rejected').values('user_id').annotate(
                jp=Sum('course__total_jam_pelatihan')
            ).values_list('user_id', 'jp')
        )
        idp_jp_by_user = dict(
            IDPPlanItem.objects.filter(
                idp__user__in=internal_users,
                idp__period__year=current_year,
                evidence_verified=True,
            ).values('idp__user_id').annotate(
                jp=Sum('realized_jp')
            ).values_list('idp__user_id', 'jp')
        )

        jp_compliant = 0
        jp_in_progress = 0
        jp_not_started = 0
        for u in internal_users:
            total_jp = int(cert_jp_by_user.get(u.id) or 0) + int(idp_jp_by_user.get(u.id) or 0)
            if total_jp >= 20:
                jp_compliant += 1
            elif total_jp > 0:
                jp_in_progress += 1
            else:
                jp_not_started += 1

        # 2. Progres IDP per Status & Unit Kerja
        idp_qs = EmployeeIDP.objects.filter(period__year=current_year).select_related('organization_unit')
        status_counts = list(idp_qs.values('status').annotate(total=Count('id')))
        unit_map = {}
        for idp in idp_qs:
            u_name = idp.organization_unit.name if idp.organization_unit else 'Belum Terpetakan'
            if u_name not in unit_map:
                unit_map[u_name] = {'unit_name': u_name, 'total': 0, 'approved_or_active': 0, 'in_review': 0, 'draft': 0}
            unit_map[u_name]['total'] += 1
            if idp.status in ('APPROVED_CLO', 'ACTIVE_SKP'):
                unit_map[u_name]['approved_or_active'] += 1
            elif idp.status in ('DRAFT', 'REVISION_REQUESTED'):
                unit_map[u_name]['draft'] += 1
            else:
                unit_map[u_name]['in_review'] += 1

        # 3. Anggaran & Realisasi HCDP (5 Tahun vs Tahun Berjalan)
        hcdp_period = HCDPPeriod.objects.order_by('-start_year').first()
        hcdp_estimated = 0
        hcdp_realized = 0
        annual_estimated = 0
        annual_realized = 0
        hcdp_programs_count = 0
        pending_hcdp_eval_count = 0
        if hcdp_period:
            progs = list(HCDPLearningProgram.objects.filter(competency_need__mandate__hcdp_period=hcdp_period))
            hcdp_programs_count = len(progs)
            yr_str = str(current_year)
            evaluated_prog_ids = set(
                HCDPEvaluation.objects.filter(
                    hcdp_program__in=progs,
                    evaluation_year=current_year,
                ).values_list('hcdp_program_id', flat=True)
            )
            for p in progs:
                bud = float(p.estimated_budget or 0)
                hcdp_estimated += bud
                yt = p.yearly_targets or {}
                tot_5yr = sum(int(v or 0) for v in yt.values())
                yr_target = int(yt.get(yr_str) or 0)
                if bud > 0:
                    if tot_5yr > 0 and yr_str in yt:
                        annual_estimated += round(bud * yr_target / tot_5yr)
                    else:
                        annual_estimated += round(bud / 5)
                if yr_target > 0 and p.id not in evaluated_prog_ids:
                    pending_hcdp_eval_count += 1
            hcdp_realized = float(
                HCDPEvaluation.objects.filter(hcdp_program__in=progs).aggregate(s=Sum('realized_budget'))['s'] or 0
            )
            annual_realized = float(
                HCDPEvaluation.objects.filter(
                    hcdp_program__in=progs,
                    evaluation_year=current_year,
                ).aggregate(s=Sum('realized_budget'))['s'] or 0
            )

        # 4. Audit Trail Tata Kelola Corpu (hingga 100 aktivitas terbaru)
        audit_logs = ActivityLog.objects.filter(activity_type='corpu_governance').select_related('user').order_by('-activity_date')[:100]
        audit_data = [
            {
                'id': log.id,
                'actor': log.user.full_name or log.user.username,
                'title': log.title,
                'description': log.description,
                'action': (log.metadata or {}).get('corpu_action', ''),
                'timestamp': log.activity_date,
            }
            for log in audit_logs
        ]

        # 5. Indeks Kesenjangan Kompetensi (IKK) Instansi & per Kategori/Unit (Bab 3.2 Persesjen)
        plan_items_qs = IDPPlanItem.objects.filter(
            idp__period__year=current_year
        ).select_related('idp__organization_unit', 'competency')
        cat_stats = {}
        unit_ikk = {}
        method_stats = {
            'FORMAL': {'method': 'FORMAL', 'label': 'Formal (10%)', 'benchmark_pct': 10, 'items': 0, 'target_jp': 0, 'realized_jp': 0},
            'SOCIAL': {'method': 'SOCIAL', 'label': 'Social (20%)', 'benchmark_pct': 20, 'items': 0, 'target_jp': 0, 'realized_jp': 0},
            'EXPERIENTIAL': {'method': 'EXPERIENTIAL', 'label': 'Experiential (70%)', 'benchmark_pct': 70, 'items': 0, 'target_jp': 0, 'realized_jp': 0},
        }
        priority_weights = {'TINGGI': 100, 'SEDANG': 60, 'RENDAH': 30}
        weighted_gap_sum = 0
        total_items = 0

        for item in plan_items_qs:
            total_items += 1
            m_key = item.method if item.method in method_stats else 'FORMAL'
            method_stats[m_key]['items'] += 1
            method_stats[m_key]['target_jp'] += int(item.target_jp or 0)
            if item.evidence_verified or item.is_completed:
                method_stats[m_key]['realized_jp'] += int(item.realized_jp or 0)
            cat = item.competency_category or 'TEKNIS'
            if cat not in cat_stats:
                cat_stats[cat] = {'category': cat, 'total': 0, 'completed': 0, 'high_priority': 0, 'gap_score': 0}
            cat_stats[cat]['total'] += 1
            if item.is_completed:
                cat_stats[cat]['completed'] += 1
            if item.priority == 'TINGGI':
                cat_stats[cat]['high_priority'] += 1

            item_gap = 0 if item.is_completed else priority_weights.get(item.priority, 60)
            weighted_gap_sum += item_gap
            cat_stats[cat]['gap_score'] += item_gap

            u_name = item.idp.organization_unit.name if item.idp.organization_unit else 'Belum Terpetakan'
            if u_name not in unit_ikk:
                unit_ikk[u_name] = {'unit_name': u_name, 'total_items': 0, 'completed_items': 0, 'high_priority_gaps': 0, 'gap_sum': 0}
            unit_ikk[u_name]['total_items'] += 1
            if item.is_completed:
                unit_ikk[u_name]['completed_items'] += 1
            if item.priority == 'TINGGI' and not item.is_completed:
                unit_ikk[u_name]['high_priority_gaps'] += 1
            unit_ikk[u_name]['gap_sum'] += item_gap

        cat_list = [
            {
                'category': c['category'],
                'total': c['total'],
                'completed': c['completed'],
                'high_priority': c['high_priority'],
                'ikk_index': round(c['gap_score'] / c['total'], 1) if c['total'] else 0,
            }
            for c in cat_stats.values()
        ]
        unit_ikk_list = [
            {
                'unit_name': u['unit_name'],
                'total_items': u['total_items'],
                'completed_items': u['completed_items'],
                'high_priority_gaps': u['high_priority_gaps'],
                'ikk_index': round(u['gap_sum'] / u['total_items'], 1) if u['total_items'] else 0,
            }
            for u in unit_ikk.values()
        ]
        overall_ikk = round(weighted_gap_sum / total_items, 1) if total_items else 0

        total_method_target_jp = sum(m['target_jp'] for m in method_stats.values())
        total_method_realized_jp = sum(m['realized_jp'] for m in method_stats.values())
        method_10_20_70_list = []
        for m in method_stats.values():
            method_10_20_70_list.append({
                **m,
                'target_share_pct': round((m['target_jp'] / total_method_target_jp) * 100, 1) if total_method_target_jp else 0,
                'realized_share_pct': round((m['realized_jp'] / total_method_realized_jp) * 100, 1) if total_method_realized_jp else 0,
            })

        # 6. Ringkasan Evaluasi Kirkpatrick Berlapis Level 1-4 (Pasal 6 Persesjen)
        hcdp_eval_qs = HCDPEvaluation.objects.all()
        if hcdp_period:
            hcdp_eval_qs = hcdp_eval_qs.filter(hcdp_program__competency_need__mandate__hcdp_period=hcdp_period)
        lms_l1_avg = KirkpatrickEvaluation.objects.aggregate(a=Avg('average_score'))['a']
        hcdp_l_agg = hcdp_eval_qs.aggregate(
            l1=Avg('kirkpatrick_l1_score'),
            l2=Avg('kirkpatrick_l2_score'),
            l3=Avg('kirkpatrick_l3_behavior_score'),
            l4=Avg('kirkpatrick_l4_result_score'),
        )
        triwulan_agg = IDPTriwulanEvaluation.objects.filter(idp__period__year=current_year).aggregate(
            l3=Avg('kirkpatrick_l3_behavior_score'),
            l4=Avg('kirkpatrick_l4_impact_score'),
        )
        l3_vals = [float(v) for v in (hcdp_l_agg['l3'], triwulan_agg['l3']) if v is not None]
        l4_vals = [float(v) for v in (hcdp_l_agg['l4'], triwulan_agg['l4']) if v is not None]

        l2_avg_val = hcdp_l_agg['l2']
        if l2_avg_val is None and hcdp_period:
            linked_course_ids = list(
                HCDPLearningProgram.objects.filter(
                    competency_need__mandate__hcdp_period=hcdp_period,
                    linked_course__isnull=False,
                ).values_list('linked_course_id', flat=True)
            )
            if linked_course_ids:
                l2_avg_val = (
                    QuizAttempt.objects.filter(quiz__course_id__in=linked_course_ids)
                    .exclude(attempt_type='pre_test')
                    .aggregate(a=Avg('score'))['a']
                )

        # 7. Ringkasan Re-entry & Diseminasi Alumni Tugas Belajar S2/S3 (Pasal 7 Persesjen)
        reentry_qs = ReentryDisseminationPlan.objects.all()
        if hcdp_period:
            reentry_qs = reentry_qs.filter(hcdp_period=hcdp_period)

        periods_list = list(IDPPeriod.objects.order_by('-year').values('year', 'title', 'is_active'))
        current_period_obj = next((p for p in periods_list if p['year'] == current_year), None)
        status_lookup = {s['status']: s['total'] for s in status_counts}
        idp_queue = {
            'draft_or_revision': status_lookup.get('DRAFT', 0) + status_lookup.get('REVISION_REQUESTED', 0),
            'pending_supervisor': status_lookup.get('SUBMITTED_TO_SUPERVISOR', 0) + status_lookup.get('PERFORMANCE_DIALOG', 0),
            'pending_kk': status_lookup.get('VERIFIED_SUPERVISOR', 0),
            'pending_clo': status_lookup.get('VERIFIED_EXPERT_GROUP', 0),
            'approved_or_active': status_lookup.get('APPROVED_CLO', 0) + status_lookup.get('ACTIVE_SKP', 0),
        }

        l1_final = round(float(hcdp_l_agg['l1'] or lms_l1_avg or 0), 2)
        l2_final = round(float(l2_avg_val or 0), 1)
        l3_final = round(sum(l3_vals) / len(l3_vals), 2) if l3_vals else 0
        l4_final = round(sum(l4_vals) / len(l4_vals), 2) if l4_vals else 0

        if request.query_params.get('export') == 'xlsx':
            from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
            from openpyxl.utils import get_column_letter

            wb = openpyxl.Workbook()
            hdr_fill = PatternFill(start_color='1B365D', end_color='1B365D', fill_type='solid')
            alt_fill = PatternFill(start_color='F8FAFC', end_color='F8FAFC', fill_type='solid')
            wht_fill = PatternFill(start_color='FFFFFF', end_color='FFFFFF', fill_type='solid')
            meta_fill = PatternFill(start_color='EFF6FF', end_color='EFF6FF', fill_type='solid')
            thin = Side(style='thin', color='CBD5E1')
            border = Border(left=thin, right=thin, top=thin, bottom=thin)

            def style_sheet_header(ws, title_text, subtitle_text, headers, col_widths):
                ncols = len(headers)
                ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=ncols)
                ws.cell(1, 1, title_text).font = Font(bold=True, size=13, color='1B365D')
                ws.cell(1, 1).alignment = Alignment(horizontal='left', vertical='center')
                ws.row_dimensions[1].height = 24

                ws.merge_cells(start_row=2, start_column=1, end_row=2, end_column=ncols)
                c_sub = ws.cell(2, 1, subtitle_text)
                c_sub.font = Font(size=9, italic=True, color='475569')
                c_sub.fill = meta_fill
                c_sub.alignment = Alignment(horizontal='left', vertical='center')
                ws.row_dimensions[2].height = 20

                hdr_row = 4
                ws.row_dimensions[hdr_row].height = 24
                for idx_col, h_text in enumerate(headers, start=1):
                    c = ws.cell(hdr_row, idx_col, h_text)
                    c.font = Font(bold=True, size=10, color='FFFFFF')
                    c.fill = hdr_fill
                    c.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
                    c.border = border
                    ws.column_dimensions[get_column_letter(idx_col)].width = col_widths[idx_col - 1]
                ws.freeze_panes = f'A{hdr_row + 1}'
                return hdr_row + 1

            # Sheet 1: Ringkasan Eksekutif
            ws1 = wb.active
            ws1.title = f"Ringkasan Eksekutif {current_year}"
            r = style_sheet_header(
                ws1,
                f"SEKRETARIAT JENDERAL DPD RI — LAPORAN EKSEKUTIF ASN CORPU ({current_year})",
                f"Dicetak: {timezone.localtime(timezone.now()).strftime('%d/%m/%Y %H:%M')} WIB | Periode HCDP: {hcdp_period.title if hcdp_period else '-'}",
                ['No.', 'Indikator Eksekutif ASN Corpu', 'Nilai', 'Keterangan / Basis Perhitungan'],
                [6, 42, 22, 52],
            )
            summary_rows = [
                (1, 'Tahun Pelaporan', current_year, current_period_obj['title'] if current_period_obj else 'Siklus Tahun Pelaporan'),
                (2, 'Total Pegawai Internal', total_internal, 'Seluruh akun pegawai internal Setjen DPD RI'),
                (3, 'Pegawai Patuh >= 20 JP', jp_compliant, f'Sertifikat LMS sah + realisasi RPL IDP tahun {current_year}'),
                (4, 'Tingkat Kepatuhan >= 20 JP (%)', f"{round((jp_compliant / total_internal) * 100, 1) if total_internal else 0}%", f'Berproses: {jp_in_progress} org | Belum mulai: {jp_not_started} org'),
                (5, 'Total Dokumen IDP', idp_qs.count(), f"Disetujui CLO/SKP: {idp_queue['approved_or_active']} | Antrean Review: {idp_queue['pending_supervisor'] + idp_queue['pending_kk'] + idp_queue['pending_clo']}"),
                (6, f'Estimasi Pagu HCDP Tahun {current_year} (IDR)', annual_estimated, f'Porsi proporsional tahun {current_year} dari {hcdp_programs_count} program Form 4-6'),
                (7, f'Realisasi Anggaran Tahun {current_year} (IDR)', annual_realized, f"Serapan tahun {current_year}: {round((annual_realized / annual_estimated) * 100, 1) if annual_estimated else 0}%"),
                (8, 'Total Pagu HCDP 5 Tahun (IDR)', hcdp_estimated, 'Akumulasi pagu seluruh program 2025-2029'),
                (9, 'Total Realisasi HCDP 5 Tahun (IDR)', hcdp_realized, f"Serapan 5 tahun: {round((hcdp_realized / hcdp_estimated) * 100, 1) if hcdp_estimated else 0}%"),
                (10, 'Indeks Kesenjangan Kompetensi (IKK)', overall_ikk if total_items else '-', f'Dihitung dari {total_items} butir kebutuhan IDP tahun {current_year} (0=optimal, 100=gap tinggi)'),
                (11, 'Kirkpatrick L1 Reaction (1-5)', l1_final, 'Rata-rata kepuasan peserta dari ulasan LMS / Form 9 HCDP'),
                (12, 'Kirkpatrick L2 Learning (%)', l2_final, 'Rata-rata nilai kuis/asesmen LMS / Form 9 HCDP'),
                (13, 'Kirkpatrick L3 Behavior (1-5)', l3_final, 'Rata-rata penerapan perilaku kerja (Atasan IDP & Form 9 HCDP)'),
                (14, 'Kirkpatrick L4 Result (1-5)', l4_final, 'Rata-rata dampak terhadap kinerja/IKU unit (Atasan IDP & Form 9 HCDP)'),
                (15, 'Alumni Re-entry S2/S3 (Total)', reentry_qs.count(), f"Selesai diseminasi: {reentry_qs.filter(dissemination_status='COMPLETED').count()} alumni"),
                (16, 'Komposisi 10-20-70 Instansi (Target JP)', f"{total_method_target_jp} JP", ' | '.join(f"{m['label']}: {m['target_jp']} JP ({m['target_share_pct']}%)" for m in method_10_20_70_list)),
                (17, 'Komposisi 10-20-70 Instansi (Realisasi Sah JP)', f"{total_method_realized_jp} JP", ' | '.join(f"{m['label']}: {m['realized_jp']} JP ({m['realized_share_pct']}%)" for m in method_10_20_70_list)),
            ]
            for idx_r, row_vals in enumerate(summary_rows):
                fill = alt_fill if idx_r % 2 else wht_fill
                for c_idx, val in enumerate(row_vals, start=1):
                    cell = ws1.cell(r, c_idx, val)
                    cell.fill = fill
                    cell.border = border
                    cell.alignment = Alignment(
                        horizontal='center' if c_idx == 1 else ('right' if isinstance(val, (int, float)) and c_idx == 3 else 'left'),
                        vertical='center',
                        wrap_text=True,
                    )
                    if isinstance(val, (int, float)) and c_idx == 3 and 'IDR' in row_vals[1]:
                        cell.number_format = '#,##0'
                r += 1

            # Sheet 2: IKK & IDP per Unit
            ws2 = wb.create_sheet(title="IKK & IDP per Unit")
            r2 = style_sheet_header(
                ws2,
                f"REKAPITULASI PROGRES IDP & SKOR IKK PER UNIT ORGANISASI ({current_year})",
                f"Total Unit Tercatat: {len(unit_map)} | Total Butir Kebutuhan IDP: {total_items}",
                ['No.', 'Unit Organisasi', 'Total IDP', 'Draf/Revisi', 'Proses Review', 'Disetujui CLO / SKP', 'Butir IDP', 'Gap Prioritas Tinggi', 'Skor IKK'],
                [6, 42, 12, 14, 15, 20, 12, 20, 12],
            )
            unit_ikk_lookup = {u['unit_name']: u for u in unit_ikk_list}
            for idx_u, u in enumerate(sorted(unit_map.values(), key=lambda x: x['total'], reverse=True), start=1):
                ikk_u = unit_ikk_lookup.get(u['unit_name'], {})
                row_vals = [
                    idx_u,
                    u['unit_name'],
                    u['total'],
                    u['draft'],
                    u['in_review'],
                    u['approved_or_active'],
                    ikk_u.get('total_items', 0),
                    ikk_u.get('high_priority_gaps', 0),
                    ikk_u.get('ikk_index', 0),
                ]
                fill = alt_fill if idx_u % 2 == 0 else wht_fill
                for c_idx, val in enumerate(row_vals, start=1):
                    cell = ws2.cell(r2, c_idx, val)
                    cell.fill = fill
                    cell.border = border
                    cell.alignment = Alignment(horizontal='left' if c_idx == 2 else 'center', vertical='center', wrap_text=True)
                r2 += 1

            # Sheet 3: Audit Trail Tata Kelola Corpu (100 Aktivitas Terbaru)
            ws3 = wb.create_sheet(title="Audit Trail Corpu")
            r3 = style_sheet_header(
                ws3,
                "AUDIT TRAIL TATA KELOLA ASN CORPORATE UNIVERSITY",
                f"Menampilkan {len(audit_data)} catatan aktivitas tata kelola Corpu terbaru",
                ['No.', 'Waktu (WIB)', 'Aktor', 'Kode Aksi', 'Judul Aktivitas', 'Rincian'],
                [6, 20, 28, 22, 34, 52],
            )
            for idx_a, a in enumerate(audit_data, start=1):
                ts_str = timezone.localtime(a['timestamp']).strftime('%d/%m/%Y %H:%M:%S') if a.get('timestamp') else '-'
                row_vals = [idx_a, ts_str, a['actor'], a['action'] or '-', a['title'], a['description']]
                fill = alt_fill if idx_a % 2 == 0 else wht_fill
                for c_idx, val in enumerate(row_vals, start=1):
                    cell = ws3.cell(r3, c_idx, val)
                    cell.fill = fill
                    cell.border = border
                    cell.alignment = Alignment(horizontal='center' if c_idx == 1 else 'left', vertical='center', wrap_text=True)
                r3 += 1

            resp = HttpResponse(
                content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            )
            resp['Content-Disposition'] = f'attachment; filename="Laporan_Eksekutif_Corpu_{current_year}.xlsx"'
            wb.save(resp)
            return resp

        return Response({
            'year': current_year,
            'last_updated': timezone.now().isoformat(),
            'available_years': periods_list,
            'period_context': {
                'year': current_year,
                'title': current_period_obj['title'] if current_period_obj else f'Tahun Pelaporan {current_year}',
                'is_active': bool(current_period_obj['is_active']) if current_period_obj else False,
                'is_manual_archive': current_year <= 2026,
            },
            'jp_compliance': {
                'total_internal': total_internal,
                'compliant': jp_compliant,
                'in_progress': jp_in_progress,
                'not_started': jp_not_started,
                'compliance_rate': round((jp_compliant / total_internal) * 100, 1) if total_internal else 0,
            },
            'idp_summary': {
                'total_idps': idp_qs.count(),
                'status_counts': status_counts,
                'queue': idp_queue,
                'by_unit': sorted(unit_map.values(), key=lambda x: x['total'], reverse=True),
            },
            'hcdp_budget': {
                'period_title': hcdp_period.title if hcdp_period else '-',
                'programs_count': hcdp_programs_count,
                'pending_eval_count': pending_hcdp_eval_count,
                'estimated_budget': hcdp_estimated,
                'realized_budget': hcdp_realized,
                'absorption_rate': round((hcdp_realized / hcdp_estimated) * 100, 1) if hcdp_estimated else 0,
                'annual_estimated_budget': annual_estimated,
                'annual_realized_budget': annual_realized,
                'annual_absorption_rate': round((annual_realized / annual_estimated) * 100, 1) if annual_estimated else 0,
                'total_eval_participants': sum(int(e.realized_participants or 0) for e in hcdp_eval_qs),
                'cost_per_participant': (
                    round(annual_realized / sum(int(e.realized_participants or 0) for e in hcdp_eval_qs))
                    if sum(int(e.realized_participants or 0) for e in hcdp_eval_qs) > 0 else 0
                ),
                'cost_per_jp': (
                    round(annual_realized / total_method_realized_jp)
                    if total_method_realized_jp > 0 else 0
                ),
                'roti_effectiveness_index': round(
                    ((float(l2_final or 0) / 20.0) * 0.4) + (float(l3_final or 0) * 0.3) + (float(l4_final or 0) * 0.3),
                    2,
                ) if (l2_final or l3_final or l4_final) else 0,
            },
            'ikk_summary': {
                'overall_ikk_index': overall_ikk,
                'total_items': total_items,
                'by_category': cat_list,
                'by_unit': sorted(unit_ikk_list, key=lambda x: x['ikk_index'], reverse=True),
            },
            'kirkpatrick_summary': {
                'l1_reaction_avg': l1_final,
                'l2_learning_avg': l2_final,
                'l3_behavior_avg': l3_final,
                'l4_result_avg': l4_final,
                'hcdp_eval_count': hcdp_eval_qs.count(),
            },
            'reentry_summary': {
                'total': reentry_qs.count(),
                'planned': reentry_qs.filter(dissemination_status='PLANNED').count(),
                'in_progress': reentry_qs.filter(dissemination_status='IN_PROGRESS').count(),
                'completed': reentry_qs.filter(dissemination_status='COMPLETED').count(),
            },
            'skj_domain_summary': _compute_skj_domain_summary(plan_items_qs, hcdp_period=hcdp_period),
            'learning_mix_10_20_70': {
                'total_target_jp': total_method_target_jp,
                'total_realized_jp': total_method_realized_jp,
                'by_method': method_10_20_70_list,
            },
            'audit_logs': audit_data,
        })


class ReentryDisseminationPlanViewSet(viewsets.ModelViewSet):
    """Pasal 7 Persesjen HCDP: CRUD Tracker Re-entry Program & Diseminasi Alumni S2/S3."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsHCDPManager]
    serializer_class = ReentryDisseminationPlanSerializer

    def get_queryset(self):
        qs = ReentryDisseminationPlan.objects.select_related(
            'user', 'target_placement_unit', 'linked_forum_topic', 'created_by', 'hcdp_period'
        )
        period_id = self.request.query_params.get('hcdp_period')
        if period_id:
            qs = qs.filter(hcdp_period_id=period_id)
        return qs

    def perform_create(self, serializer):
        obj = serializer.save(created_by=self.request.user)
        _log_corpu_activity(
            self.request.user,
            'REENTRY_CREATED',
            'Penambahan Rencana Re-entry & Diseminasi Alumni',
            f"{obj.user.full_name or obj.user.username} ({obj.get_program_type_display()}) - {obj.dissemination_topic}",
            related_id=obj.id,
        )


class UnitRAPAPIView(APIView):
    """
    Pasal 5 & Bab 6.1 Persesjen HCDP:
    Modul Rencana Aksi Pembelajaran (RAP) Tingkat Unit Kerja — mengkonsolidasikan butir IDP
    pegawai per unit organisasi sebelum dikonsolidasikan ke HCDP Instansi.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsCorpuMember]

    def get(self, request):
        from datetime import date
        year = int(request.query_params.get('year') or date.today().year)
        unit_id = request.query_params.get('unit_id')
        include_in_review = str(request.query_params.get('include_in_review') or '').lower() in ('1', 'true', 'yes')

        allowed_statuses = (
            ['SUBMITTED_TO_SUPERVISOR', 'PERFORMANCE_DIALOG', 'VERIFIED_SUPERVISOR', 'VERIFIED_EXPERT_GROUP', 'APPROVED_CLO', 'ACTIVE_SKP']
            if include_in_review
            else ['APPROVED_CLO', 'ACTIVE_SKP']
        )

        items_qs = IDPPlanItem.objects.filter(
            idp__period__year=year,
            idp__status__in=allowed_statuses,
        ).select_related(
            'idp__user',
            'idp__organization_unit',
            'competency',
            'linked_course',
        ).order_by('idp__organization_unit__name', 'idp__user__full_name', 'id')

        if unit_id:
            items_qs = items_qs.filter(idp__organization_unit_id=unit_id)

        kk_clo_statuses = {'VERIFIED_EXPERT_GROUP', 'APPROVED_CLO', 'ACTIVE_SKP'}

        units_summary = {}
        items_data = []
        for it in items_qs:
            u = it.idp.organization_unit
            u_key = u.id if u else 0
            u_name = u.name if u else 'Unit Belum Terpetakan'
            is_ver_kk_clo = bool(it.is_verified and it.idp.status in kk_clo_statuses)
            if u_key not in units_summary:
                units_summary[u_key] = {
                    'unit_id': u.id if u else None,
                    'unit_name': u_name,
                    'idp_ids': set(),
                    'items_count': 0,
                    'verified_count': 0,
                    'completed_count': 0,
                    'total_target_jp': 0,
                    'total_realized_jp': 0,
                    'by_method': {'FORMAL': 0, 'SOCIAL': 0, 'EXPERIENTIAL': 0},
                }
            s = units_summary[u_key]
            s['idp_ids'].add(it.idp_id)
            s['items_count'] += 1
            if is_ver_kk_clo:
                s['verified_count'] += 1
            if it.is_completed:
                s['completed_count'] += 1
            s['total_target_jp'] += int(it.target_jp or 0)
            s['total_realized_jp'] += int(it.realized_jp or 0)
            if it.method in s['by_method']:
                s['by_method'][it.method] += 1

            items_data.append({
                'id': it.id,
                'unit_id': u.id if u else None,
                'unit_name': u_name,
                'employee_name': it.idp.user.full_name or it.idp.user.username,
                'employee_nip': it.idp.user.nip or '',
                'competency_category': it.competency_category,
                'competency_category_display': it.get_competency_category_display(),
                'competency_title': it.competency.name if it.competency else it.competency_description,
                'method': it.method,
                'method_display': it.get_method_display(),
                'pathway_display': it.get_pathway_display(),
                'learning_source': it.linked_course.title if it.linked_course else (it.learning_source or '-'),
                'planned_timeframe': it.planned_timeframe,
                'target_jp': int(it.target_jp or 0),
                'realized_jp': int(it.realized_jp or 0),
                'priority': it.priority,
                'priority_display': it.get_priority_display(),
                'is_verified': is_ver_kk_clo,
                'is_completed': it.is_completed,
            })

        summary_list = sorted(
            [
                {
                    'unit_id': s['unit_id'],
                    'unit_name': s['unit_name'],
                    'employee_idp_count': len(s['idp_ids']),
                    'items_count': s['items_count'],
                    'verified_count': s['verified_count'],
                    'completed_count': s['completed_count'],
                    'total_target_jp': s['total_target_jp'],
                    'total_realized_jp': s['total_realized_jp'],
                    'by_method': s['by_method'],
                }
                for s in units_summary.values()
            ],
            key=lambda x: x['items_count'],
            reverse=True,
        )

        # Ringkasan kepatuhan IDP per Unit Organisasi Induk (unor_induk_nama) & Roll-up Pohon SOTK
        idp_status_by_user = {
            row['user_id']: row['status']
            for row in EmployeeIDP.objects.filter(period__year=year).values('user_id', 'status')
        }
        internal_users = User.objects.filter(
            Q(is_internal=True) | Q(user_type='INTERNAL'),
            is_active=True,
        ).select_related('profile', 'profile__organization_unit', 'profile__organization_unit__parent')

        all_org_units = {
            ou.id: ou
            for ou in OrganizationUnit.objects.select_related('parent').all()
        }
        sotk_nodes = {}

        def _get_sotk_chain(ou):
            if not ou:
                return []
            chain = []
            seen = set()
            curr = ou
            for _ in range(12):
                if not curr or curr.id in seen:
                    break
                seen.add(curr.id)
                if (curr.name or '').strip().lower() != 'sekretariat jenderal dpd ri':
                    chain.append(curr)
                curr = all_org_units.get(curr.parent_id) if curr.parent_id else None
            chain.reverse()
            return chain

        unor_induk_map = {}
        for usr in internal_users:
            prof = getattr(usr, 'profile', None)
            ou = prof.organization_unit if prof else None
            induk_name = (
                (getattr(prof, 'unor_induk_nama', '') or '').strip()
                or (ou.parent.name if ou and ou.parent else '')
                or (ou.name if ou else '')
                or 'Unit Induk Belum Terpetakan'
            )
            if induk_name not in unor_induk_map:
                unor_induk_map[induk_name] = {
                    'unor_induk_nama': induk_name,
                    'total_employees': 0,
                    'completed_idp_count': 0,
                    'in_review_idp_count': 0,
                    'not_started_count': 0,
                }
            entry = unor_induk_map[induk_name]
            entry['total_employees'] += 1
            st = idp_status_by_user.get(usr.id)
            is_comp = st in ('APPROVED_CLO', 'ACTIVE_SKP')
            is_rev = st in ('SUBMITTED_TO_SUPERVISOR', 'PERFORMANCE_DIALOG', 'VERIFIED_SUPERVISOR', 'VERIFIED_EXPERT_GROUP')
            if is_comp:
                entry['completed_idp_count'] += 1
            elif is_rev:
                entry['in_review_idp_count'] += 1
            else:
                entry['not_started_count'] += 1

            # Roll-up ke setiap node leluhur pada pohon OrganizationUnit.parent
            sotk_chain = _get_sotk_chain(ou)
            for depth_idx, node_ou in enumerate(sotk_chain):
                if node_ou.id not in sotk_nodes:
                    parent_node_id = sotk_chain[depth_idx - 1].id if depth_idx > 0 else None
                    sotk_nodes[node_ou.id] = {
                        'id': node_ou.id,
                        'name': node_ou.name,
                        'parent_id': parent_node_id,
                        'depth': depth_idx,
                        'total_employees': 0,
                        'completed_idp_count': 0,
                        'in_review_idp_count': 0,
                        'not_started_count': 0,
                        'has_children': False,
                    }
                snode = sotk_nodes[node_ou.id]
                snode['total_employees'] += 1
                if is_comp:
                    snode['completed_idp_count'] += 1
                elif is_rev:
                    snode['in_review_idp_count'] += 1
                else:
                    snode['not_started_count'] += 1

        parent_ids_with_children = {n['parent_id'] for n in sotk_nodes.values() if n['parent_id']}
        for nid, snode in sotk_nodes.items():
            snode['has_children'] = nid in parent_ids_with_children
            tot = snode['total_employees']
            snode['completion_pct'] = round((snode['completed_idp_count'] / tot) * 100, 1) if tot else 0.0

        sotk_hierarchy_summary = sorted(
            sotk_nodes.values(),
            key=lambda x: (x['depth'], -x['total_employees'], x['name']),
        )

        unor_induk_summary = sorted(
            unor_induk_map.values(),
            key=lambda x: (x['completed_idp_count'], -x['total_employees'], x['unor_induk_nama']),
        )

        if request.query_params.get('export') == 'xlsx':
            import math
            from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
            from openpyxl.utils import get_column_letter

            scope_label = 'Resmi + Proses Review (Atasan / KK)' if include_in_review else 'Resmi (Disetujui CLO / Aktif SKP)'
            wb = openpyxl.Workbook()

            def _style_rap_sheet(ws, title_text, subtitle_text, headers_list, widths_list, rows_list, numeric_cols, right_align_cols, center_cols, total_row_builder=None):
                ws.views.sheetView[0].showGridLines = True
                t_cols = len(headers_list)
                last_col = get_column_letter(t_cols)

                ws.merge_cells(f'A1:{last_col}1')
                ws['A1'] = 'SEKRETARIAT JENDERAL DEWAN PERWAKILAN DAERAH REPUBLIK INDONESIA'
                ws['A1'].font = Font(name='Calibri', size=13, bold=True, color='1B365D')
                ws['A1'].alignment = Alignment(horizontal='center', vertical='center')
                ws.row_dimensions[1].height = 24

                ws.merge_cells(f'A2:{last_col}2')
                ws['A2'] = title_text
                ws['A2'].font = Font(name='Calibri', size=11, bold=True, color='0F172A')
                ws['A2'].alignment = Alignment(horizontal='center', vertical='center')
                ws.row_dimensions[2].height = 20

                ws.merge_cells(f'A3:{last_col}3')
                ws['A3'] = subtitle_text
                ws['A3'].font = Font(name='Calibri', size=10, italic=True, color='475569')
                ws['A3'].alignment = Alignment(horizontal='center', vertical='center')
                ws.row_dimensions[3].height = 18
                ws.row_dimensions[4].height = 8

                h_row = 5
                for c_idx, h_txt in enumerate(headers_list, start=1):
                    cell = ws.cell(row=h_row, column=c_idx, value=h_txt)
                    cell.font = Font(name='Calibri', size=10, bold=True, color='FFFFFF')
                    cell.fill = PatternFill(start_color='1B365D', end_color='1B365D', fill_type='solid')
                    cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
                    cell.border = Border(
                        left=Side(style='thin', color='CBD5E1'),
                        right=Side(style='thin', color='CBD5E1'),
                        top=Side(style='thin', color='1B365D'),
                        bottom=Side(style='medium', color='0F172A'),
                    )
                ws.row_dimensions[h_row].height = 28

                for c_idx, w in enumerate(widths_list, start=1):
                    ws.column_dimensions[get_column_letter(c_idx)].width = w

                thin_b = Border(
                    left=Side(style='thin', color='CBD5E1'),
                    right=Side(style='thin', color='CBD5E1'),
                    top=Side(style='thin', color='CBD5E1'),
                    bottom=Side(style='thin', color='CBD5E1'),
                )
                alt_f = PatternFill(start_color='F8FAFC', end_color='F8FAFC', fill_type='solid')
                wht_f = PatternFill(start_color='FFFFFF', end_color='FFFFFF', fill_type='solid')

                cur_r = h_row + 1
                for r_idx, r_vals in enumerate(rows_list, start=1):
                    rf = alt_f if r_idx % 2 == 0 else wht_f
                    max_ln = 1
                    for c_idx, val in enumerate(r_vals, start=1):
                        c = ws.cell(row=cur_r, column=c_idx, value=val)
                        c.font = Font(name='Calibri', size=10, color='0F172A')
                        c.fill = rf
                        c.border = thin_b
                        if c_idx in numeric_cols:
                            c.number_format = '#,##0'
                        if c_idx in center_cols:
                            c.alignment = Alignment(horizontal='center', vertical='top', wrap_text=True)
                        elif c_idx in right_align_cols:
                            c.alignment = Alignment(horizontal='right', vertical='top')
                        else:
                            c.alignment = Alignment(horizontal='left', vertical='top', wrap_text=True)
                            col_w = max(widths_list[c_idx - 1] - 2, 10)
                            est_ln = sum(max(1, math.ceil(len(ln) / col_w)) for ln in str(val or '').split('\n'))
                            max_ln = max(max_ln, est_ln)
                    ws.row_dimensions[cur_r].height = max(20, min(120, max_ln * 14 + 6))
                    cur_r += 1

                if total_row_builder:
                    total_row_builder(ws, cur_r, t_cols)

                ws.freeze_panes = f'A{h_row + 1}'
                ws.page_setup.orientation = ws.ORIENTATION_LANDSCAPE
                ws.page_setup.paperSize = ws.PAPERSIZE_A4
                ws.sheet_properties.pageSetUpPr.fitToPage = True
                ws.page_setup.fitToWidth = 1
                ws.page_setup.fitToHeight = 0

            def _apply_total_style(ws, row_num, t_cols, merge_end_col, label_text, col_values, numeric_cols):
                tot_fill = PatternFill(start_color='E2E8F0', end_color='E2E8F0', fill_type='solid')
                tot_border = Border(
                    left=Side(style='thin', color='94A3B8'),
                    right=Side(style='thin', color='94A3B8'),
                    top=Side(style='medium', color='1B365D'),
                    bottom=Side(style='double', color='1B365D'),
                )
                ws.merge_cells(f'A{row_num}:{get_column_letter(merge_end_col)}{row_num}')
                ws.cell(row=row_num, column=1, value=label_text)
                for c_idx in range(1, t_cols + 1):
                    c = ws.cell(row=row_num, column=c_idx)
                    c.font = Font(name='Calibri', size=10, bold=True, color='0F172A')
                    c.fill = tot_fill
                    c.border = tot_border
                    if c_idx in col_values:
                        c.value = col_values[c_idx]
                        c.alignment = Alignment(horizontal='right', vertical='center')
                        if c_idx in numeric_cols:
                            c.number_format = '#,##0'
                    elif c_idx <= merge_end_col:
                        c.alignment = Alignment(horizontal='right', vertical='center')
                    else:
                        c.alignment = Alignment(horizontal='center', vertical='center')
                ws.row_dimensions[row_num].height = 24

            # Sheet 1: Daftar Butir RAP
            ws1 = wb.active
            ws1.title = 'Daftar Butir RAP'
            s1_headers = [
                'No', 'Unit Organisasi', 'NIP', 'Nama Pegawai', 'Kategori Kompetensi',
                'Kompetensi / Deskripsi', 'Metode', 'Jalur Pembelajaran',
                'Sumber / Penyelenggara', 'Jadwal Pelaksanaan', 'Target JP',
                'Realisasi JP', 'Prioritas', 'Status Verifikasi KK/CLO'
            ]
            s1_widths = [6, 28, 20, 26, 20, 34, 16, 24, 28, 18, 12, 12, 14, 24]
            s1_rows = [
                [
                    idx, it['unit_name'], it['employee_nip'] or '-', it['employee_name'],
                    it['competency_category_display'], it['competency_title'],
                    it['method_display'], it['pathway_display'], it['learning_source'],
                    it['planned_timeframe'], it['target_jp'], it['realized_jp'],
                    it['priority_display'], 'Terverifikasi KK/CLO' if it['is_verified'] else 'Menunggu Verifikasi KK/CLO',
                ]
                for idx, it in enumerate(items_data, start=1)
            ]
            sum_tgt_jp = sum(it['target_jp'] for it in items_data)
            sum_real_jp = sum(it['realized_jp'] for it in items_data)
            _style_rap_sheet(
                ws1,
                f'RENCANA AKSI PEMBELAJARAN (RAP) TINGKAT UNIT KERJA — TAHUN {year}',
                f'Cakupan Status IDP: {scope_label}  |  Total Butir: {len(items_data)}',
                s1_headers, s1_widths, s1_rows,
                numeric_cols={11, 12}, right_align_cols={11, 12}, center_cols={1, 3, 13, 14},
                total_row_builder=lambda w, rn, tc: _apply_total_style(w, rn, tc, 10, f'TOTAL KESELURUHAN ({len(items_data)} BUTIR)', {11: sum_tgt_jp, 12: sum_real_jp}, {11, 12}),
            )

            # Sheet 2: Rekapitulasi per Unit
            ws2 = wb.create_sheet('Rekapitulasi per Unit')
            s2_headers = ['No', 'Unit Organisasi', 'Pegawai (IDP)', 'Jumlah Butir', 'Terverifikasi KK/CLO', 'Formal', 'Social', 'Experiential', 'Target JP', 'Realisasi JP']
            s2_widths = [6, 40, 14, 14, 20, 12, 12, 14, 14, 14]
            s2_rows = [
                [
                    idx, u['unit_name'], u['employee_idp_count'], u['items_count'],
                    u['verified_count'], u['by_method'].get('FORMAL', 0),
                    u['by_method'].get('SOCIAL', 0), u['by_method'].get('EXPERIENTIAL', 0),
                    u['total_target_jp'], u['total_realized_jp'],
                ]
                for idx, u in enumerate(summary_list, start=1)
            ]
            _style_rap_sheet(
                ws2,
                f'REKAPITULASI RAP PER UNIT KERJA — TAHUN {year}',
                f'Cakupan Status IDP: {scope_label}  |  Total Unit Aktif: {len(summary_list)}',
                s2_headers, s2_widths, s2_rows,
                numeric_cols={3, 4, 5, 6, 7, 8, 9, 10}, right_align_cols={3, 4, 5, 6, 7, 8, 9, 10}, center_cols={1},
                total_row_builder=lambda w, rn, tc: _apply_total_style(
                    w, rn, tc, 2, f'TOTAL ({len(summary_list)} UNIT)',
                    {
                        3: sum(u['employee_idp_count'] for u in summary_list),
                        4: sum(u['items_count'] for u in summary_list),
                        5: sum(u['verified_count'] for u in summary_list),
                        6: sum(u['by_method'].get('FORMAL', 0) for u in summary_list),
                        7: sum(u['by_method'].get('SOCIAL', 0) for u in summary_list),
                        8: sum(u['by_method'].get('EXPERIENTIAL', 0) for u in summary_list),
                        9: sum(u['total_target_jp'] for u in summary_list),
                        10: sum(u['total_realized_jp'] for u in summary_list),
                    },
                    {3, 4, 5, 6, 7, 8, 9, 10},
                ),
            )

            # Sheet 3: Kepatuhan Unit Organisasi Induk
            ws3 = wb.create_sheet('Kepatuhan Unit Induk')
            s3_headers = ['No', 'Unit Organisasi Induk', 'Total Pegawai', 'Selesai IDP', 'Proses Review', 'Belum Mulai / Draf', 'Persentase Selesai (%)']
            s3_widths = [6, 46, 15, 14, 15, 18, 22]
            s3_rows = [
                [
                    idx, u['unor_induk_nama'], u['total_employees'],
                    u['completed_idp_count'], u['in_review_idp_count'], u['not_started_count'],
                    round((u['completed_idp_count'] / u['total_employees']) * 100, 1) if u['total_employees'] else 0.0,
                ]
                for idx, u in enumerate(unor_induk_summary, start=1)
            ]
            tot_emp = sum(u['total_employees'] for u in unor_induk_summary)
            tot_comp = sum(u['completed_idp_count'] for u in unor_induk_summary)
            tot_rev = sum(u['in_review_idp_count'] for u in unor_induk_summary)
            tot_not = sum(u['not_started_count'] for u in unor_induk_summary)
            _style_rap_sheet(
                ws3,
                f'KEPATUHAN PENYELESAIAN IDP PER UNIT ORGANISASI INDUK — TAHUN {year}',
                f'Total Pegawai Internal Aktif: {tot_emp:,}  |  Selesai IDP (CLO/SKP): {tot_comp:,}',
                s3_headers, s3_widths, s3_rows,
                numeric_cols={3, 4, 5, 6}, right_align_cols={3, 4, 5, 6, 7}, center_cols={1},
                total_row_builder=lambda w, rn, tc: _apply_total_style(
                    w, rn, tc, 2, f'TOTAL ({len(unor_induk_summary)} UNIT INDUK)',
                    {3: tot_emp, 4: tot_comp, 5: tot_rev, 6: tot_not, 7: round((tot_comp / tot_emp) * 100, 1) if tot_emp else 0.0},
                    {3, 4, 5, 6},
                ),
            )

            # Sheet 4: Rekap Berjenjang Hierarki SOTK (Roll-up Deputi -> Biro -> Bagian -> Subbagian)
            sotk_children_map = {}
            for node in sotk_hierarchy_summary:
                sotk_children_map.setdefault(node['parent_id'], []).append(node)
            ordered_sotk = []

            def _walk_sotk_export(parent_id=None):
                for child in sotk_children_map.get(parent_id, []):
                    ordered_sotk.append(child)
                    _walk_sotk_export(child['id'])

            _walk_sotk_export(None)

            level_labels = {
                0: 'Deputi / Inspektorat / Kantor',
                1: 'Biro / Pusat',
                2: 'Bagian / Bidang',
            }
            ws4 = wb.create_sheet('Hierarki SOTK')
            s4_headers = ['No', 'Jenjang', 'Unit Kerja (Hierarki SOTK)', 'Total Pegawai', 'Selesai IDP', 'Proses Review', 'Belum Mulai / Draf', 'Persentase Selesai (%)']
            s4_widths = [6, 26, 56, 15, 14, 15, 18, 22]
            s4_rows = [
                [
                    idx,
                    level_labels.get(n['depth'], 'Subbagian / Subbidang'),
                    f"{'    ' * n['depth']}{n['name']}",
                    n['total_employees'],
                    n['completed_idp_count'],
                    n['in_review_idp_count'],
                    n['not_started_count'],
                    n['completion_pct'],
                ]
                for idx, n in enumerate(ordered_sotk, start=1)
            ]
            top_nodes = [n for n in ordered_sotk if n['depth'] == 0]
            s4_tot_emp = sum(n['total_employees'] for n in top_nodes)
            s4_tot_comp = sum(n['completed_idp_count'] for n in top_nodes)
            s4_tot_rev = sum(n['in_review_idp_count'] for n in top_nodes)
            s4_tot_not = sum(n['not_started_count'] for n in top_nodes)
            _style_rap_sheet(
                ws4,
                f'REKAP BERJENJANG HIERARKI SOTK (ROLL-UP) — TAHUN {year}',
                f'Total Pegawai Terpetakan SOTK: {s4_tot_emp:,}  |  Selesai IDP (CLO/SKP): {s4_tot_comp:,}',
                s4_headers, s4_widths, s4_rows,
                numeric_cols={4, 5, 6, 7}, right_align_cols={4, 5, 6, 7, 8}, center_cols={1},
                total_row_builder=lambda w, rn, tc: _apply_total_style(
                    w, rn, tc, 3, f'TOTAL UNIK LEVEL UTAMA ({len(top_nodes)} UNIT)',
                    {4: s4_tot_emp, 5: s4_tot_comp, 6: s4_tot_rev, 7: s4_tot_not, 8: round((s4_tot_comp / s4_tot_emp) * 100, 1) if s4_tot_emp else 0.0},
                    {4, 5, 6, 7},
                ),
            )

            resp = HttpResponse(
                content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            )
            resp['Content-Disposition'] = f'attachment; filename="RAP_Unit_Kerja_{year}.xlsx"'
            wb.save(resp)
            return resp

        hcdp_period = (
            HCDPPeriod.objects.filter(start_year__lte=year, end_year__gte=year).first()
            or HCDPPeriod.objects.order_by('-start_year').first()
        )
        return Response({
            'year': year,
            'units_summary': sorted(summary_list, key=lambda x: x['items_count'], reverse=True),
            'items': items_data[:200],
            'unor_induk_summary': unor_induk_summary,
            'sotk_hierarchy_summary': sotk_hierarchy_summary,
            'skj_domain_summary': _compute_skj_domain_summary(items_qs, hcdp_period=hcdp_period),
        })


class CorpuMaturityAssessmentAPIView(APIView):
    """
    Penilaian Maturitas 7 Pilar ASN Corporate University secara real-time
    berdasarkan bukti implementasi aktual di database Setjen DPD RI Corpu.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsCorpuMember]

    def get(self, request):
        from datetime import date as _date
        from api.models import ActivityLog, Course

        req_year = request.query_params.get('year')
        try:
            year = int(req_year) if req_year else None
        except (TypeError, ValueError):
            year = None

        if not year:
            cur_yr = _date.today().year
            active_period = (
                IDPPeriod.objects.filter(is_active=True, year__gte=cur_yr).order_by('year').first()
                or IDPPeriod.objects.filter(is_active=True).order_by('-year').first()
            )
            year = active_period.year if active_period else cur_yr

        # 1. Pilar 1: Tata Kelola, Struktur & Peran Corpu
        role_counts = dict(
            CorpuRoleAssignment.objects.filter(is_active=True)
            .values('role_type')
            .annotate(c=Count('id'))
            .values_list('role_type', 'c')
        )
        clo_cnt = role_counts.get('CLO', 0)
        kk_cnt = role_counts.get('KELOMPOK_KEAHLIAN', 0)
        hcdp_mgr_cnt = role_counts.get('PENGELOLA_HCDP', 0)
        dewan_cnt = role_counts.get('DEWAN_PENGARAH', 0)
        gov_logs_cnt = ActivityLog.objects.filter(activity_type='corpu_governance').count()
        p1_score = 2.0
        if clo_cnt > 0:
            p1_score += 0.8
        if kk_cnt > 0:
            p1_score += 0.8
        if hcdp_mgr_cnt > 0 or dewan_cnt > 0:
            p1_score += 0.5
        if gov_logs_cnt >= 5:
            p1_score += 0.4
        p1_score = round(min(5.0, p1_score), 1)

        # 2. Pilar 2: SKJ <-> IKU <-> RAP <-> HCDP
        comp_cnt = CompetencyDictionary.objects.count()
        skj_cnt = JobCompetencyStandard.objects.count()
        iku_cnt = UnitIKU.objects.filter(is_active=True).count()
        hcdp_period = (
            HCDPPeriod.objects.filter(start_year__lte=year, end_year__gte=year).first()
            or HCDPPeriod.objects.order_by('-start_year').first()
        )
        hcdp_prog_cnt = (
            HCDPLearningProgram.objects.filter(competency_need__mandate__hcdp_period=hcdp_period).count()
            if hcdp_period else HCDPLearningProgram.objects.count()
        )
        p2_score = 2.0
        if skj_cnt > 0 and comp_cnt > 0:
            p2_score += 0.9
        if iku_cnt > 0:
            p2_score += 0.8
        if hcdp_prog_cnt > 0:
            p2_score += 0.8
        p2_score = round(min(5.0, p2_score), 1)

        # 3. Pilar 3: Arsitektur Pembelajaran 70-20-10 & RPL
        idp_qs = EmployeeIDP.objects.filter(period__year=year)
        items_qs = IDPPlanItem.objects.filter(idp__period__year=year)
        method_real = {'FORMAL': 0, 'SOCIAL': 0, 'EXPERIENTIAL': 0}
        rpl_verified_cnt = 0
        for m_k, r_jp, ev_v in items_qs.values_list('method', 'realized_jp', 'evidence_verified'):
            key = m_k if m_k in method_real else 'FORMAL'
            if ev_v:
                method_real[key] += int(r_jp or 0)
                rpl_verified_cnt += 1
        active_methods = sum(1 for v in method_real.values() if v > 0)
        p3_score = 3.0
        if items_qs.filter(method='FORMAL').exists() and items_qs.filter(method='SOCIAL').exists() and items_qs.filter(method='EXPERIENTIAL').exists():
            p3_score += 0.8
        if rpl_verified_cnt > 0:
            p3_score += 0.4
        if active_methods >= 2:
            p3_score += 0.3
        p3_score = round(min(5.0, p3_score), 1)

        # 4. Pilar 4: Siklus IDP, Cascading SKP & Dialog Kinerja
        idp_total = idp_qs.count()
        idp_active_skp = idp_qs.filter(status__in=['APPROVED_CLO', 'ACTIVE_SKP']).count()
        triwulan_cnt = IDPTriwulanEvaluation.objects.filter(idp__period__year=year).count()
        p4_score = 3.0
        if idp_total > 0:
            p4_score += 0.7
        if idp_active_skp > 0:
            p4_score += 0.6
        if triwulan_cnt > 0:
            p4_score += 0.4
        p4_score = round(min(5.0, p4_score), 1)

        # 5. Pilar 5: Evaluasi Berlapis (Kirkpatrick L1-L4, N-Gain & RoTI) + Deteksi Gap Kursus HCDP
        linked_progs = (
            HCDPLearningProgram.objects.filter(
                competency_need__mandate__hcdp_period=hcdp_period,
                linked_course__isnull=False,
            ).select_related('linked_course', 'competency_need')
            if hcdp_period else HCDPLearningProgram.objects.filter(linked_course__isnull=False).select_related('linked_course', 'competency_need')
        )
        linked_cnt = linked_progs.count()
        with_l1_cnt = 0
        with_ngain_cnt = 0
        empty_linked_courses = []
        for lp in linked_progs:
            c = lp.linked_course
            enr_c = EnrolledCourse.objects.filter(course=c).count()
            l1_c = KirkpatrickEvaluation.objects.filter(course=c).count()
            pre_c = QuizAttempt.objects.filter(quiz__course=c, attempt_type='pre_test').count()
            post_c = QuizAttempt.objects.filter(quiz__course=c, attempt_type='post_test').count()
            if l1_c > 0:
                with_l1_cnt += 1
            if pre_c > 0 and post_c > 0:
                with_ngain_cnt += 1
            if enr_c == 0 or l1_c == 0 or (pre_c == 0 and post_c == 0):
                missing_parts = []
                if enr_c == 0:
                    missing_parts.append('0 Peserta LMS')
                if l1_c == 0:
                    missing_parts.append('0 Evaluasi L1')
                if pre_c == 0 or post_c == 0:
                    missing_parts.append('Belum ada Pre/Post-Test')
                empty_linked_courses.append({
                    'program_id': lp.id,
                    'program_name': lp.competency_need.competency_name,
                    'course_id': c.id,
                    'course_title': c.title,
                    'enrolled_count': enr_c,
                    'l1_count': l1_c,
                    'pre_count': pre_c,
                    'post_count': post_c,
                    'missing_summary': ', '.join(missing_parts),
                })

        l3l4_cnt = IDPTriwulanEvaluation.objects.filter(
            idp__period__year=year,
            kirkpatrick_l3_behavior_score__isnull=False,
        ).count()
        hcdp_eval_cnt = HCDPEvaluation.objects.filter(evaluation_year=year).count()
        p5_score = 3.0
        if linked_cnt > 0:
            p5_score += 0.4
        if with_l1_cnt > 0 or with_ngain_cnt > 0:
            p5_score += 0.5
        if l3l4_cnt > 0:
            p5_score += 0.4
        if hcdp_eval_cnt > 0:
            p5_score += 0.3
        if linked_cnt > 0 and len(empty_linked_courses) == 0:
            p5_score += 0.2
        p5_score = round(min(5.0, p5_score), 1)

        # 6. Pilar 6: Knowledge Management & Diseminasi Pasca-Belajar
        reentry_cnt = ReentryDisseminationPlan.objects.count()
        verified_exp_social_cnt = IDPPlanItem.objects.filter(
            idp__status__in=['APPROVED_CLO', 'ACTIVE_SKP'],
            method__in=['EXPERIENTIAL', 'SOCIAL'],
            evidence_verified=True,
        ).count()
        p6_score = 3.2 + (0.3 if reentry_cnt > 0 else 0.0) + (0.3 if verified_exp_social_cnt > 0 else 0.0)
        p6_score = round(min(5.0, p6_score), 1)

        # 7. Pilar 7: Analitik Eksekutif, Otomasi Pengingat & AI Companion
        has_active_idp_period = IDPPeriod.objects.filter(is_active=True).exists()
        p7_score = 4.2 + (0.4 if has_active_idp_period else 0.0)
        p7_score = round(min(5.0, p7_score), 1)

        pillars = [
            {
                'number': 1,
                'code': 'GOVERNANCE',
                'title': 'Tata Kelola, Struktur & Peran Corpu',
                'ideal_standard': 'CLO, Kelompok Keahlian per rumpun, Pengelola HCDP, Dewan Pengarah & Audit Trail.',
                'actual_evidence': f"CLO: {clo_cnt}, Kelompok Keahlian: {kk_cnt}, Pengelola HCDP: {hcdp_mgr_cnt}, Dewan Pengarah: {dewan_cnt}, Audit Trail: {gov_logs_cnt} log.",
                'score': p1_score,
                'gap': 'Pastikan seluruh rumpun SKJ memiliki personel KK definitif di lingkungan produksi.' if kk_cnt < 4 else 'Sudah memadai; lanjutkan audit berkala.',
                'action_label': 'Kelola Peran Corpu',
                'action_url': '/admin/corpu-governance/',
            },
            {
                'number': 2,
                'code': 'STRATEGIC_ALIGNMENT',
                'title': 'Penyelarasan Strategis (SKJ ↔ IKU ↔ RAP ↔ HCDP)',
                'ideal_standard': 'Peta Jabatan/SKJ & IKU Renstra terhubung otomatis ke IDP, RAP Unit, dan HCDP 5 Tahunan.',
                'actual_evidence': f"Kamus Kompetensi: {comp_cnt}, SKJ Jabatan: {skj_cnt}, IKU Aktif: {iku_cnt}, Program HCDP: {hcdp_prog_cnt}.",
                'score': p2_score,
                'gap': 'Lengkapi pemetaan IKU & Program HCDP.' if (iku_cnt == 0 or hcdp_prog_cnt == 0) else 'Sinkronisasi SKJ–IKU–RAP–HCDP aktif; siapkan carry-over antar-periode HCDP.',
                'action_label': 'Buka HCDP & RAP',
                'action_url': '/admin/hcdp/',
            },
            {
                'number': 3,
                'code': 'LEARNING_70_20_10',
                'title': 'Arsitektur Pembelajaran 70–20–10 & RPL',
                'ideal_standard': 'Kombinasi 10% Formal, 20% Social (termasuk CMB Setjen DPD RI), 70% Experiential dengan verifikasi bukti RPL.',
                'actual_evidence': f"Realisasi JP {year} — Formal: {method_real['FORMAL']} JP, Social: {method_real['SOCIAL']} JP, Experiential: {method_real['EXPERIENTIAL']} JP ({rpl_verified_cnt} butir sah). Jalur Social terdukung sistem CMB (Coaching, Mentoring, Belajar Mandiri) Setjen DPD RI.",
                'score': p3_score,
                'gap': 'Siapkan sinkronisasi RPL/API dari aplikasi CMB Setjen DPD RI bila diperlukan.' if active_methods < 3 else 'Ketiga jalur 10–20–70 telah memiliki realisasi; terdukung CMB Setjen DPD RI.',
                'action_label': 'Verifikasi Bukti RPL',
                'action_url': '/admin/corpu-governance/',
            },
            {
                'number': 4,
                'code': 'IDP_SKP_CYCLE',
                'title': 'Siklus IDP, Cascading e-Kinerja BKN & Talenta SIMANTAP',
                'ideal_standard': 'Persetujuan berjenjang, gerbang ACTIVE_SKP, siap salin e-Kinerja, & integrasi Profil Talenta SIMANTAP.',
                'actual_evidence': f"IDP Tahun {year}: {idp_total} dokumen ({idp_active_skp} CLO/Aktif SKP), Laporan Triwulan: {triwulan_cnt}. Rapor Kompetensi & Profil Talenta terhubung langsung via API SIMANTAP Setjen DPD RI.",
                'score': p4_score,
                'gap': 'Integrasi API dua arah ke e-Kinerja BKN (opsional sesuai ketersediaan API BKN).' if idp_active_skp > 0 else f'Belum ada IDP aktif SKP pada siklus {year}.',
                'action_label': 'Lihat Analitik IDP',
                'action_url': '/admin/evaluation/?tab=corpu-analytics',
            },
            {
                'number': 5,
                'code': 'KIRKPATRICK_EVAL',
                'title': 'Evaluasi Berlapis (Kirkpatrick L1–L4, N-Gain & RoTI Kuantitatif)',
                'ideal_standard': 'Seluruh program tertaut LMS mengukur L1, L2 (Pre/Post N-Gain), L3–L4 Atasan, Cost-per-Participant & Indeks RoTI.',
                'actual_evidence': f"Program tertaut LMS: {linked_cnt} (L1 aktif: {with_l1_cnt}, Pre/Post N-Gain aktif: {with_ngain_cnt}), L3–L4 Atasan: {l3l4_cnt}, Form 7–9 ({year}): {hcdp_eval_cnt} (RoTI & Biaya/Peserta aktif).",
                'score': p5_score,
                'gap': f"{len(empty_linked_courses)} program HCDP tertaut kursus belum memiliki peserta/L1/Pre-Post lengkap." if empty_linked_courses else 'Seluruh program HCDP tertaut telah memiliki data L1 & Pre/Post.',
                'action_label': 'Buka Form 7–9 HCDP',
                'action_url': '/admin/hcdp/',
            },
            {
                'number': 6,
                'code': 'KNOWLEDGE_MGMT',
                'title': 'Knowledge Management & Diseminasi Pasca-Belajar',
                'ideal_standard': 'Pustaka praktik baik lintas unit & pelacakan diseminasi alumni Tugas Belajar S2/S3.',
                'actual_evidence': f"Rencana Re-entry S2/S3: {reentry_cnt} data, Praktik Baik Experiential/Social Sah: {verified_exp_social_cnt} butir. API Bridge KMSetjen DPD RI (/api/v1/corpu/km-bridge/knowledge-assets/) aktif.",
                'score': p6_score,
                'gap': 'API Bridge siap dikonsumsi KMSetjen DPD RI; tunggu aktivasi sinkronisasi dari aplikasi KMSetjen DPD RI.',
                'action_label': 'Buka API Bridge KM (JSON)',
                'action_url': '/api/v1/corpu/km-bridge/knowledge-assets/',
            },
            {
                'number': 7,
                'code': 'ANALYTICS_AI',
                'title': 'Analitik Eksekutif, Otomasi Pengingat & AI Companion',
                'ideal_standard': 'Dashboard eksekutif real-time, ekspor resmi, pengingat berkala, dan asisten AI kontekstual.',
                'actual_evidence': f"Periode IDP aktif: {'Ya' if has_active_idp_period else 'Tidak'}, Analitik Eksekutif + Ekspor XLSX aktif, Cron Pengingat & Manta AI sadar IDP/10-20-70 aktif.",
                'score': p7_score,
                'gap': 'Siap untuk pilot UAT multi-peran di lingkungan produksi.',
                'action_label': 'Buka Dashboard Eksekutif',
                'action_url': '/admin/evaluation/?tab=corpu-analytics',
            },
        ]

        overall_score = round(sum(p['score'] for p in pillars) / len(pillars), 2)
        if overall_score >= 4.5:
            maturity_level = 'Level 5 — Optimizing (Corpu Terintegrasi Penuh)'
        elif overall_score >= 4.0:
            maturity_level = 'Level 4 — Terintegrasi & Terukur (Siap Produksi)'
        elif overall_score >= 3.0:
            maturity_level = 'Level 3 — Terstruktur & Berkembang'
        else:
            maturity_level = 'Level 2 — Tahap Inisiasi'

        if request.query_params.get('export') == 'xlsx':
            import openpyxl
            from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
            from openpyxl.utils import get_column_letter

            wb = openpyxl.Workbook()
            ws = wb.active
            ws.title = f"Maturitas Corpu {year}"
            hdr_fill = PatternFill(start_color='1B365D', end_color='1B365D', fill_type='solid')
            alt_fill = PatternFill(start_color='F8FAFC', end_color='F8FAFC', fill_type='solid')
            thin = Side(style='thin', color='CBD5E1')
            border = Border(left=thin, right=thin, top=thin, bottom=thin)

            ws.merge_cells('A1:F1')
            ws['A1'] = f"MATRIKS AUDIT KESIAPAN SETJEN DPD RI CORPORATE UNIVERSITY ({year})"
            ws['A1'].font = Font(bold=True, size=13, color='1B365D')
            ws.merge_cells('A2:F2')
            ws['A2'] = f"Skor Keseluruhan: {overall_score} / 5.0 ({maturity_level})"
            ws['A2'].font = Font(bold=True, size=10, color='334155')

            headers = ['No', 'Pilar ASN Corporate University', 'Standar Ideal', 'Bukti Aktual di Sistem', 'Skor (1-5)', 'Gap & Rekomendasi']
            widths = [6, 34, 38, 44, 12, 42]
            for idx_col, h in enumerate(headers, start=1):
                cell = ws.cell(4, idx_col, h)
                cell.font = Font(bold=True, size=10, color='FFFFFF')
                cell.fill = hdr_fill
                cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
                cell.border = border
                ws.column_dimensions[get_column_letter(idx_col)].width = widths[idx_col - 1]

            for r_idx, p in enumerate(pillars, start=5):
                vals = [p['number'], p['title'], p['ideal_standard'], p['actual_evidence'], p['score'], p['gap']]
                for c_idx, val in enumerate(vals, start=1):
                    cell = ws.cell(r_idx, c_idx, val)
                    cell.border = border
                    cell.alignment = Alignment(
                        horizontal='center' if c_idx in (1, 5) else 'left',
                        vertical='top',
                        wrap_text=True,
                    )
                    if r_idx % 2 == 0:
                        cell.fill = alt_fill

            resp = HttpResponse(content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            resp['Content-Disposition'] = f'attachment; filename="Maturitas_Corpu_7_Pilar_{year}.xlsx"'
            wb.save(resp)
            return resp

        return Response({
            'year': year,
            'overall_score': overall_score,
            'maturity_level': maturity_level,
            'pillars': pillars,
            'empty_linked_courses': empty_linked_courses,
        })


class CorpuKMBridgeAPIView(APIView):
    """
    API Bridge & Export Terstandar untuk Integrasi KMSetjen DPD RI:
    Mengekspos daftar Diseminasi Alumni Tugas Belajar (ReentryDisseminationPlan)
    serta Praktik Baik Experiential (70%) dan Social (20%) yang telah disahkan KK/CLO.
    Mendukung JWTAuthentication (Admin/Corpu) maupun read-only Service Token (`X-KM-Service-Token`).
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsKMBridgeAuthorized]

    def get(self, request):
        year_param = request.query_params.get('year')
        asset_type = (request.query_params.get('asset_type') or 'all').lower().strip()
        try:
            filter_year = int(year_param) if year_param else None
        except (TypeError, ValueError):
            filter_year = None

        assets = []

        if asset_type in ('all', 'reentry'):
            reentry_qs = ReentryDisseminationPlan.objects.select_related(
                'user', 'target_placement_unit', 'linked_forum_topic', 'hcdp_period'
            ).order_by('-completion_year', '-id')
            if filter_year:
                reentry_qs = reentry_qs.filter(completion_year=filter_year)
            for r in reentry_qs:
                assets.append({
                    'asset_id': f'REENTRY-{r.id}',
                    'category': 'REENTRY_DISSEMINATION',
                    'category_label': 'Diseminasi Alumni Tugas Belajar (S2/S3)',
                    'title': r.dissemination_topic,
                    'summary': f"{r.get_program_type_display()} — {r.institution_and_major}",
                    'competency': r.institution_and_major,
                    'output_description': r.get_dissemination_type_display(),
                    'author_name': r.user.full_name or r.user.username,
                    'author_nip': getattr(r.user, 'nip', '') or '',
                    'unit_name': r.target_placement_unit.name if r.target_placement_unit else '-',
                    'year': r.completion_year,
                    'realized_jp': 0,
                    'status': r.dissemination_status,
                    'forum_topic_id': r.linked_forum_topic_id,
                    'forum_topic_title': r.linked_forum_topic.title if r.linked_forum_topic else None,
                    'evidence_url': None,
                    'approved_by_corpu': True,
                })

        if asset_type in ('all', 'experiential', 'social'):
            target_methods = (
                ['EXPERIENTIAL'] if asset_type == 'experiential'
                else ['SOCIAL'] if asset_type == 'social'
                else ['EXPERIENTIAL', 'SOCIAL']
            )
            items_qs = (
                IDPPlanItem.objects.filter(
                    idp__status__in=['APPROVED_CLO', 'ACTIVE_SKP'],
                    method__in=target_methods,
                    evidence_verified=True,
                )
                .select_related('idp__user', 'idp__organization_unit', 'idp__period')
                .order_by('-idp__period__year', '-id')
            )
            if filter_year:
                items_qs = items_qs.filter(idp__period__year=filter_year)
            for it in items_qs:
                u = it.idp.user
                ev_file_url = (
                    request.build_absolute_uri(it.evidence_file.url)
                    if it.evidence_file else None
                )
                assets.append({
                    'asset_id': f'IDP-ITEM-{it.id}',
                    'category': f'IDP_{it.method}',
                    'category_label': f"Praktik Baik {it.get_method_display()} ({it.get_pathway_display()})",
                    'title': it.learning_goal or it.competency_description,
                    'summary': it.learning_output or it.competency_description,
                    'competency': it.competency_description,
                    'output_description': it.learning_output,
                    'author_name': u.full_name or u.username,
                    'author_nip': getattr(u, 'nip', '') or '',
                    'unit_name': it.idp.organization_unit.name if it.idp.organization_unit else '-',
                    'year': it.idp.period.year,
                    'realized_jp': int(it.realized_jp or 0),
                    'status': 'VERIFIED',
                    'forum_topic_id': it.linked_forum_topic_id,
                    'forum_topic_title': it.linked_forum_topic.title if it.linked_forum_topic else None,
                    'evidence_url': it.evidence_url or ev_file_url,
                    'approved_by_corpu': True,
                })

        if request.query_params.get('export') == 'xlsx':
            import openpyxl
            from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
            from openpyxl.utils import get_column_letter

            wb = openpyxl.Workbook()
            ws = wb.active
            ws.title = 'Katalog Pengetahuan Corpu'
            hdr_fill = PatternFill(start_color='1B365D', end_color='1B365D', fill_type='solid')
            thin = Side(style='thin', color='CBD5E1')
            border = Border(left=thin, right=thin, top=thin, bottom=thin)

            ws.merge_cells('A1:H1')
            ws['A1'] = 'KATALOG ASET PENGETAHUAN SETJEN DPD RI CORPU (SIAP INTEGRASI KMSetjen DPD RI)'
            ws['A1'].font = Font(bold=True, size=12, color='1B365D')

            headers = ['ID Aset', 'Kategori', 'Judul / Topik', 'Kompetensi / Bidang', 'Output / Luaran', 'Kontributor', 'Unit Kerja', 'Tahun']
            widths = [14, 28, 38, 30, 30, 26, 28, 10]
            for c_idx, h in enumerate(headers, start=1):
                cell = ws.cell(3, c_idx, h)
                cell.font = Font(bold=True, size=10, color='FFFFFF')
                cell.fill = hdr_fill
                cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
                cell.border = border
                ws.column_dimensions[get_column_letter(c_idx)].width = widths[c_idx - 1]

            for r_idx, a in enumerate(assets, start=4):
                vals = [
                    a['asset_id'], a['category_label'], a['title'], a['competency'],
                    a['output_description'], a['author_name'], a['unit_name'], a['year'],
                ]
                for c_idx, val in enumerate(vals, start=1):
                    cell = ws.cell(r_idx, c_idx, val)
                    cell.border = border
                    cell.alignment = Alignment(
                        horizontal='center' if c_idx in (1, 8) else 'left',
                        vertical='top',
                        wrap_text=True,
                    )

            resp = HttpResponse(content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            resp['Content-Disposition'] = 'attachment; filename="Katalog_Pengetahuan_Corpu_KMSetjen.xlsx"'
            wb.save(resp)
            return resp

        reentry_count = sum(1 for a in assets if a['category'] == 'REENTRY_DISSEMINATION')
        experiential_count = sum(1 for a in assets if a['category'] == 'IDP_EXPERIENTIAL')
        social_count = sum(1 for a in assets if a['category'] == 'IDP_SOCIAL')

        return Response({
            'source_system': 'LMSetjenDPDRI / Setjen DPD RI Corpu',
            'target_system': 'KMSetjen DPD RI',
            'schema_version': '1.0',
            'summary': {
                'total_assets': len(assets),
                'reentry_count': reentry_count,
                'experiential_count': experiential_count,
                'social_count': social_count,
                'generated_at': timezone.now().isoformat(),
            },
            'assets': assets,
        })


class CorpuLearningCalendarAPIView(APIView):
    """
    Kalender Pembelajaran Tahunan Setjen DPD RI Corpu & Paket Kurikulum Wajib (Onboarding / Learning Path)
    yang diturunkan langsung dari Program Pembelajaran HCDP (Form 4-6) dan Katalog Kursus LMS.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request):
        from datetime import date as _date
        from api.models import Course

        req_year = request.query_params.get('year')
        try:
            year = int(req_year) if req_year else _date.today().year
        except (TypeError, ValueError):
            year = _date.today().year

        hcdp_period = (
            HCDPPeriod.objects.filter(start_year__lte=year, end_year__gte=year).first()
            or HCDPPeriod.objects.order_by('-start_year').first()
        )
        progs = (
            HCDPLearningProgram.objects.filter(competency_need__mandate__hcdp_period=hcdp_period)
            .select_related('competency_need__competency', 'linked_course', 'linked_forum_topic')
            .order_by('id')
            if hcdp_period else HCDPLearningProgram.objects.none()
        )

        quarter_labels = ['Triwulan I', 'Triwulan II', 'Triwulan III', 'Triwulan IV']
        calendar_items = []
        for idx, p in enumerate(progs):
            yr_target = (p.yearly_targets or {}).get(str(year), 0)
            q_label = (p.planned_quarter or '').strip() or quarter_labels[idx % 4]
            comp = p.competency_need.competency
            calendar_items.append({
                'program_id': p.id,
                'competency_code': comp.code if comp else '',
                'competency_name': p.competency_need.competency_name,
                'method': p.method,
                'pathway_display': p.get_pathway_display(),
                'execution_level': p.execution_level,
                'target_participants': p.target_participants,
                'yearly_target': int(yr_target or 0),
                'quarter': q_label,
                'planned_quarter': p.planned_quarter or '',
                'schedule_notes': p.schedule_notes or '',
                'is_default_schedule': not bool((p.planned_quarter or '').strip()),
                'linked_course_id': p.linked_course_id,
                'linked_course_title': p.linked_course.title if p.linked_course else None,
                'linked_course_jp': getattr(p.linked_course, 'total_jam_pelatihan', 0) if p.linked_course else 0,
                'linked_forum_topic_id': p.linked_forum_topic_id,
                'linked_forum_title': p.linked_forum_topic.title if p.linked_forum_topic else None,
            })

        published_courses = _get_deduplicated_published_courses(limit=100)
        def _match_course_objs(keywords):
            return [
                c for c in published_courses
                if any(kw in (c.title or '').lower() for kw in keywords)
            ]

        if not CorpuMandatoryCurriculum.objects.exists():
            defaults = [
                (
                    'ONBOARDING_ASN',
                    'Paket Kurikulum Wajib Onboarding ASN & Core Values BerAKHLAK',
                    'CPNS / PPPK Baru & Seluruh ASN Setjen DPD RI',
                    12,
                    'Penguatan nilai dasar BerAKHLAK, integritas ASN, serta budaya belajar kolaboratif di lingkungan Setjen DPD RI.',
                    ['berakhlak', 'berintegritas', 'integritas'],
                    1,
                ),
                (
                    'DIGITAL_SPBE',
                    'Paket Kurikulum Transformasi Digital & Literasi Data (SPBE)',
                    'Pranata Komputer, Penata Kelola TI & Seluruh Unit Kerja',
                    10,
                    'Peningkatan literasi digital, pola pikir inovatif (Design Thinking), dan tata kelola layanan digital parlemen.',
                    ['design thinking', 'digital', 'spbe', 'data', 'siber'],
                    2,
                ),
                (
                    'LEGISLASI_TATA_KELOLA',
                    'Paket Kurikulum Penguatan Dukungan Legislasi & Tata Kelola',
                    'Perancang PUU, Analis Kebijakan, Risalah & Pengelola Kinerja',
                    10,
                    'Pendalaman dukungan keahlian legislasi RUU, pengelolaan persidangan, dan akuntabilitas kinerja instansi.',
                    ['legislasi', 'hukum', 'risalah', 'kinerja', 'rb'],
                    3,
                ),
            ]
            for code, title, audience, t_jp, desc, kws, order in defaults:
                obj, created = CorpuMandatoryCurriculum.objects.get_or_create(
                    code=code,
                    defaults={
                        'title': title,
                        'audience': audience,
                        'target_jp': t_jp,
                        'description': desc,
                        'display_order': order,
                        'is_active': True,
                    },
                )
                if created:
                    matched_objs = _match_course_objs(kws)
                    if matched_objs:
                        obj.courses.set(matched_objs)

        curriculums_qs = CorpuMandatoryCurriculum.objects.filter(is_active=True).prefetch_related('courses')
        mandatory_paths = CorpuMandatoryCurriculumSerializer(curriculums_qs, many=True).data

        # Status progres kursus LMS milik user saat ini
        from api.models import Certificate
        completed_course_ids = set(
            Certificate.objects.filter(user=request.user, is_valid=True)
            .exclude(integrity_status='rejected')
            .values_list('course_id', flat=True)
        )
        enrolled_map = dict(
            EnrolledCourse.objects.filter(user=request.user)
            .values_list('course_id', 'cached_completion_percentage')
        )
        for cid, pct in enrolled_map.items():
            if float(pct or 0) >= 100.0:
                completed_course_ids.add(cid)

        for mp in mandatory_paths:
            mp['courses_ids'] = mp.get('courses', [])
            enriched_courses = []
            for c_item in mp.get('courses_detail', []):
                cid = c_item['id']
                if cid in completed_course_ids:
                    u_status = 'COMPLETED'
                elif cid in enrolled_map:
                    u_status = 'IN_PROGRESS'
                else:
                    u_status = 'NOT_STARTED'
                enriched_courses.append({**c_item, 'user_status': u_status})
            mp['courses'] = enriched_courses

        by_quarter = {}
        by_method = {'FORMAL': 0, 'SOCIAL': 0, 'EXPERIENTIAL': 0}
        linked_count = 0
        total_target_participants = 0
        for it in calendar_items:
            q_k = it['quarter']
            by_quarter[q_k] = by_quarter.get(q_k, 0) + 1
            m_k = it['method'] if it['method'] in by_method else 'FORMAL'
            by_method[m_k] += 1
            total_target_participants += int(it['yearly_target'] or 0)
            if it['linked_course_id'] or it['linked_forum_topic_id']:
                linked_count += 1

        if request.query_params.get('export') == 'xlsx':
            import openpyxl
            from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
            from openpyxl.utils import get_column_letter

            wb = openpyxl.Workbook()
            hdr_fill = PatternFill(start_color='1B365D', end_color='1B365D', fill_type='solid')
            thin = Side(style='thin', color='CBD5E1')
            border = Border(left=thin, right=thin, top=thin, bottom=thin)

            # Sheet 1: Paket Kurikulum Wajib
            ws1 = wb.active
            ws1.title = 'Kurikulum Wajib ASN'
            ws1.merge_cells('A1:F1')
            ws1['A1'] = f'PAKET KURIKULUM WAJIB & LEARNING PATH ASN CORPU ({year})'
            ws1['A1'].font = Font(bold=True, size=12, color='1B365D')
            h1 = ['Kode', 'Nama Paket Kurikulum', 'Sasaran Peserta', 'Target JP', 'Daftar Kursus LMS', 'Deskripsi']
            w1 = [20, 38, 32, 12, 42, 42]
            for c_i, h in enumerate(h1, start=1):
                cell = ws1.cell(3, c_i, h)
                cell.font = Font(bold=True, size=10, color='FFFFFF')
                cell.fill = hdr_fill
                cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
                cell.border = border
                ws1.column_dimensions[get_column_letter(c_i)].width = w1[c_i - 1]
            for r_i, mp in enumerate(mandatory_paths, start=4):
                crs_txt = '; '.join(f"{c['title']} ({c['jp']} JP)" for c in mp.get('courses', [])) or 'Belum ada kursus LMS tertaut'
                vals = [mp['code'], mp['title'], mp['audience'], mp['target_jp'], crs_txt, mp['description']]
                for c_i, val in enumerate(vals, start=1):
                    cell = ws1.cell(r_i, c_i, val)
                    cell.border = border
                    cell.alignment = Alignment(horizontal='center' if c_i == 4 else 'left', vertical='top', wrap_text=True)

            # Sheet 2: Jadwal Program HCDP
            ws2 = wb.create_sheet(f'Kalender HCDP {year}')
            ws2.merge_cells('A1:G1')
            ws2['A1'] = f'KALENDER PEMBELAJARAN HCDP SETJEN DPD RI — TAHUN {year}'
            ws2['A1'].font = Font(bold=True, size=12, color='1B365D')
            h2 = ['Jadwal Triwulan', 'Catatan Bulan/Jadwal', 'Kompetensi & Program', 'Metode 10-20-70', 'Jalur Pembelajaran', 'Sasaran Peserta', f'Target {year}']
            w2 = [18, 24, 40, 16, 32, 34, 14]
            for c_i, h in enumerate(h2, start=1):
                cell = ws2.cell(3, c_i, h)
                cell.font = Font(bold=True, size=10, color='FFFFFF')
                cell.fill = hdr_fill
                cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
                cell.border = border
                ws2.column_dimensions[get_column_letter(c_i)].width = w2[c_i - 1]
            for r_i, it in enumerate(calendar_items, start=4):
                vals = [it['quarter'], it['schedule_notes'] or '-', it['competency_name'], it['method'], it['pathway_display'], it['target_participants'], it['yearly_target']]
                for c_i, val in enumerate(vals, start=1):
                    cell = ws2.cell(r_i, c_i, val)
                    cell.border = border
                    cell.alignment = Alignment(horizontal='center' if c_i in (1, 4, 7) else 'left', vertical='top', wrap_text=True)

            resp = HttpResponse(content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            resp['Content-Disposition'] = f'attachment; filename="Kalender_Pembelajaran_Corpu_{year}.xlsx"'
            wb.save(resp)
            return resp

        return Response({
            'year': year,
            'hcdp_period_title': hcdp_period.title if hcdp_period else '-',
            'summary': {
                'total_programs': len(calendar_items),
                'total_target_participants': total_target_participants,
                'by_quarter': by_quarter,
                'by_method': by_method,
                'linked_count': linked_count,
                'mandatory_paths_count': len(mandatory_paths),
            },
            'calendar_items': calendar_items,
            'mandatory_paths': mandatory_paths,
            'available_courses': [
                {
                    'id': c.id,
                    'slug': c.slug,
                    'title': c.title,
                    'jp': int(getattr(c, 'total_jam_pelatihan', 0) or 4),
                }
                for c in published_courses
            ],
        })


class CorpuMandatoryCurriculumViewSet(viewsets.ModelViewSet):
    """CRUD Paket Kurikulum Wajib & Learning Path Onboarding ASN Corpu."""
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsHCDPManager]
    serializer_class = CorpuMandatoryCurriculumSerializer
    queryset = CorpuMandatoryCurriculum.objects.prefetch_related('courses').all()


class CorpuCourseGapBacklogAPIView(APIView):
    """
    Pusat Backlog & Prioritas Pembuatan Kursus Baru (Gap Kursus):
    Mengagregasi 4 sumber kebutuhan kursus:
      1. HCDP Form 4-6 (method='FORMAL', linked_course kosong)
      2. IDP Pegawai (method='FORMAL', linked_course kosong)
      3. Usulan Peserta Langsung via Feedback (feedback_type='course_request')
      4. Pencarian Katalog 0 Hasil & Pertanyaan Manta AI (ContentGap)
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsCorpuMember]

    def get(self, request):
        from api.models import ContentGap, Feedback
        from datetime import date as _date

        cur_yr = _date.today().year
        items = []

        # 1. Gap Kursus HCDP (Form 4-6 Formal belum tertaut Course LMS)
        hcdp_gaps = (
            HCDPLearningProgram.objects.filter(method='FORMAL', linked_course__isnull=True)
            .select_related('competency_need__competency', 'competency_need__mandate')
        )
        for p in hcdp_gaps:
            yr_t = int((p.yearly_targets or {}).get(str(cur_yr), 0) or (p.yearly_targets or {}).get(str(cur_yr + 1), 0) or 0)
            strat_bonus = 12 if p.execution_level == 'STRATEGIS' else 5
            comp_code = p.competency_need.competency.code if p.competency_need.competency else ''
            se_lan_bonus = 12 if comp_code.startswith('GEN-') else 0
            score = min(100, 62 + min(26, yr_t // 2) + strat_bonus + se_lan_bonus)
            comp_name = p.competency_need.competency_name
            se_lan_tag = ' • Prioritas Nasional SE LAN 9/2025' if comp_code.startswith('GEN-') else ''
            items.append({
                'gap_id': f'HCDP-{p.id}',
                'source': 'HCDP',
                'source_label': 'Gap HCDP (Form 4–6)',
                'title': comp_name,
                'category': p.competency_need.competency_type or 'TEKNIS',
                'detail': f"{p.get_pathway_display()} • Sasaran: {p.target_participants}{se_lan_tag}",
                'demand_metric': f"{yr_t} peserta target" if yr_t > 0 else p.execution_level,
                'priority_score': score,
                'priority_level': 'KRITIS' if score >= 85 else 'TINGGI' if score >= 70 else 'SEDANG',
                'status': 'OPEN',
                'status_label': 'Belum Ada Kursus LMS',
                'action_url': '/instructor/create-course/',
            })

        # 2. Kebutuhan Belajar IDP Pegawai (Formal tanpa kursus LMS tertaut)
        idp_formal_no_course = (
            IDPPlanItem.objects.filter(method='FORMAL', linked_course__isnull=True)
            .values('competency_description', 'pathway')
            .annotate(user_count=Count('idp__user_id', distinct=True), total_jp=Sum('target_jp'))
        )
        for row in idp_formal_no_course:
            title = (row['competency_description'] or '').strip()
            if not title:
                continue
            u_cnt = int(row['user_count'] or 1)
            t_jp = int(row['total_jp'] or 0)
            score = min(100, 52 + (u_cnt * 12) + min(20, t_jp // 4))
            items.append({
                'gap_id': f"IDP-{abs(hash(title)) % 100000}",
                'source': 'IDP',
                'source_label': 'IDP Pegawai',
                'title': title,
                'category': 'IDP Formal',
                'detail': f"Jalur: {row['pathway']} • Total rencana {t_jp} JP",
                'demand_metric': f"{u_cnt} pegawai",
                'priority_score': score,
                'priority_level': 'KRITIS' if score >= 85 else 'TINGGI' if score >= 70 else 'SEDANG' if score >= 55 else 'RENDAH',
                'status': 'OPEN',
                'status_label': 'Dibutuhkan di IDP',
                'action_url': '/admin/hcdp/',
            })

        # 3. Usulan Peserta Langsung via Feedback (course_request)
        fb_requests = (
            Feedback.objects.filter(feedback_type='course_request')
            .select_related('user')
            .order_by('-created_at')
        )
        for fb in fb_requests:
            prio_boost = 15 if fb.priority in ('high', 'critical') else 8 if fb.priority == 'medium' else 0
            base = 40 if fb.status in ('resolved', 'closed', 'wont_fix') else 75
            score = min(100, base + prio_boost)
            items.append({
                'gap_id': f'FB-{fb.id}',
                'feedback_id': fb.id,
                'source': 'FEEDBACK',
                'source_label': 'Usulan Peserta',
                'title': fb.title,
                'category': fb.get_affected_area_display() or 'Kursus',
                'detail': (fb.description or '')[:220],
                'demand_metric': f"Oleh {fb.user.full_name or fb.user.username}",
                'priority_score': score,
                'priority_level': 'KRITIS' if score >= 85 else 'TINGGI' if score >= 70 else 'SEDANG' if score >= 55 else 'RENDAH',
                'status': fb.status,
                'status_label': fb.get_status_display(),
                'action_url': '/admin/course-create/',
            })

        # 4. Pencarian Pembelajaran 0 Hasil & Pertanyaan Manta AI (ContentGap)
        content_gaps = ContentGap.objects.select_related('suggested_category').all()[:100]
        for cg in content_gaps:
            score = min(98, round(35 + min(63, float(cg.priority_score or 0) * 6)))
            items.append({
                'gap_id': f'GAP-{cg.id}',
                'source': 'SEARCH_AI',
                'source_label': 'Pencarian & Manta AI',
                'title': cg.suggested_course_title or cg.search_query,
                'category': cg.suggested_category.title if cg.suggested_category else 'Pencarian / AI',
                'detail': f'Kata kunci pencarian / Manta AI: "{cg.search_query}"',
                'demand_metric': f"{cg.attempt_count}x dicari ({cg.unique_users} user)",
                'priority_score': score,
                'priority_level': 'KRITIS' if score >= 85 else 'TINGGI' if score >= 70 else 'SEDANG' if score >= 55 else 'RENDAH',
                'status': 'OPEN',
                'status_label': 'Permintaan Organik',
                'action_url': '/admin/course-create/',
            })

        items.sort(key=lambda x: x['priority_score'], reverse=True)

        if request.query_params.get('export') == 'xlsx':
            import openpyxl
            from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
            from openpyxl.utils import get_column_letter

            wb = openpyxl.Workbook()
            ws = wb.active
            ws.title = 'Prioritas Gap Kursus'
            hdr_fill = PatternFill(start_color='1B365D', end_color='1B365D', fill_type='solid')
            thin = Side(style='thin', color='CBD5E1')
            border = Border(left=thin, right=thin, top=thin, bottom=thin)

            ws.merge_cells('A1:G1')
            ws['A1'] = 'DAFTAR PRIORITAS KEBUTUHAN & GAP PEMBUATAN KURSUS LMS SETJEN DPD RI'
            ws['A1'].font = Font(bold=True, size=12, color='1B365D')

            headers = ['No', 'Prioritas', 'Skor', 'Sumber', 'Topik / Judul Kursus', 'Permintaan / Sasaran', 'Status']
            widths = [6, 12, 10, 22, 42, 32, 20]
            for c_i, h in enumerate(headers, start=1):
                cell = ws.cell(3, c_i, h)
                cell.font = Font(bold=True, size=10, color='FFFFFF')
                cell.fill = hdr_fill
                cell.alignment = Alignment(horizontal='center', vertical='center', wrap_text=True)
                cell.border = border
                ws.column_dimensions[get_column_letter(c_i)].width = widths[c_i - 1]

            for idx_r, it in enumerate(items, start=1):
                vals = [idx_r, it['priority_level'], it['priority_score'], it['source_label'], it['title'], it['demand_metric'], it['status_label']]
                for c_i, val in enumerate(vals, start=1):
                    cell = ws.cell(idx_r + 3, c_i, val)
                    cell.border = border
                    cell.alignment = Alignment(horizontal='center' if c_i in (1, 2, 3) else 'left', vertical='top', wrap_text=True)

            resp = HttpResponse(content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
            resp['Content-Disposition'] = 'attachment; filename="Prioritas_Gap_Kursus_Corpu.xlsx"'
            wb.save(resp)
            return resp

        summary = {
            'total_gaps': len(items),
            'critical_or_high': sum(1 for x in items if x['priority_level'] in ('KRITIS', 'TINGGI')),
            'by_source': {
                'HCDP': sum(1 for x in items if x['source'] == 'HCDP'),
                'IDP': sum(1 for x in items if x['source'] == 'IDP'),
                'FEEDBACK': sum(1 for x in items if x['source'] == 'FEEDBACK'),
                'SEARCH_AI': sum(1 for x in items if x['source'] == 'SEARCH_AI'),
            },
        }
        return Response({'summary': summary, 'items': items})

    def patch(self, request):
        from api.models import Feedback

        fb_id = request.data.get('feedback_id')
        new_status = request.data.get('status')
        if not fb_id or not new_status:
            return Response({'error': 'feedback_id dan status wajib diisi.'}, status=status.HTTP_400_BAD_REQUEST)
        fb = Feedback.objects.filter(id=fb_id, feedback_type='course_request').first()
        if not fb:
            return Response({'error': 'Usulan kursus tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)
        valid_statuses = {'open', 'under_review', 'in_progress', 'resolved', 'wont_fix', 'closed'}
        if new_status not in valid_statuses:
            return Response({'error': 'Status tidak valid.'}, status=status.HTTP_400_BAD_REQUEST)
        fb.status = new_status
        fb.save(update_fields=['status', 'updated_at'])
        return Response({'id': fb.id, 'status': fb.status, 'status_display': fb.get_status_display()})






