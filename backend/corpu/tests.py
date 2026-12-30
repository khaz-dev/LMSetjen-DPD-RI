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

    def test_se_lan_9_2025_uat_pegawai_atasan_pksdm_flow(self):
        """UAT End-to-End: Gap Kursus -> IDP RPL MOOC Pegawai -> Atasan -> PKSDM/CLO -> Monitoring & Ekspor SE LAN 9/2025 -> Reminder."""
        from corpu.models import HCDPCompetencyNeed, HCDPLearningProgram, StrategicMandate
        from corpu.reminders import dispatch_idp_reminders

        # 1. Setup Kamus Generik SE LAN 9/2025 + HCDP (GEN-ENV-01 tanpa kursus agar masuk Gap Kursus)
        comp_env = CompetencyDictionary.objects.create(
            code='GEN-ENV-01',
            name='Praktik Ramah Lingkungan (Green Practices)',
            category='GENERIC',
            min_level=1,
            max_level=4,
            is_active=True,
        )
        comp_akr = CompetencyDictionary.objects.create(
            code='GEN-AKR-01',
            name='Anti Korupsi dan Penguatan Integritas',
            category='GENERIC',
            min_level=2,
            max_level=5,
            is_active=True,
        )
        hcdp = HCDPPeriod.objects.create(start_year=2025, end_year=2029, title='HCDP UAT SE LAN')
        idp_period = IDPPeriod.objects.create(year=2026, title='IDP UAT 2026', hcdp_period=hcdp, is_active=True)
        mandate = StrategicMandate.objects.create(
            hcdp_period=hcdp,
            mandate_title='Tata Kelola & Akselerasi SE LAN 9/2025',
            scope='KEDUANYA',
            responsible_unit=self.unit,
        )
        need_env = HCDPCompetencyNeed.objects.create(
            mandate=mandate,
            competency=comp_env,
            competency_name='Praktik Ramah Lingkungan (SE LAN 9/2025)',
            competency_type='GENERIC',
            target_participants='Seluruh ASN',
        )
        HCDPLearningProgram.objects.create(
            competency_need=need_env,
            learning_objective='Green Office & Paperless',
            target_participants='Seluruh ASN',
            method='FORMAL',
            pathway='E_LEARNING',
            execution_level='STRATEGIS',
            yearly_targets={'2026': 50},
        )

        # Verify GEN-ENV-01 appears in course-gaps backlog
        self.client.force_authenticate(user=self.admin)
        gaps_res = self.client.get('/api/v1/corpu/course-gaps/')
        self.assertEqual(gaps_res.status_code, 200)
        self.assertTrue(
            any('Praktik Ramah Lingkungan' in (it.get('title') or '') for it in gaps_res.data.get('items', [])),
            'GEN-ENV-01 harus muncul di Backlog Gap Kursus saat belum ada kursus LMS.',
        )

        # 2. Pegawai membuat IDP dengan item RPL MOOC ACLC KPK (GEN-AKR-01) & mengajukan ke Atasan
        self.client.force_authenticate(user=self.employee)
        idp_res = self.client.post('/api/v1/corpu/idp/documents/', {'period': idp_period.id}, format='json')
        self.assertEqual(idp_res.status_code, 201)
        idp_id = idp_res.data['id']

        item_res = self.client.post('/api/v1/corpu/idp/plan-items/', {
            'idp': idp_id,
            'relevance_code': '1.2',
            'competency': comp_akr.id,
            'competency_category': 'GENERIC',
            'competency_description': 'Anti Korupsi & Integritas (ACLC KPK)',
            'learning_goal': 'Menyelesaikan MOOC ACLC KPK untuk pemenuhan target 50% SE LAN 9/2025',
            'learning_output': 'Sertifikat MOOC Nasional (Pengakuan RPL)',
            'method': 'FORMAL',
            'pathway': 'RPL',
            'learning_source': 'KPK RI — ACLC',
            'planned_timeframe': 'Triwulan II',
            'target_jp': 4,
        }, format='json')
        self.assertEqual(item_res.status_code, 201)
        item_id = item_res.data['id']

        # Tambahkan item pendukung 16 JP agar memenuhi syarat minimal 20 JP/tahun sebelum diajukan
        item_res_2 = self.client.post('/api/v1/corpu/idp/plan-items/', {
            'idp': idp_id,
            'relevance_code': '1.1',
            'competency_description': 'Penguatan Tata Kelola Kesekretariatan Parlemen',
            'learning_goal': 'Pemenuhan 20 JP/tahun sesuai standar',
            'learning_output': 'Laporan Implementasi',
            'method': 'EXPERIENTIAL',
            'pathway': 'BIMBINGAN_TEMPAT_KERJA',
            'planned_timeframe': 'Triwulan III',
            'target_jp': 16,
        }, format='json')
        self.assertEqual(item_res_2.status_code, 201)

        sub_res = self.client.post(f'/api/v1/corpu/idp/documents/{idp_id}/submit-supervisor/')
        self.assertEqual(sub_res.status_code, 200)

        # 3. Atasan Langsung melakukan Dialog Kinerja & menyetujui IDP
        self.client.force_authenticate(user=self.supervisor)
        dlg_res = self.client.post(f'/api/v1/corpu/idp/supervisor/{idp_id}/dialog/', {
            'supervisor_notes': 'Sepakat fokus pada prioritas SE LAN 9/2025.',
            'agreed_summary': 'Disetujui untuk RPL MOOC ACLC KPK & Tata Kelola.',
        })
        self.assertEqual(dlg_res.status_code, 200)
        sup_res = self.client.post(f'/api/v1/corpu/idp/supervisor/{idp_id}/approve/', {
            'skp_expectation_notes': 'Disetujui sesuai prioritas SE LAN 9/2025',
        })
        self.assertEqual(sup_res.status_code, 200)
        self.assertEqual(sup_res.data['status'], 'VERIFIED_SUPERVISOR')

        # 4. Kelompok Keahlian & PKSDM/CLO mengesahkan IDP, Pegawai mengaktifkan SKP, unggah bukti RPL, PKSDM verifikasi
        clo_user = User.objects.create_user(
            username='clo_uat',
            email='clo_uat@dpd.go.id',
            password='Password123!',
            full_name='CLO UAT',
            is_internal=True,
            user_type='INTERNAL',
            nip='197901012003011005',
        )
        CorpuRoleAssignment.objects.create(user=clo_user, role_type='CLO', is_active=True)
        self.client.force_authenticate(user=self.admin)
        for it in IDPPlanItem.objects.filter(idp_id=idp_id):
            self.assertEqual(
                self.client.patch(f'/api/v1/corpu/idp/verification/plan-item/{it.id}/', {'is_verified': True}, format='json').status_code,
                200,
            )
        self.assertEqual(self.client.post(f'/api/v1/corpu/idp/verification/{idp_id}/verify-expert-group/').status_code, 200)
        self.client.force_authenticate(user=clo_user)
        clo_res = self.client.post(f'/api/v1/corpu/idp/verification/{idp_id}/approve-clo/')
        self.assertEqual(clo_res.status_code, 200)
        self.assertEqual(clo_res.data['status'], 'APPROVED_CLO')

        self.client.force_authenticate(user=self.employee)
        skp_res = self.client.post(f'/api/v1/corpu/idp/documents/{idp_id}/skp-export/')
        self.assertEqual(skp_res.status_code, 200)
        up_res = self.client.post(f'/api/v1/corpu/idp/plan-items/{item_id}/upload-evidence/', {
            'evidence_url': 'https://aclc.kpk.go.id/cert/uat-001',
        })
        self.assertEqual(up_res.status_code, 200)

        self.client.force_authenticate(user=clo_user)
        ver_res = self.client.post(f'/api/v1/corpu/idp/verification/plan-item/{item_id}/verify-evidence/', {
            'evidence_verified': True,
            'realized_jp': 4,
        }, format='json')
        self.assertEqual(ver_res.status_code, 200)

        # 5. Verifikasi Dashboard Monitoring HCDP (SE LAN 9/2025 + Unit Breakdown + Ekspor Excel)
        ws_res = self.client.get(f'/api/v1/corpu/hcdp/periods/{hcdp.id}/workspace/')
        self.assertEqual(ws_res.status_code, 200)
        mon = ws_res.data['se_lan_9_2025_monitoring']
        akr_item = next(x for x in mon['items'] if x['key'] == 'ANTI_KORUPSI')
        self.assertEqual(akr_item['realized_asn_count'], 1)
        self.assertEqual(akr_item['rpl_realized_asn_count'], 1)
        self.assertTrue(any(u['unit_name'] == self.unit.name and u['realized_asn_count'] == 1 for u in akr_item['unit_breakdown']))

        exp_se = self.client.get(f'/api/v1/corpu/hcdp/periods/{hcdp.id}/export-se-lan-9-2025/')
        self.assertEqual(exp_se.status_code, 200)
        self.assertIn('spreadsheetml', exp_se['Content-Type'])

        # 6. Verifikasi Pengingat SE LAN 9/2025 terkirim ke ASN yang belum merencanakan
        rem = dispatch_idp_reminders(year=2026, mode='se_lan_9_2025')
        self.assertGreaterEqual(rem['se_lan_reminded'], 1)
        self.assertTrue(Notification.objects.filter(user=self.supervisor, title__icontains='SE LAN 9/2025').exists())

        # 7. Verifikasi Signal Auto-Link & Auto-Resolve Feedback saat Kursus Baru Dipublikasikan (Draft -> Published)
        from api.models import Feedback
        fb_req = Feedback.objects.create(
            user=self.employee,
            feedback_type='course_request',
            title='Praktik Ramah Lingkungan & Green Office',
            description='Mohon disediakan kursus Green Office untuk memenuhi SE LAN 9/2025',
            status='open',
        )
        green_prog = HCDPLearningProgram.objects.filter(competency_need__competency__code='GEN-ENV-01').first()
        self.assertIsNone(green_prog.linked_course)
        green_course = Course.objects.create(
            title='Praktik Ramah Lingkungan & Green Office',
            platform_status='Draft',
            total_jam_pelatihan=4,
        )
        green_prog.refresh_from_db()
        self.assertIsNone(green_prog.linked_course)
        green_course.platform_status = 'Published'
        green_course.save()
        green_prog.refresh_from_db()
        fb_req.refresh_from_db()
        self.assertEqual(green_prog.linked_course_id, green_course.id)
        self.assertEqual(fb_req.status, 'resolved')
        self.assertEqual(fb_req.related_course_id, green_course.id)

    def test_master_rumpun_crud_cascade_rename_and_bulk_reassign(self):
        """Uji CRUD Master Rumpun, Cascade Rename ke SKJ & KK, proteksi hapus, dan Bulk Reassign jabatan."""
        from corpu.models import JobCompetencyStandard, JobRumpun

        self.client.force_authenticate(user=self.admin)

        # 1. List rumpuns (auto-seed 7 official rumpuns)
        list_res = self.client.get('/api/v1/corpu/master/rumpuns/')
        self.assertEqual(list_res.status_code, 200)
        self.assertGreaterEqual(len(list_res.data), 7)

        # 2. Create custom rumpun RMP-08
        create_res = self.client.post('/api/v1/corpu/master/rumpuns/', {
            'code': 'RMP-08',
            'name': 'Rumpun 8 — Pengadaan & Kontrak',
            'description': 'Rumpun khusus PBJ',
            'display_order': 8,
            'is_active': True,
        }, format='json')
        self.assertEqual(create_res.status_code, 201)
        rmp_id = create_res.data['id']

        # Create 2 jobs + 1 KK assignment under RMP-08
        j1 = JobCompetencyStandard.objects.create(job_title='Pengelola Pengadaan Pertama', job_group='Rumpun 8 — Pengadaan & Kontrak')
        j2 = JobCompetencyStandard.objects.create(job_title='Pengelola Pengadaan Muda', job_group='Rumpun 8 — Pengadaan & Kontrak')
        kk = CorpuRoleAssignment.objects.create(
            user=self.supervisor,
            role_type='KELOMPOK_KEAHLIAN',
            expertise_field='Rumpun 8 — Pengadaan & Kontrak',
            is_active=True,
        )

        # 3. Cascade Rename RMP-08
        new_name = 'Rumpun 8 — Pengadaan Barang/Jasa'
        patch_res = self.client.patch(f'/api/v1/corpu/master/rumpuns/{rmp_id}/', {'name': new_name}, format='json')
        self.assertEqual(patch_res.status_code, 200)
        self.assertEqual(patch_res.data['cascade_updated_jobs'], 2)
        self.assertEqual(patch_res.data['cascade_updated_roles'], 1)
        j1.refresh_from_db()
        j2.refresh_from_db()
        kk.refresh_from_db()
        self.assertEqual(j1.job_group, new_name)
        self.assertEqual(j2.job_group, new_name)
        self.assertEqual(kk.expertise_field, new_name)

        # 4. Delete protection while in use
        del_blocked = self.client.delete(f'/api/v1/corpu/master/rumpuns/{rmp_id}/')
        self.assertEqual(del_blocked.status_code, 400)

        # 5. Bulk Reassign jobs to Rumpun 6
        target_rumpun = 'Rumpun 6 — Perencanaan, Anggaran, PBJ, & Pengawasan (T.06)'
        bulk_res = self.client.post('/api/v1/corpu/master/job-standards/bulk-reassign/', {
            'job_ids': [j1.id, j2.id],
            'job_group': target_rumpun,
        }, format='json')
        self.assertEqual(bulk_res.status_code, 200)
        self.assertEqual(bulk_res.data['updated_count'], 2)
        j1.refresh_from_db()
        j2.refresh_from_db()
        self.assertEqual(j1.job_group, target_rumpun)
        self.assertEqual(j2.job_group, target_rumpun)

        # 6. Import template, Import CSV/Excel, & Export Excel Master Jabatan SKJ
        from django.core.files.uploadedfile import SimpleUploadedFile

        tpl_res = self.client.get('/api/v1/corpu/master/job-standards/import-template/')
        self.assertEqual(tpl_res.status_code, 200)
        self.assertIn('spreadsheetml', tpl_res['Content-Type'])

        csv_bytes = (
            'job_title,job_group,job_code,summary,source_regulation,is_active\n'
            'Analis Anggaran Ahli Muda,"Rumpun 6 — Perencanaan, Anggaran, PBJ, & Pengawasan (T.06)",JF-AA-02,Menyusun telaahan anggaran,Persesjen DPD RI No. 5 Tahun 2023,YA\n'
        ).encode('utf-8')
        imp_res = self.client.post(
            '/api/v1/corpu/master/job-standards/import-file/',
            {'file': SimpleUploadedFile('skj_import.csv', csv_bytes, content_type='text/csv')},
        )
        self.assertEqual(imp_res.status_code, 200)
        self.assertEqual(imp_res.data['created'], 1)

        exp_res = self.client.get('/api/v1/corpu/master/job-standards/export-excel/')
        self.assertEqual(exp_res.status_code, 200)
        self.assertIn('spreadsheetml', exp_res['Content-Type'])

        # 7. Sinkronisasi Jabatan Baru SIMANTAP & Impor/Ekspor 2-Sheet 15 Indikator SKJ
        import io
        import openpyxl
        from userauths.models import Position

        Position.objects.create(name='Analis Hukum Ahli Pertama', external_id='pos-sim-1')
        unmap_res = self.client.get('/api/v1/corpu/master/job-standards/unmapped-simantap/')
        self.assertEqual(unmap_res.status_code, 200)
        self.assertTrue(any(it['job_title'] == 'Analis Hukum Ahli Pertama' for it in unmap_res.data['items']))

        sync_res = self.client.post('/api/v1/corpu/master/job-standards/sync-from-simantap/', {}, format='json')
        self.assertEqual(sync_res.status_code, 200)
        self.assertGreaterEqual(sync_res.data['created_count'], 1)
        synced_job = JobCompetencyStandard.objects.get(job_title='Analis Hukum Ahli Pertama')
        self.assertEqual(len(synced_job.competency_levels), 15)

        # Verify 2-sheet xlsx export & import
        wb_exp = openpyxl.load_workbook(io.BytesIO(exp_res.content))
        self.assertIn('Detail 15 Indikator SKJ', wb_exp.sheetnames)

        wb_in = openpyxl.Workbook()
        ws1 = wb_in.active
        ws1.title = 'Master Jabatan SKJ'
        ws1.append(['job_title', 'job_group', 'job_code', 'summary', 'source_regulation', 'is_active'])
        ws1.append(['Analis Hukum Ahli Pertama', 'Rumpun 3 — Perancangan & Layanan Hukum (T.03)', 'JF-AH-01', 'Analis hukum', 'Persesjen 5/2023', 'YA'])
        ws2 = wb_in.create_sheet(title='Detail 15 Indikator SKJ')
        ws2.append(['job_title', 'code', 'category', 'name', 'level'])
        ws2.append(['Analis Hukum Ahli Pertama', 'M.01', 'MANAJERIAL', 'Integritas', 4])
        ws2.append(['Analis Hukum Ahli Pertama', 'T.03', 'TEKNIS', 'Perancangan Peraturan & Layanan Hukum', 5])
        buf_in = io.BytesIO()
        wb_in.save(buf_in)
        imp2_res = self.client.post(
            '/api/v1/corpu/master/job-standards/import-file/',
            {'file': SimpleUploadedFile('skj_2sheet.xlsx', buf_in.getvalue(), content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')},
        )
        self.assertEqual(imp2_res.status_code, 200)
        self.assertEqual(imp2_res.data['indicators_updated_jobs'], 1)
        synced_job.refresh_from_db()
        self.assertEqual(len(synced_job.competency_levels), 2)
        self.assertEqual(synced_job.competency_levels[1]['level'], 5)
