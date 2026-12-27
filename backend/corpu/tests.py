from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework.test import APIClient
from api.models import Course, Certificate, Notification, ActivityLog
from userauths.models import OrganizationUnit
from .models import (
    CorpuRoleAssignment,
    CompetencyDictionary,
    UnitIKU,
    HCDPPeriod,
    StrategicMandate,
    HCDPCompetencyNeed,
    HCDPLearningProgram,
    IDPPeriod,
    EmployeeIDP,
    IDPPlanItem,
)

User = get_user_model()


class CorpuEndToEndWorkflowTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.unit = OrganizationUnit.objects.create(external_id='U-01', name='Biro OKK')
        self.admin = User.objects.create_user(
            username='admin_corpu',
            email='admin_corpu@dpd.go.id',
            password='Password123!',
            full_name='Admin Corpu',
            is_staff=True,
            is_superuser=True,
            is_admin=True,
            current_role='admin',
            is_internal=True,
            user_type='INTERNAL',
            nip='198001012005011001',
        )
        self.supervisor = User.objects.create_user(
            username='atasan_1',
            email='atasan@dpd.go.id',
            password='Password123!',
            full_name='Kepala Bagian SDM',
            is_internal=True,
            user_type='INTERNAL',
            nip='198201012006011002',
        )
        self.employee = User.objects.create_user(
            username='pegawai_1',
            email='pegawai@dpd.go.id',
            password='Password123!',
            full_name='Analis SDM Pertama',
            is_internal=True,
            user_type='INTERNAL',
            nip='199501012020011003',
        )
        self.employee.profile.organization_unit = self.unit
        self.employee.profile.atasan_nip = self.supervisor.nip
        self.employee.profile.atasan_nama = self.supervisor.full_name
        self.employee.profile.save()

    def test_hcdp_and_idp_full_lifecycle(self):
        # 1. Admin creates Master Data & HCDP Period
        self.client.force_authenticate(user=self.admin)
        comp_res = self.client.post('/api/v1/corpu/master/competencies/', {
            'code': 'TEK-SDM-01',
            'name': 'Manajemen Talenta ASN',
            'category': 'TEKNIS',
            'min_level': 3,
            'max_level': 5,
        })
        self.assertEqual(comp_res.status_code, 201)

        hcdp_res = self.client.post('/api/v1/corpu/hcdp/periods/', {
            'title': 'HCDP Setjen DPD RI 2025-2029',
            'start_year': 2025,
            'end_year': 2029,
        })
        self.assertEqual(hcdp_res.status_code, 201)
        hcdp_id = hcdp_res.data['id']

        mandate_res = self.client.post('/api/v1/corpu/hcdp/mandates/', {
            'hcdp_period': hcdp_id,
            'mandate_title': 'Transformasi Digital & Manajemen Talenta',
            'scope': 'INSTANSI',
            'responsible_unit': self.unit.id,
            'learning_problem': 'Peningkatan kompetensi teknis SDM berbasis Corpu',
        })
        self.assertEqual(mandate_res.status_code, 201)

        need_res = self.client.post('/api/v1/corpu/hcdp/competency-needs/', {
            'mandate': mandate_res.data['id'],
            'competency': comp_res.data['id'],
            'competency_name': 'Manajemen Talenta ASN',
            'competency_type': 'TEKNIS',
            'target_participants': 'Analis SDM Aparatur',
        })
        self.assertEqual(need_res.status_code, 201)

        prog_res = self.client.post('/api/v1/corpu/hcdp/programs/', {
            'competency_need': need_res.data['id'],
            'learning_objective': 'Menguasai penyusunan peta talenta ASN',
            'target_participants': 'Analis SDM Aparatur',
            'method': 'FORMAL',
            'pathway': 'E_LEARNING',
            'execution_level': 'STRATEGIS',
            'yearly_targets': {'2025': 10, '2026': 15},
            'estimated_budget': 50000000,
        }, format='json')
        self.assertEqual(prog_res.status_code, 201)

        # Verify CLO & Approve PPK
        self.assertEqual(self.client.post(f'/api/v1/corpu/hcdp/periods/{hcdp_id}/verify-clo/').status_code, 200)
        ppk_res = self.client.post(f'/api/v1/corpu/hcdp/periods/{hcdp_id}/approve-ppk/', {'sk_number': 'SK-01/2025'})
        self.assertEqual(ppk_res.status_code, 200)
        self.assertEqual(ppk_res.data['status'], 'APPROVED_PPK')

        # 2. Employee creates IDP, adds plan item, submits to supervisor
        self.client.force_authenticate(user=self.employee)
        ws_res = self.client.get('/api/v1/corpu/idp/my-workspace/')
        self.assertEqual(ws_res.status_code, 200)
        self.assertIn('live_stats', ws_res.data)
        self.assertEqual(ws_res.data['live_stats']['target_min_jp'], 20)
        period_id = ws_res.data['selected_period']['id']

        idp_res = self.client.post('/api/v1/corpu/idp/documents/', {'period': period_id})
        self.assertEqual(idp_res.status_code, 201)
        idp_id = idp_res.data['id']

        # Verify DRAFT delete works, and re-create for workflow continuation
        self.assertEqual(self.client.delete(f'/api/v1/corpu/idp/documents/{idp_id}/').status_code, 204)
        idp_res = self.client.post('/api/v1/corpu/idp/documents/', {'period': period_id})
        self.assertEqual(idp_res.status_code, 201)
        idp_id = idp_res.data['id']

        # Verify ai-recommend works even when SIMANTAP snapshot uses list structure
        ai_res = self.client.post(f'/api/v1/corpu/idp/documents/{idp_id}/ai-recommend/')
        self.assertEqual(ai_res.status_code, 200)
        self.assertIn('summary', ai_res.data)

        item_res = self.client.post('/api/v1/corpu/idp/plan-items/', {
            'idp': idp_id,
            'relevance_code': '4.2',
            'learning_goal': 'Meningkatkan kemampuan analisis talenta',
            'learning_output': 'Laporan pemetaan talenta unit kerja',
            'competency_category': 'TEKNIS',
            'competency_description': 'Manajemen Talenta ASN',
            'method': 'FORMAL',
            'pathway': 'E_LEARNING',
            'planned_timeframe': 'Triwulan II',
            'proposed_level': 'TEKNIS',
            'target_jp': 20,
        })
        self.assertEqual(item_res.status_code, 201)

        sub_res = self.client.post(f'/api/v1/corpu/idp/documents/{idp_id}/submit-supervisor/')
        self.assertEqual(sub_res.status_code, 200)
        self.assertEqual(sub_res.data['status'], 'SUBMITTED_TO_SUPERVISOR')

        # 3. Supervisor records Dialog Kinerja & approves
        self.client.force_authenticate(user=self.supervisor)
        sup_list = self.client.get('/api/v1/corpu/idp/supervisor/subordinates/')
        self.assertEqual(sup_list.status_code, 200)
        self.assertEqual(len(sup_list.data['idps']), 1)

        dlg_res = self.client.post(f'/api/v1/corpu/idp/supervisor/{idp_id}/dialog/', {
            'supervisor_notes': 'Sepakat fokus pada Manajemen Talenta.',
            'agreed_summary': 'Disetujui untuk E-Learning 20 JP.',
        })
        self.assertEqual(dlg_res.status_code, 200)

        app_res = self.client.post(f'/api/v1/corpu/idp/supervisor/{idp_id}/approve/', {
            'skp_expectation_notes': 'Pelatihan Manajemen Talenta ASN 20 JP',
        })
        self.assertEqual(app_res.status_code, 200)
        self.assertEqual(app_res.data['status'], 'VERIFIED_SUPERVISOR')

        # 4. Kelompok Keahlian & CLO verify & approve
        self.client.force_authenticate(user=self.admin)
        # Guard: verify-expert-group harus ditolak (400) jika butir rencana belum terverifikasi
        eg_blocked = self.client.post(f'/api/v1/corpu/idp/verification/{idp_id}/verify-expert-group/')
        self.assertEqual(eg_blocked.status_code, 400)

        for it in IDPPlanItem.objects.filter(idp_id=idp_id):
            patch_res = self.client.patch(f'/api/v1/corpu/idp/verification/plan-item/{it.id}/', {'is_verified': True}, format='json')
            self.assertEqual(patch_res.status_code, 200)

        eg_res = self.client.post(f'/api/v1/corpu/idp/verification/{idp_id}/verify-expert-group/')
        self.assertEqual(eg_res.status_code, 200)
        self.assertEqual(eg_res.data['status'], 'VERIFIED_EXPERT_GROUP')

        clo_res = self.client.post(f'/api/v1/corpu/idp/verification/{idp_id}/approve-clo/')
        self.assertEqual(clo_res.status_code, 200)
        self.assertEqual(clo_res.data['status'], 'APPROVED_CLO')

        # 5. Employee activates SKP & submits Triwulan Evaluation & exports Excel
        self.client.force_authenticate(user=self.employee)
        skp_act = self.client.post(f'/api/v1/corpu/idp/documents/{idp_id}/skp-export/')
        self.assertEqual(skp_act.status_code, 200)
        self.assertEqual(skp_act.data['status'], 'ACTIVE_SKP')

        q_res = self.client.post('/api/v1/corpu/idp/quarterly-evaluations/', {
            'idp': idp_id,
            'quarter': 1,
            'plan_execution_alignment': 'Berjalan sesuai rencana',
            'performance_benefit_notes': 'Membantu penyusunan peta talenta biro',
        }, format='json')
        self.assertEqual(q_res.status_code, 200)

        exp_res = self.client.get(f'/api/v1/corpu/idp/documents/{idp_id}/skp-export/')
        self.assertEqual(exp_res.status_code, 200)
        self.assertIn('spreadsheetml', exp_res['Content-Type'])

        # 6. Verify workflow notifications were created
        self.assertTrue(Notification.objects.filter(user=self.supervisor, type='IDP_CORPU').exists())
        self.assertTrue(Notification.objects.filter(user=self.employee, type='IDP_CORPU').count() >= 2)

        # 7. Verify Certificate auto-sync signal updates IDPPlanItem realized_jp & is_completed
        course = Course.objects.create(title='Diklat Manajemen Talenta', total_jam_pelatihan=24, platform_status='Published')
        plan_item = IDPPlanItem.objects.filter(idp_id=idp_id).first()
        plan_item.linked_course = course
        plan_item.save()

        Certificate.objects.create(course=course, user=self.employee, is_valid=True, integrity_status='verified')
        plan_item.refresh_from_db()
        self.assertTrue(plan_item.is_completed)
        self.assertEqual(plan_item.realized_jp, 24)

        # 8. Verify non-admin CLO access + Kerangka 1 doc export + external evidence upload & verify
        clo_user = User.objects.create_user(
            username='clo_non_admin',
            email='clo@dpd.go.id',
            password='Password123!',
            full_name='Pejabat CLO',
            is_internal=True,
            user_type='INTERNAL',
            nip='197801012002011009',
        )
        CorpuRoleAssignment.objects.create(user=clo_user, role_type='CLO', is_active=True)

        self.client.force_authenticate(user=clo_user)
        look_res = self.client.get('/api/v1/corpu/lookup-options/')
        self.assertEqual(look_res.status_code, 200)
        self.assertIn('forum_topics', look_res.data)
        self.assertEqual(self.client.get(f'/api/v1/corpu/hcdp/periods/{hcdp_id}/workspace/').status_code, 200)
        doc_res = self.client.get(f'/api/v1/corpu/hcdp/periods/{hcdp_id}/kerangka-document/')
        self.assertEqual(doc_res.status_code, 200)
        self.assertIn('msword', doc_res['Content-Type'])
        self.assertEqual(self.client.get('/api/v1/corpu/idp/verification/rekap/').status_code, 200)

        # Employee uploads external evidence & CLO verifies it
        self.client.force_authenticate(user=self.employee)
        ext_item = IDPPlanItem.objects.create(
            idp_id=idp_id,
            learning_goal='Seminar Nasional',
            learning_output='Sertifikat',
            competency_description='Kebijakan Publik',
            method='FORMAL',
            pathway='SEMINAR_KONFERENSI',
            planned_timeframe='Triwulan III',
            target_jp=6,
        )
        up_res = self.client.post(f'/api/v1/corpu/idp/plan-items/{ext_item.id}/upload-evidence/', {
            'evidence_url': 'https://example.dpd.go.id/cert/123',
        })
        self.assertEqual(up_res.status_code, 200)

        self.client.force_authenticate(user=clo_user)
        ver_res = self.client.post(f'/api/v1/corpu/idp/verification/plan-item/{ext_item.id}/verify-evidence/', {
            'evidence_verified': True,
            'realized_jp': 6,
        }, format='json')
        self.assertEqual(ver_res.status_code, 200)
        self.assertTrue(ver_res.data['evidence_verified'])
        self.assertEqual(ver_res.data['realized_jp'], 6)

        # 9. Verify Executive Analytics & Corpu Audit Trail + IKK + Kirkpatrick + Reentry + RAP
        self.assertTrue(ActivityLog.objects.filter(activity_type='corpu_governance').exists())

        # Supervisor records Triwulan 1 evaluation with Kirkpatrick L3 & L4 + checks live summary
        self.client.force_authenticate(user=self.supervisor)
        sup_list_res = self.client.get('/api/v1/corpu/idp/supervisor/subordinates/')
        self.assertEqual(sup_list_res.status_code, 200)
        self.assertIn('summary', sup_list_res.data)
        self.assertGreaterEqual(sup_list_res.data['summary']['total_subordinates'], 1)
        self.assertIn('live_jp', sup_list_res.data['subordinates'][0])
        tri_res = self.client.post('/api/v1/corpu/idp/quarterly-evaluations/', {
            'idp': idp_id,
            'quarter': 1,
            'plan_execution_alignment': 'Sesuai rencana Triwulan I',
            'performance_benefit_notes': 'Peningkatan kualitas telaahan SDM',
            'supervisor_feedback': 'Pertahankan penerapan di tim',
            'kirkpatrick_l3_behavior_score': 4,
            'kirkpatrick_l3_notes': 'Konsisten menerapkan standar baru',
            'kirkpatrick_l4_impact_score': 5,
            'kirkpatrick_l4_notes': 'Mempercepat penyelesaian target IKU unit',
        }, format='json')
        self.assertEqual(tri_res.status_code, 200)
        self.assertEqual(tri_res.data['kirkpatrick_l3_behavior_score'], 4)
        self.assertEqual(tri_res.data['kirkpatrick_l4_impact_score'], 5)

        # Employee cannot edit Triwulan 1 after supervisor L3/L4 evaluation (400 integrity lock)
        self.client.force_authenticate(user=self.employee)
        emp_tri_locked = self.client.post('/api/v1/corpu/idp/quarterly-evaluations/', {
            'idp': idp_id,
            'quarter': 1,
            'plan_execution_alignment': 'Telah diselesaikan sesuai jadwal',
            'performance_benefit_notes': 'Mendukung laporan talenta',
        }, format='json')
        self.assertEqual(emp_tri_locked.status_code, 400)

        # Employee can submit Triwulan 2 cleanly
        emp_tri_q2 = self.client.post('/api/v1/corpu/idp/quarterly-evaluations/', {
            'idp': idp_id,
            'quarter': 2,
            'plan_execution_alignment': 'Berjalan sesuai jadwal Triwulan 2',
            'performance_benefit_notes': 'Mendukung laporan talenta triwulan 2',
        }, format='json')
        self.assertEqual(emp_tri_q2.status_code, 200)

        # CLO creates HCDP evaluation (Kirkpatrick L1-L4) & Re-entry Plan & checks RAP + Executive Export
        self.client.force_authenticate(user=clo_user)
        hcdp_eval_res = self.client.post('/api/v1/corpu/hcdp/evaluations/', {
            'hcdp_program': prog_res.data['id'],
            'evaluation_year': 2026,
            'realized_participants': 12,
            'realized_budget': 25000000,
            'kirkpatrick_l1_score': '4.50',
            'kirkpatrick_l2_score': '88.5',
            'kirkpatrick_l3_behavior_score': 4,
            'kirkpatrick_l4_result_score': 4,
        }, format='json')
        self.assertEqual(hcdp_eval_res.status_code, 201)

        reentry_res = self.client.post('/api/v1/corpu/hcdp/reentry-plans/', {
            'hcdp_period': hcdp_id,
            'user': self.employee.id,
            'program_type': 'TUGAS_BELAJAR_S2',
            'institution_and_major': 'UI - Kebijakan Publik',
            'completion_year': 2026,
            'target_placement_unit': self.unit.id,
            'dissemination_type': 'NARASUMBER_INTERNAL',
            'dissemination_topic': 'Transformasi Kebijakan Talenta ASN',
        }, format='json')
        self.assertEqual(reentry_res.status_code, 201)

        rap_res = self.client.get('/api/v1/corpu/rap/unit-summary/?year=2026')
        self.assertEqual(rap_res.status_code, 200)
        self.assertTrue(len(rap_res.data['units_summary']) >= 1)
        rap_xlsx = self.client.get('/api/v1/corpu/rap/unit-summary/?year=2026&export=xlsx')
        self.assertEqual(rap_xlsx.status_code, 200)
        self.assertIn('spreadsheetml', rap_xlsx['Content-Type'])

        exec_res = self.client.get('/api/v1/corpu/executive-analytics/?year=2026')
        self.assertEqual(exec_res.status_code, 200)
        self.assertIn('jp_compliance', exec_res.data)
        self.assertIn('ikk_summary', exec_res.data)
        self.assertIn('kirkpatrick_summary', exec_res.data)
        self.assertIn('reentry_summary', exec_res.data)
        self.assertEqual(exec_res.data['reentry_summary']['total'], 1)
        self.assertIn('audit_logs', exec_res.data)
        self.assertTrue(len(exec_res.data['audit_logs']) >= 1)

        exec_xlsx = self.client.get('/api/v1/corpu/executive-analytics/?year=2026&export=xlsx')
        self.assertEqual(exec_xlsx.status_code, 200)
        self.assertIn('spreadsheetml', exec_xlsx['Content-Type'])

        # 10. Verify IDP & Quarterly Reminder dispatch + deduplication
        unstarted = User.objects.create_user(
            username='pegawai_belum_idp',
            email='belum@dpd.go.id',
            password='Password123!',
            full_name='Pegawai Belum IDP',
            is_internal=True,
            user_type='INTERNAL',
            nip='199601012022011008',
        )
        rem_res = self.client.post('/api/v1/corpu/idp/periods/send-reminders/', {
            'year': 2026,
            'quarter': 3,
            'mode': 'all',
        }, format='json')
        self.assertEqual(rem_res.status_code, 200)
        self.assertGreaterEqual(rem_res.data['submission_reminded'], 1)
        self.assertGreaterEqual(rem_res.data['quarterly_employee_reminded'], 1)
        self.assertTrue(Notification.objects.filter(user=unstarted, type='IDP_CORPU').exists())

        # Immediate second run should skip recently notified users
        rem_res_2 = self.client.post('/api/v1/corpu/idp/periods/send-reminders/', {
            'year': 2026,
            'quarter': 2,
            'mode': 'all',
        }, format='json')
        self.assertEqual(rem_res_2.status_code, 200)
        self.assertEqual(rem_res_2.data['submission_reminded'], 0)
        self.assertGreaterEqual(rem_res_2.data['skipped_recent'], 1)
