from decimal import Decimal
from django.contrib.auth import get_user_model
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from django.utils import timezone
from rest_framework.test import APIClient

from api.models import (
    Category,
    Certificate,
    Course,
    EnrolledCourse,
    KirkpatrickEvaluation,
    Quiz,
    QuizAttempt,
    Teacher,
)
from userauths.models import OrganizationUnit
from .models import (
    CompetencyDictionary,
    CorpuRoleAssignment,
    EmployeeIDP,
    HCDPCompetencyNeed,
    HCDPEvaluation,
    HCDPLearningProgram,
    HCDPPeriod,
    IDPPeriod,
    IDPPlanItem,
    StrategicMandate,
    UnitIKU,
)

User = get_user_model()


class CorpuMultiRoleFullSimulationTests(TestCase):
    """
    Uji End-to-End Skenario Nyata Multi-Peran Lengkap:
    Pegawai (IDP 10-20-70 + Pre/Post Test + L1 + RPL + Triwulan)
    -> Atasan (Approve IDP + Nilai L3-L4)
    -> Kelompok Keahlian (Verify IDP + Sahkan Bukti RPL)
    -> CLO (Approve IDP)
    -> Admin HCDP (lms-metrics N-Gain & L1-L4 -> Simpan Form 7-9 -> Executive Analytics 10-20-70)
    """

    def setUp(self):
        self.client = APIClient()
        self.unit = OrganizationUnit.objects.create(
            external_id='BIRO-TI-01',
            name='Biro Sistem Informasi dan Dokumentasi',
        )

        self.admin = User.objects.create_user(
            username='sim_admin_hcdp',
            email='sim_admin@dpd.go.id',
            password='Password123!',
            full_name='Admin HCDP Simulasi',
            is_staff=True,
            is_superuser=True,
            is_admin=True,
            current_role='admin',
            is_internal=True,
            user_type='INTERNAL',
            nip='198001012005011011',
        )
        self.supervisor = User.objects.create_user(
            username='sim_atasan',
            email='sim_atasan@dpd.go.id',
            password='Password123!',
            full_name='Kepala Bagian TI',
            is_internal=True,
            user_type='INTERNAL',
            nip='198201012006011012',
        )
        self.kk_user = User.objects.create_user(
            username='sim_kk_tik',
            email='sim_kk@dpd.go.id',
            password='Password123!',
            full_name='Ketua Rumpun TIK',
            is_internal=True,
            user_type='INTERNAL',
            nip='198301012007011013',
        )
        self.clo_user = User.objects.create_user(
            username='sim_clo',
            email='sim_clo@dpd.go.id',
            password='Password123!',
            full_name='Chief Learning Officer',
            is_internal=True,
            user_type='INTERNAL',
            nip='197901012004011014',
        )
        self.employee = User.objects.create_user(
            username='sim_pegawai',
            email='sim_pegawai@dpd.go.id',
            password='Password123!',
            full_name='Pranata Komputer Ahli Pertama',
            is_internal=True,
            user_type='INTERNAL',
            nip='199401012020011015',
        )
        self.employee.profile.organization_unit = self.unit
        self.employee.profile.atasan_nip = self.supervisor.nip
        self.employee.profile.atasan_nama = self.supervisor.full_name
        self.employee.profile.save()

        CorpuRoleAssignment.objects.create(
            user=self.kk_user,
            role_type='KELOMPOK_KEAHLIAN',
            expertise_field='Rumpun 4 — TIK',
            assigned_by=self.admin,
        )
        CorpuRoleAssignment.objects.create(
            user=self.clo_user,
            role_type='CLO',
            assigned_by=self.admin,
        )

        # Master Kursus LMS + Quiz Pre/Post-Test
        instructor_user = User.objects.create_user(
            username='sim_instruktur',
            email='sim_instruktur@dpd.go.id',
            password='Password123!',
            full_name='Widyaiswara TI',
            is_internal=True,
            user_type='INTERNAL',
        )
        teacher = Teacher.objects.create(user=instructor_user, full_name='Widyaiswara TI')
        category = Category.objects.create(title='Teknologi Informasi', slug='teknologi-informasi-sim')
        self.course = Course.objects.create(
            category=category,
            teacher=teacher,
            title='Arsitektur Keamanan Data & Transformasi Digital',
            slug='arsitektur-keamanan-data-sim',
            platform_status='Published',
            teacher_course_status='Published',
            total_jam_pelatihan=10,
        )
        self.quiz = Quiz.objects.create(
            course=self.course,
            title='Evaluasi Pre & Post-Test Keamanan Data',
            quiz_type='pre_post_test',
            passing_score=Decimal('70.00'),
        )

    def test_full_multi_role_pre_post_l3_l4_and_form79_flow(self):
        # 1. Admin menyiapkan Master Kompetensi, IKU, HCDP 2025-2029, & Program tertaut Kursus LMS
        self.client.force_authenticate(user=self.admin)
        comp = CompetencyDictionary.objects.create(
            code='T.04-SIM',
            name='Pengelolaan Data & Transformasi Digital',
            category='TEKNIS',
            min_level=2,
            max_level=5,
        )
        iku = UnitIKU.objects.create(
            organization_unit=self.unit,
            year=2027,
            code='IKU-TI-01',
            level='KEGIATAN',
            title='Meningkatnya tata kelola sistem informasi Setjen DPD RI',
            indicator_name='Indeks SPBE Setjen DPD RI',
            target_value='3.85 Skala 5',
        )
        hcdp_period = HCDPPeriod.objects.create(
            title='HCDP Setjen DPD RI 2025-2029 (Simulasi)',
            start_year=2025,
            end_year=2029,
        )
        mandate = StrategicMandate.objects.create(
            hcdp_period=hcdp_period,
            mandate_title='Transformasi Digital Layanan Kesekretariatan',
            scope='INSTANSI',
            responsible_unit=self.unit,
            learning_problem='Penguatan kompetensi keamanan data & transformasi digital ASN',
        )
        need = HCDPCompetencyNeed.objects.create(
            mandate=mandate,
            competency=comp,
            competency_name=comp.name,
            competency_type='TEKNIS',
            target_participants='Pranata Komputer & Penata Kelola TI',
        )
        program = HCDPLearningProgram.objects.create(
            competency_need=need,
            learning_objective='Meningkatkan kapabilitas keamanan data dan transformasi digital ASN',
            target_participants='Pranata Komputer & Penata Kelola TI',
            method='FORMAL',
            pathway='E_LEARNING',
            linked_course=self.course,
            yearly_targets={'2027': 10},
            estimated_budget=Decimal('100000000'),
        )
        idp_period = IDPPeriod.objects.create(
            year=2027,
            title='Siklus IDP Tahun 2027',
            is_active=True,
        )

        # 2. Pegawai menyusun IDP dengan campuran 10-20-70 + Ajukan ke Atasan
        self.client.force_authenticate(user=self.employee)
        idp_res = self.client.post('/api/v1/corpu/idp/documents/', {
            'period': idp_period.id,
            'organization_unit': self.unit.id,
            'analysis_2_3_activity_goal': iku.title,
            'analysis_5_1_career_overview': 'Menjadi Arsitek Sistem Informasi Setjen DPD RI',
        }, format='json')
        self.assertEqual(idp_res.status_code, 201)
        idp_id = idp_res.data['id']

        item_formal = IDPPlanItem.objects.create(
            idp_id=idp_id,
            competency=comp,
            competency_description=comp.name,
            learning_goal='Menguasai prinsip keamanan data pada layanan digital',
            learning_output='Sertifikat kelulusan LMS',
            method='FORMAL',
            pathway='E_LEARNING_LMS',
            linked_course=self.course,
            planned_timeframe='Triwulan I',
            target_jp=10,
        )
        item_social = IDPPlanItem.objects.create(
            idp_id=idp_id,
            competency=comp,
            competency_description=comp.name,
            learning_goal='Coaching & peer review arsitektur aplikasi',
            learning_output='Notulensi coaching',
            method='SOCIAL',
            pathway='COACHING_MENTORING',
            planned_timeframe='Triwulan I',
            target_jp=4,
        )
        item_exp = IDPPlanItem.objects.create(
            idp_id=idp_id,
            competency=comp,
            competency_description=comp.name,
            learning_goal='Implementasi modul audit keamanan aplikasi unit',
            learning_output='Laporan proyek penugasan',
            method='EXPERIENTIAL',
            pathway='PENUGASAN_PROYEK',
            planned_timeframe='Triwulan I',
            target_jp=10,
        )

        submit_res = self.client.post(f'/api/v1/corpu/idp/documents/{idp_id}/submit-supervisor/')
        self.assertEqual(submit_res.status_code, 200)
        self.assertEqual(submit_res.data['status'], 'SUBMITTED_TO_SUPERVISOR')

        # 3. Persetujuan Berjenjang: Atasan -> Kelompok Keahlian -> CLO -> Pegawai Aktif SKP
        self.client.force_authenticate(user=self.supervisor)
        sup_app = self.client.post(f'/api/v1/corpu/idp/supervisor/{idp_id}/approve/', {
            'skp_expectation_notes': 'Disetujui sesuai kebutuhan proyek SPBE Biro TI',
        }, format='json')
        self.assertEqual(sup_app.status_code, 200)
        self.assertEqual(sup_app.data['status'], 'VERIFIED_SUPERVISOR')

        self.client.force_authenticate(user=self.kk_user)
        for it in IDPPlanItem.objects.filter(idp_id=idp_id):
            patch_res = self.client.patch(
                f'/api/v1/corpu/idp/verification/plan-item/{it.id}/',
                {'is_verified': True},
                format='json',
            )
            self.assertEqual(patch_res.status_code, 200)

        kk_ver = self.client.post(f'/api/v1/corpu/idp/verification/{idp_id}/verify-expert-group/', {
            'notes': 'Substansi 10-20-70 sesuai SKJ T.04',
        }, format='json')
        self.assertEqual(kk_ver.status_code, 200)
        self.assertEqual(kk_ver.data['status'], 'VERIFIED_EXPERT_GROUP')

        self.client.force_authenticate(user=self.clo_user)
        clo_app = self.client.post(f'/api/v1/corpu/idp/verification/{idp_id}/approve-clo/', {
            'notes': 'Disetujui CLO untuk Cascading SKP',
        }, format='json')
        self.assertEqual(clo_app.status_code, 200)
        self.assertEqual(clo_app.data['status'], 'APPROVED_CLO')

        self.client.force_authenticate(user=self.employee)
        skp_res = self.client.post(f'/api/v1/corpu/idp/documents/{idp_id}/skp-export/')
        self.assertEqual(skp_res.status_code, 200)
        self.assertEqual(skp_res.data['status'], 'ACTIVE_SKP')

        # 4. Pegawai menyelesaikan Kursus LMS (Pre-Test 40% -> Post-Test 85% => N-Gain 75.0%, L1 = 5/5)
        enrollment = EnrolledCourse.objects.create(
            user=self.employee,
            course=self.course,
            cached_completion_percentage=100,
        )
        QuizAttempt.objects.create(
            user=self.employee,
            quiz=self.quiz,
            attempt_type='pre_test',
            score=Decimal('40.00'),
            total_questions=10,
            correct_answers=4,
            is_passed=True,
        )
        QuizAttempt.objects.create(
            user=self.employee,
            quiz=self.quiz,
            attempt_type='post_test',
            score=Decimal('85.00'),
            total_questions=10,
            correct_answers=9,
            is_passed=True,
        )
        KirkpatrickEvaluation.objects.create(
            user=self.employee,
            course=self.course,
            enrollment=enrollment,
        )
        cert = Certificate.objects.create(
            course=self.course,
            user=self.employee,
            is_valid=True,
            integrity_status='verified',
        )
        Certificate.objects.filter(id=cert.id).update(date=timezone.now().replace(year=2027))

        # 5. Pegawai mengunggah Bukti RPL (PDF) & KK mensahkan 12 JP (Social + Experiential)
        pdf_file = SimpleUploadedFile('bukti_proyek_spbe.pdf', b'%PDF-1.4\n%Simulasi', content_type='application/pdf')
        up_exp = self.client.post(f'/api/v1/corpu/idp/plan-items/{item_exp.id}/upload-evidence/', {
            'evidence_file': pdf_file,
        })
        self.assertEqual(up_exp.status_code, 200)

        self.client.force_authenticate(user=self.kk_user)
        ver_exp = self.client.post(f'/api/v1/corpu/idp/verification/plan-item/{item_exp.id}/verify-evidence/', {
            'evidence_verified': True,
            'realized_jp': 12,
        }, format='json')
        self.assertEqual(ver_exp.status_code, 200)
        self.assertTrue(ver_exp.data['evidence_verified'])

        # 6. Pegawai melapor Triwulan I & Atasan memberi Penilaian Kirkpatrick L3 (4) & L4 (5)
        self.client.force_authenticate(user=self.employee)
        emp_tri = self.client.post('/api/v1/corpu/idp/quarterly-evaluations/', {
            'idp': idp_id,
            'quarter': 1,
            'plan_execution_alignment': 'Kursus LMS dan proyek audit keamanan data selesai pada Triwulan I.',
            'performance_benefit_notes': 'Waktu respons insiden keamanan berkurang signifikan.',
        }, format='json')
        self.assertEqual(emp_tri.status_code, 200)

        self.client.force_authenticate(user=self.supervisor)
        sup_tri = self.client.post('/api/v1/corpu/idp/quarterly-evaluations/', {
            'idp': idp_id,
            'quarter': 1,
            'supervisor_feedback': 'Penerapan di tim berjalan konsisten.',
            'kirkpatrick_l3_behavior_score': 4,
            'kirkpatrick_l3_notes': 'Menerapkan kontrol akses dan audit log pada aplikasi unit.',
            'kirkpatrick_l4_impact_score': 5,
            'kirkpatrick_l4_notes': 'Mendukung pencapaian target Indeks SPBE Biro TI.',
        }, format='json')
        self.assertEqual(sup_tri.status_code, 200)

        # 7. Admin HCDP memverifikasi lms-metrics (Pre/Post/N-Gain + L1 + L2 + L3/L4 + IDP)
        self.client.force_authenticate(user=self.admin)
        metrics_res = self.client.get(f'/api/v1/corpu/hcdp/evaluations/lms-metrics/?hcdp_period={hcdp_period.id}')
        self.assertEqual(metrics_res.status_code, 200)
        self.assertEqual(len(metrics_res.data), 1)
        m = metrics_res.data[0]
        self.assertEqual(m['hcdp_program_id'], program.id)
        self.assertEqual(float(m['pre_test_avg']), 40.0)
        self.assertEqual(float(m['post_test_avg']), 85.0)
        self.assertEqual(float(m['n_gain_avg']), 75.0)
        self.assertEqual(m['n_gain_count'], 1)
        self.assertEqual(float(m['l2_learning_avg']), 85.0)
        self.assertEqual(float(m['kirkpatrick_avg']), 5.0)
        self.assertEqual(float(m['avg_l3_behavior']), 4.0)
        self.assertEqual(float(m['avg_l4_result']), 5.0)
        self.assertEqual(m['idp_participants'], 1)
        self.assertGreaterEqual(m['idp_realized_jp'], 22)

        # 8. Admin HCDP menyimpan Form 7-9 menggunakan hasil agregasi & cek Executive Analytics
        form79_res = self.client.post('/api/v1/corpu/hcdp/evaluations/', {
            'hcdp_program': program.id,
            'evaluation_year': 2027,
            'realized_participants': m['enrolled_count'],
            'realized_budget': 20000000,
            'kirkpatrick_l1_score': str(m['kirkpatrick_avg']),
            'kirkpatrick_l2_score': str(m['l2_learning_avg']),
            'kirkpatrick_l3_behavior_score': 4,
            'kirkpatrick_l4_result_score': 5,
            'roti_or_cippo_notes': f"N-Gain L2 {m['n_gain_avg']}% ({m['pre_test_avg']}% -> {m['post_test_avg']}%).",
        }, format='json')
        self.assertEqual(form79_res.status_code, 201)
        self.assertTrue(HCDPEvaluation.objects.filter(id=form79_res.data['id']).exists())

        exec_res = self.client.get('/api/v1/corpu/executive-analytics/?year=2027')
        self.assertEqual(exec_res.status_code, 200)
        self.assertEqual(exec_res.data['jp_compliance']['compliant'], 1)
        self.assertEqual(float(exec_res.data['kirkpatrick_summary']['l1_reaction_avg']), 5.0)
        self.assertEqual(float(exec_res.data['kirkpatrick_summary']['l2_learning_avg']), 85.0)
        self.assertEqual(float(exec_res.data['kirkpatrick_summary']['l3_behavior_avg']), 4.0)
        self.assertEqual(float(exec_res.data['kirkpatrick_summary']['l4_result_avg']), 5.0)
        self.assertIn('learning_mix_10_20_70', exec_res.data)
        self.assertGreaterEqual(exec_res.data['learning_mix_10_20_70']['total_realized_jp'], 22)
        mix_by_method = {row['method']: row for row in exec_res.data['learning_mix_10_20_70']['by_method']}
        self.assertGreater(mix_by_method['FORMAL']['realized_jp'], 0)
        self.assertGreater(mix_by_method['EXPERIENTIAL']['realized_jp'], 0)
        self.assertGreaterEqual(len(exec_res.data['audit_logs']), 1)

    @override_settings(KM_BRIDGE_SERVICE_TOKEN='km-secret-token-2026')
    def test_km_bridge_service_token_read_only_security(self):
        anon_client = APIClient()

        # 1. Tanpa token ditolak (401)
        res_no_token = anon_client.get('/api/v1/corpu/km-bridge/knowledge-assets/')
        self.assertEqual(res_no_token.status_code, 401)

        # 2. Token salah ditolak (401)
        res_bad = anon_client.get(
            '/api/v1/corpu/km-bridge/knowledge-assets/',
            HTTP_X_KM_SERVICE_TOKEN='wrong-token',
        )
        self.assertEqual(res_bad.status_code, 401)

        # 3. Token valid via X-KM-Service-Token berhasil (200 OK)
        res_ok = anon_client.get(
            '/api/v1/corpu/km-bridge/knowledge-assets/',
            HTTP_X_KM_SERVICE_TOKEN='km-secret-token-2026',
        )
        self.assertEqual(res_ok.status_code, 200)
        self.assertEqual(res_ok.data['target_system'], 'KMSetjen DPD RI')
        self.assertIn('summary', res_ok.data)
        self.assertIn('assets', res_ok.data)

        # 4. Token valid via Authorization: ApiKey <token> berhasil (200 OK)
        res_apikey = anon_client.get(
            '/api/v1/corpu/km-bridge/knowledge-assets/',
            HTTP_AUTHORIZATION='ApiKey km-secret-token-2026',
        )
        self.assertEqual(res_apikey.status_code, 200)

        # 5. Metode non-read-only (POST) tetap ditolak (401/403/405)
        res_post = anon_client.post(
            '/api/v1/corpu/km-bridge/knowledge-assets/',
            {},
            HTTP_X_KM_SERVICE_TOKEN='km-secret-token-2026',
        )
        self.assertIn(res_post.status_code, (401, 403, 405))
