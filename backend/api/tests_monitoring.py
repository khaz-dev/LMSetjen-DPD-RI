import io
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase
from rest_framework.test import APIClient

from api import models as api_models
from userauths.models import Profile, User


class MonitoringAndNudgeTests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create(
            username="admin_test",
            email="admin_test@dpd.go.id",
            full_name="Admin Test",
            is_admin=True,
            is_staff=True,
            is_active=True,
            role="admin",
            user_type="INTERNAL",
        )
        self.teacher_user = User.objects.create(
            username="teacher_test",
            email="teacher_test@dpd.go.id",
            full_name="Teacher Test",
            is_active=True,
            role="teacher",
            user_type="INTERNAL",
        )
        self.teacher = api_models.Teacher.objects.create(
            user=self.teacher_user,
            full_name="Teacher Test",
        )
        self.category = api_models.Category.objects.create(title="Kompetensi ASN")
        self.course = api_models.Course.objects.create(
            course_id="999001",
            title="Pelatihan Uji Monitoring",
            teacher=self.teacher,
            category=self.category,
            platform_status="Published",
            teacher_course_status="Published",
        )

        self.internal_enrolled = User.objects.create(
            username="pegawai_1",
            email="pegawai1@dpd.go.id",
            full_name="Pegawai Satu",
            nip="199001012020011001",
            is_active=True,
            user_type="INTERNAL",
        )
        Profile.objects.update_or_create(
            user=self.internal_enrolled,
            defaults={
                "full_name": "Pegawai Satu",
                "user_type": "INTERNAL",
                "unor_nama": "Bagian SDM",
                "unor_induk_nama": "Biro OKK",
                "phone": "081234567890",
            },
        )
        api_models.EnrolledCourse.objects.create(
            user=self.internal_enrolled,
            course=self.course,
            teacher=self.teacher,
            enrollment_id="ENR999001",
        )

        self.internal_not_enrolled = User.objects.create(
            username="pegawai_2",
            email="pegawai2@dpd.go.id",
            full_name="Pegawai Dua",
            nip="199102022020012002",
            is_active=True,
            user_type="INTERNAL",
        )
        Profile.objects.update_or_create(
            user=self.internal_not_enrolled,
            defaults={
                "full_name": "Pegawai Dua",
                "user_type": "INTERNAL",
                "unor_nama": "Bagian Keuangan",
                "unor_induk_nama": "Biro Perencanaan",
            },
        )

    def test_evaluation_leaderboard_includes_non_enrolled_internal_and_phone(self):
        res = self.client.get(f"/api/v1/student/course-leaderboard/{self.course.course_id}/?mode=evaluation")
        self.assertEqual(res.status_code, 200)
        entries = res.data.get("leaderboard", [])
        by_uid = {e["user_id"]: e for e in entries}

        self.assertIn(self.internal_enrolled.id, by_uid)
        self.assertIn(self.internal_not_enrolled.id, by_uid)
        self.assertTrue(by_uid[self.internal_enrolled.id]["completion_stats"]["is_enrolled"])
        self.assertFalse(by_uid[self.internal_not_enrolled.id]["completion_stats"]["is_enrolled"])
        self.assertEqual(by_uid[self.internal_enrolled.id]["employee_info"]["phone"], "081234567890")

    def test_send_nudge_and_24h_cooldown(self):
        self.client.force_authenticate(user=self.admin)
        url = f"/api/v1/teacher/course/{self.course.course_id}/send-nudge/"
        payload = {"user_ids": [self.internal_enrolled.id, self.internal_not_enrolled.id]}

        res1 = self.client.post(url, payload, format="json")
        self.assertEqual(res1.status_code, 200)
        self.assertEqual(res1.data["sent_count"], 2)
        self.assertEqual(res1.data["skipped_cooldown_count"], 0)

        res2 = self.client.post(url, payload, format="json")
        self.assertEqual(res2.status_code, 200)
        self.assertEqual(res2.data["sent_count"], 0)
        self.assertEqual(res2.data["skipped_cooldown_count"], 2)

    def test_bulk_import_phone_csv_by_nip(self):
        self.client.force_authenticate(user=self.admin)
        csv_bytes = b"NIP,No_HP\n199102022020012002,81399887766\n"
        uploaded = SimpleUploadedFile("phones.csv", csv_bytes, content_type="text/csv")

        res = self.client.post(
            "/api/v1/admin/user-import-phones/",
            {"file": uploaded},
            format="multipart",
        )
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.data["updated_count"], 1)

        self.internal_not_enrolled.profile.refresh_from_db()
        self.assertEqual(self.internal_not_enrolled.profile.phone, "081399887766")
