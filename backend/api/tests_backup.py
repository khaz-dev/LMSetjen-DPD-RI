import os
import tempfile
import time
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

User = get_user_model()


class AdminBackupAPITests(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin_user = User.objects.create_user(
            username='admin_backup_test',
            email='admin_backup@dpd.go.id',
            password='TestPassword123!',
            is_staff=True,
            is_superuser=True,
        )
        self.regular_user = User.objects.create_user(
            username='student_backup_test',
            email='student_backup@dpd.go.id',
            password='TestPassword123!',
            is_staff=False,
            is_superuser=False,
        )
        self.temp_dir = tempfile.TemporaryDirectory()
        self.backup_dir = self.temp_dir.name

        # Create two DB backups and two app backups with distinct mtimes
        self.old_db = os.path.join(self.backup_dir, 'lmsdb_backup_20261201_100000.sql')
        self.new_db = os.path.join(self.backup_dir, 'lmsdb_backup_20261212_100000.sql')
        self.old_app = os.path.join(self.backup_dir, 'app_backup_20261201_100000.tar.gz')
        self.new_app = os.path.join(self.backup_dir, 'app_backup_20261212_100000.tar.gz')

        now = time.time()
        for idx, path in enumerate([self.old_db, self.old_app, self.new_db, self.new_app]):
            with open(path, 'wb') as f:
                f.write(b'-- backup content --\n')
            os.utime(path, (now - (100 - idx * 10), now - (100 - idx * 10)))

    def tearDown(self):
        self.temp_dir.cleanup()

    def test_non_admin_forbidden(self):
        self.client.force_authenticate(user=self.regular_user)
        with patch.dict(os.environ, {'BACKUP_DIR': self.backup_dir}):
            res = self.client.get('/api/v1/admin/backups/')
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_list_backups_and_latest_protection(self):
        self.client.force_authenticate(user=self.admin_user)
        with patch.dict(os.environ, {'BACKUP_DIR': self.backup_dir}):
            res = self.client.get('/api/v1/admin/backups/')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        data = res.json()
        self.assertEqual(data['summary']['total_count'], 4)
        self.assertEqual(data['summary']['database_count'], 2)
        self.assertEqual(data['summary']['application_count'], 2)

        by_name = {item['filename']: item for item in data['backups']}
        self.assertTrue(by_name['lmsdb_backup_20261212_100000.sql']['is_protected'])
        self.assertFalse(by_name['lmsdb_backup_20261201_100000.sql']['is_protected'])
        self.assertTrue(by_name['app_backup_20261212_100000.tar.gz']['is_protected'])
        self.assertFalse(by_name['app_backup_20261201_100000.tar.gz']['is_protected'])

    def test_delete_latest_blocked_and_old_allowed(self):
        self.client.force_authenticate(user=self.admin_user)
        with patch.dict(os.environ, {'BACKUP_DIR': self.backup_dir}):
            res_blocked = self.client.delete('/api/v1/admin/backups/lmsdb_backup_20261212_100000.sql/')
            self.assertEqual(res_blocked.status_code, status.HTTP_400_BAD_REQUEST)
            self.assertTrue(os.path.exists(self.new_db))

            res_ok = self.client.delete('/api/v1/admin/backups/lmsdb_backup_20261201_100000.sql/')
            self.assertEqual(res_ok.status_code, status.HTTP_200_OK)
            self.assertFalse(os.path.exists(self.old_db))

    def test_download_backup(self):
        self.client.force_authenticate(user=self.admin_user)
        with patch.dict(os.environ, {'BACKUP_DIR': self.backup_dir}):
            res_sql = self.client.get('/api/v1/admin/backups/lmsdb_backup_20261212_100000.sql/download/')
            res_tar = self.client.get('/api/v1/admin/backups/app_backup_20261212_100000.tar.gz/download/')
        self.assertEqual(res_sql.status_code, status.HTTP_200_OK)
        self.assertEqual(res_tar.status_code, status.HTTP_200_OK)
        content = b''.join(res_sql.streaming_content)
        _ = b''.join(res_tar.streaming_content)
        if getattr(res_sql, 'file_to_stream', None):
            res_sql.file_to_stream.close()
        if getattr(res_tar, 'file_to_stream', None):
            res_tar.file_to_stream.close()
        self.assertIn(b'-- backup content --', content)

    def test_invalid_filename_and_path_traversal_rejected(self):
        self.client.force_authenticate(user=self.admin_user)
        with patch.dict(os.environ, {'BACKUP_DIR': self.backup_dir}):
            res_bad_ext = self.client.delete('/api/v1/admin/backups/evil_file.txt/')
            res_traversal = self.client.get('/api/v1/admin/backups/..%2F..%2Fetc%2Fpasswd/download/')
        self.assertEqual(res_bad_ext.status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(res_traversal.status_code, status.HTTP_404_NOT_FOUND)

    def test_manual_application_backup_creation(self):
        self.client.force_authenticate(user=self.admin_user)
        with tempfile.TemporaryDirectory() as src_dir:
            with open(os.path.join(src_dir, 'README.md'), 'w', encoding='utf-8') as f:
                f.write('# LMS Test')
            os.makedirs(os.path.join(src_dir, 'node_modules'), exist_ok=True)
            with open(os.path.join(src_dir, 'node_modules', 'ignored.js'), 'w', encoding='utf-8') as f:
                f.write('ignored')

            with patch.dict(os.environ, {'BACKUP_DIR': self.backup_dir, 'PROJECT_SRC_DIR': src_dir}):
                res = self.client.post('/api/v1/admin/backups/', {'backup_type': 'application'}, format='json')
            self.assertEqual(res.status_code, status.HTTP_201_CREATED)
            created = res.json()['created']
            self.assertEqual(len(created), 1)
            self.assertTrue(created[0]['filename'].startswith('app_backup_'))
            self.assertTrue(created[0]['filename'].endswith('.tar.gz'))
            self.assertTrue(os.path.exists(os.path.join(self.backup_dir, created[0]['filename'])))

    def test_zero_byte_sql_unprotected_and_bulk_delete(self):
        self.client.force_authenticate(user=self.admin_user)
        empty_newest_sql = os.path.join(self.backup_dir, 'lmsdb_backup_20261213_000000.sql')
        with open(empty_newest_sql, 'wb'):
            pass
        future_t = time.time() + 100
        os.utime(empty_newest_sql, (future_t, future_t))

        with patch.dict(os.environ, {'BACKUP_DIR': self.backup_dir}):
            list_res = self.client.get('/api/v1/admin/backups/')
            by_name = {item['filename']: item for item in list_res.json()['backups']}
            self.assertFalse(by_name['lmsdb_backup_20261213_000000.sql']['is_valid'])
            self.assertFalse(by_name['lmsdb_backup_20261213_000000.sql']['is_protected'])
            self.assertTrue(by_name['lmsdb_backup_20261212_100000.sql']['is_protected'])

            # Bulk delete: 0-byte SQL + old app + protected new_db (should skip protected)
            bulk_res = self.client.post(
                '/api/v1/admin/backups/bulk-delete/',
                {
                    'filenames': [
                        'lmsdb_backup_20261213_000000.sql',
                        'app_backup_20261201_100000.tar.gz',
                        'lmsdb_backup_20261212_100000.sql',
                    ]
                },
                format='json',
            )
            self.assertEqual(bulk_res.status_code, status.HTTP_200_OK)
            body = bulk_res.json()
            self.assertIn('lmsdb_backup_20261213_000000.sql', body['deleted'])
            self.assertIn('app_backup_20261201_100000.tar.gz', body['deleted'])
            self.assertEqual(len(body['skipped']), 1)
            self.assertFalse(os.path.exists(empty_newest_sql))
            self.assertTrue(os.path.exists(self.new_db))

    def test_restore_database_creates_safety_snapshot_and_allows_revert(self):
        self.client.force_authenticate(user=self.admin_user)
        snapshot_name = 'lmsdb_backup_20261213_070000_pre_restore.sql'
        snapshot_path = os.path.join(self.backup_dir, snapshot_name)

        def fake_db_backup(bdir, ts, suffix=''):
            with open(snapshot_path, 'wb') as f:
                f.write(b'-- pre-restore snapshot --\n')
            return snapshot_name, None

        with patch.dict(os.environ, {'BACKUP_DIR': self.backup_dir}), \
             patch('api.views.backup_views._run_database_backup', side_effect=fake_db_backup), \
             patch('api.views.backup_views._run_database_restore', return_value=None):
            res = self.client.post('/api/v1/admin/backups/lmsdb_backup_20261201_100000.sql/restore/')
            self.assertEqual(res.status_code, status.HTTP_200_OK)
            data = res.json()
            self.assertEqual(data['safety_snapshot'], snapshot_name)
            self.assertEqual(data['restore_state']['pre_restore_snapshot'], snapshot_name)

            # Now revert back to the safety snapshot (latest state)
            revert_res = self.client.post(f'/api/v1/admin/backups/{snapshot_name}/restore/')
            self.assertEqual(revert_res.status_code, status.HTTP_200_OK)
            self.assertIsNone(revert_res.json()['restore_state'])
