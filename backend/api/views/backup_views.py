import json
import os
import re
import shutil
import subprocess
import tarfile
from datetime import datetime

from django.conf import settings
from django.http import FileResponse
from django.utils import timezone
from rest_framework import generics, status
from rest_framework.permissions import IsAdminUser, IsAuthenticated
from rest_framework.response import Response
from rest_framework_simplejwt.authentication import JWTAuthentication


DB_BACKUP_PATTERN = re.compile(r'^lmsdb_backup_[A-Za-z0-9_-]+\.sql$')
APP_BACKUP_PATTERN = re.compile(r'^app_backup_[A-Za-z0-9_-]+\.tar\.gz$')
TIMESTAMP_IN_NAME_PATTERN = re.compile(r'_(\d{8}_\d{6})')
RESTORE_STATE_FILENAME = '.restore_state.json'

EXCLUDED_APP_DIRS = {
    '.git',
    'backups',
    'node_modules',
    'venv',
    '__pycache__',
    'staticfiles',
}


def _verify_admin(user):
    return (
        getattr(user, 'is_admin', False)
        or getattr(user, 'current_role', None) == 'admin'
        or getattr(user, 'role', None) == 'admin'
        or (hasattr(user, 'has_admin_role') and user.has_admin_role())
        or getattr(user, 'is_superuser', False)
        or getattr(user, 'is_staff', False)
    )


def _get_backup_dir():
    env_dir = os.environ.get('BACKUP_DIR')
    if env_dir:
        backup_dir = env_dir
    elif os.path.isdir('/app/host_backups'):
        backup_dir = '/app/host_backups'
    else:
        backup_dir = os.path.join(os.path.dirname(str(settings.BASE_DIR)), 'backups')
    os.makedirs(backup_dir, exist_ok=True)
    return backup_dir


def _get_project_src_dir():
    env_dir = os.environ.get('PROJECT_SRC_DIR')
    if env_dir and os.path.isdir(env_dir):
        return env_dir
    if os.path.isdir('/app/project_src'):
        return '/app/project_src'
    return os.path.dirname(str(settings.BASE_DIR))


def _format_size(num_bytes):
    size = float(num_bytes)
    for unit in ('B', 'KB', 'MB', 'GB', 'TB'):
        if size < 1024.0 or unit == 'TB':
            if unit == 'B':
                return f'{int(size)} B'
            return f'{size:.2f} {unit}'
        size /= 1024.0
    return f'{num_bytes} B'


def _classify_backup_file(filename):
    if not filename or os.path.basename(filename) != filename:
        return None
    if DB_BACKUP_PATTERN.match(filename):
        return 'database'
    if APP_BACKUP_PATTERN.match(filename):
        return 'application'
    return None


def _resolve_safe_backup_path(backup_dir, filename):
    backup_type = _classify_backup_file(filename)
    if not backup_type:
        return None, None
    real_dir = os.path.realpath(backup_dir)
    target_path = os.path.realpath(os.path.join(real_dir, filename))
    if not target_path.startswith(real_dir + os.sep):
        return None, None
    return target_path, backup_type


def _parse_created_at(filename, mtime):
    match = TIMESTAMP_IN_NAME_PATTERN.search(filename)
    if match:
        try:
            naive_dt = datetime.strptime(match.group(1), '%Y%m%d_%H%M%S')
            aware_dt = timezone.make_aware(naive_dt, timezone.get_current_timezone())
            return aware_dt.isoformat()
        except Exception:
            pass
    return datetime.fromtimestamp(mtime, tz=timezone.get_current_timezone()).isoformat()


def _scan_backups(backup_dir):
    items = []
    if not os.path.isdir(backup_dir):
        return items

    for entry in os.scandir(backup_dir):
        if not entry.is_file():
            continue
        backup_type = _classify_backup_file(entry.name)
        if not backup_type:
            continue
        stat_info = entry.stat()
        size_bytes = stat_info.st_size
        items.append({
            'filename': entry.name,
            'type': backup_type,
            'size_bytes': size_bytes,
            'size_human': _format_size(size_bytes),
            'created_at': _parse_created_at(entry.name, stat_info.st_mtime),
            'mtime': stat_info.st_mtime,
            'is_valid': size_bytes > 0,
            'is_safety_snapshot': '_pre_restore' in entry.name,
            'is_latest': False,
            'is_protected': False,
        })

    items.sort(key=lambda x: (x['mtime'], x['filename']), reverse=True)

    # Only protect the newest non-empty (valid) backup of each type so 0 B corrupt files can always be deleted
    latest_seen = {'database': False, 'application': False}
    for item in items:
        if not item['is_valid']:
            continue
        b_type = item['type']
        if not latest_seen[b_type]:
            latest_seen[b_type] = True
            item['is_latest'] = True
            item['is_protected'] = True

    return items


def _read_restore_state(backup_dir):
    state_path = os.path.join(backup_dir, RESTORE_STATE_FILENAME)
    if not os.path.isfile(state_path):
        return None
    try:
        with open(state_path, 'r', encoding='utf-8') as f:
            data = json.load(f)
        snap = data.get('pre_restore_snapshot')
        if not snap or not os.path.isfile(os.path.join(backup_dir, snap)):
            return None
        return data
    except Exception:
        return None


def _write_restore_state(backup_dir, state_data):
    state_path = os.path.join(backup_dir, RESTORE_STATE_FILENAME)
    if state_data is None:
        if os.path.isfile(state_path):
            os.remove(state_path)
        return
    with open(state_path, 'w', encoding='utf-8') as f:
        json.dump(state_data, f)


def _unique_backup_paths(backup_dir, prefix, timestamp, ext, suffix=''):
    filename = f'{prefix}_{timestamp}{suffix}{ext}'
    target_path = os.path.join(backup_dir, filename)
    counter = 2
    while os.path.exists(target_path):
        filename = f'{prefix}_{timestamp}{suffix}_{counter}{ext}'
        target_path = os.path.join(backup_dir, filename)
        counter += 1
    tmp_path = os.path.join(backup_dir, f'.{filename}.tmp')
    return filename, target_path, tmp_path


def _get_pg_env_and_conn():
    db_cfg = settings.DATABASES.get('default', {})
    engine = db_cfg.get('ENGINE', '')
    if 'postgresql' not in engine:
        return None, None, f'Database engine saat ini ({engine}) bukan PostgreSQL.'

    env = os.environ.copy()
    db_password = db_cfg.get('PASSWORD', '')
    if db_password:
        env['PGPASSWORD'] = str(db_password)

    conn = {
        'name': str(db_cfg.get('NAME') or ''),
        'user': str(db_cfg.get('USER') or ''),
        'host': str(db_cfg.get('HOST') or 'localhost'),
        'port': str(db_cfg.get('PORT') or '5432'),
    }
    return env, conn, None


def _run_database_backup(backup_dir, timestamp, suffix=''):
    pg_dump_bin = shutil.which('pg_dump')
    if not pg_dump_bin:
        return None, 'pg_dump tidak tersedia di environment server.'

    env, conn, cfg_err = _get_pg_env_and_conn()
    if cfg_err:
        return None, cfg_err

    filename, target_path, tmp_path = _unique_backup_paths(
        backup_dir, 'lmsdb_backup', timestamp, '.sql', suffix=suffix
    )

    cmd = [
        pg_dump_bin,
        '-h', conn['host'],
        '-p', conn['port'],
        '-U', conn['user'],
        conn['name'],
    ]

    try:
        with open(tmp_path, 'wb') as out_file:
            proc = subprocess.run(
                cmd,
                stdout=out_file,
                stderr=subprocess.PIPE,
                env=env,
                timeout=240,
                check=False,
            )
        if proc.returncode != 0:
            err_msg = proc.stderr.decode('utf-8', errors='replace').strip() or 'pg_dump gagal dijalankan.'
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
            return None, err_msg

        if os.path.getsize(tmp_path) == 0:
            os.remove(tmp_path)
            return None, 'Hasil backup database kosong (0 bytes).'

        os.replace(tmp_path, target_path)
        return filename, None
    except subprocess.TimeoutExpired:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
        return None, 'Proses backup database melebihi batas waktu (240 detik).'
    except Exception as exc:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
        return None, str(exc)


def _run_database_restore(sql_path):
    psql_bin = shutil.which('psql')
    if not psql_bin:
        return 'psql tidak tersedia di environment server.'

    env, conn, cfg_err = _get_pg_env_and_conn()
    if cfg_err:
        return cfg_err

    base_cmd = [
        psql_bin,
        '-h', conn['host'],
        '-p', conn['port'],
        '-U', conn['user'],
        '-d', conn['name'],
        '-v', 'ON_ERROR_STOP=1',
    ]

    try:
        # Reset public schema cleanly so plain pg_dump files (without --clean) restore without conflicts
        reset_proc = subprocess.run(
            base_cmd + ['-c', 'DROP SCHEMA public CASCADE; CREATE SCHEMA public; GRANT ALL ON SCHEMA public TO public;'],
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            env=env,
            timeout=60,
            check=False,
        )
        if reset_proc.returncode != 0:
            return reset_proc.stderr.decode('utf-8', errors='replace').strip() or 'Gagal mereset schema database.'

        with open(sql_path, 'rb') as sql_file:
            restore_proc = subprocess.run(
                base_cmd,
                stdin=sql_file,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                env=env,
                timeout=240,
                check=False,
            )
        if restore_proc.returncode != 0:
            return restore_proc.stderr.decode('utf-8', errors='replace').strip() or 'Gagal mengeksekusi file SQL restore.'

        return None
    except subprocess.TimeoutExpired:
        return 'Proses restore database melebihi batas waktu.'
    except Exception as exc:
        return str(exc)


def _run_application_backup(backup_dir, timestamp):
    src_dir = _get_project_src_dir()
    if not os.path.isdir(src_dir):
        return None, 'Direktori source aplikasi tidak ditemukan.'

    filename, target_path, tmp_path = _unique_backup_paths(backup_dir, 'app_backup', timestamp, '.tar.gz')
    root_arcname = 'LMSetjenDPDRI'

    try:
        with tarfile.open(tmp_path, 'w:gz') as tar:
            for current_root, dirs, files in os.walk(src_dir, topdown=True):
                dirs[:] = [d for d in dirs if d not in EXCLUDED_APP_DIRS]
                rel_root = os.path.relpath(current_root, src_dir)
                arc_dir = root_arcname if rel_root == '.' else os.path.join(root_arcname, rel_root)

                for fname in files:
                    full_path = os.path.join(current_root, fname)
                    if not os.access(full_path, os.R_OK):
                        continue
                    try:
                        tar.add(full_path, arcname=os.path.join(arc_dir, fname), recursive=False)
                    except PermissionError:
                        continue
        os.replace(tmp_path, target_path)
        return filename, None
    except Exception as exc:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
        return None, str(exc)


class AdminBackupListCreateAPIView(generics.GenericAPIView):
    """
    List existing database & application backups, or trigger a manual backup.
    Restricted to Admin / Superadmin.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def get(self, request):
        if not _verify_admin(request.user):
            return Response({'error': 'Akses ditolak. Hanya Admin/Superadmin.'}, status=status.HTTP_403_FORBIDDEN)

        backup_dir = _get_backup_dir()
        backups = _scan_backups(backup_dir)
        total_size = sum(b['size_bytes'] for b in backups)
        db_count = sum(1 for b in backups if b['type'] == 'database')
        app_count = sum(1 for b in backups if b['type'] == 'application')
        restore_state = _read_restore_state(backup_dir)

        return Response({
            'success': True,
            'backups': backups,
            'restore_state': restore_state,
            'summary': {
                'total_count': len(backups),
                'database_count': db_count,
                'application_count': app_count,
                'total_size_bytes': total_size,
                'total_size_human': _format_size(total_size),
                'backup_dir': backup_dir,
            },
        }, status=status.HTTP_200_OK)

    def post(self, request):
        if not _verify_admin(request.user):
            return Response({'error': 'Akses ditolak. Hanya Admin/Superadmin.'}, status=status.HTTP_403_FORBIDDEN)

        backup_type = (request.data.get('backup_type') or 'both').strip().lower()
        if backup_type not in ('database', 'application', 'both'):
            return Response(
                {'error': 'backup_type tidak valid. Gunakan: database, application, atau both.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        backup_dir = _get_backup_dir()
        timestamp = timezone.localtime().strftime('%Y%m%d_%H%M%S')

        created_files = []
        errors = {}

        if backup_type in ('database', 'both'):
            db_file, db_err = _run_database_backup(backup_dir, timestamp)
            if db_file:
                created_files.append({'type': 'database', 'filename': db_file})
            else:
                errors['database'] = db_err

        if backup_type in ('application', 'both'):
            app_file, app_err = _run_application_backup(backup_dir, timestamp)
            if app_file:
                created_files.append({'type': 'application', 'filename': app_file})
            else:
                errors['application'] = app_err

        if not created_files:
            return Response({
                'success': False,
                'error': 'Backup manual gagal dijalankan.',
                'errors': errors,
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        return Response({
            'success': True,
            'created': created_files,
            'errors': errors,
            'message': 'Backup manual selesai dijalankan.' if not errors else 'Sebagian backup berhasil dibuat.',
        }, status=status.HTTP_201_CREATED)


class AdminBackupDownloadAPIView(generics.GenericAPIView):
    """
    Download a specific database (.sql) or application (.tar.gz) backup file.
    Restricted to Admin / Superadmin.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def get(self, request, filename):
        if not _verify_admin(request.user):
            return Response({'error': 'Akses ditolak. Hanya Admin/Superadmin.'}, status=status.HTTP_403_FORBIDDEN)

        backup_dir = _get_backup_dir()
        target_path, backup_type = _resolve_safe_backup_path(backup_dir, filename)
        if not target_path or not os.path.isfile(target_path):
            return Response({'error': 'File backup tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)

        content_type = 'application/sql' if backup_type == 'database' else 'application/gzip'
        response = FileResponse(open(target_path, 'rb'), as_attachment=True, filename=filename)
        response['Content-Type'] = content_type
        return response


class AdminBackupDeleteAPIView(generics.GenericAPIView):
    """
    Delete a specific backup file, blocking deletion of the latest valid backup of each type.
    Restricted to Admin / Superadmin.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def delete(self, request, filename):
        if not _verify_admin(request.user):
            return Response({'error': 'Akses ditolak. Hanya Admin/Superadmin.'}, status=status.HTTP_403_FORBIDDEN)

        backup_dir = _get_backup_dir()
        target_path, _ = _resolve_safe_backup_path(backup_dir, filename)
        if not target_path or not os.path.isfile(target_path):
            return Response({'error': 'File backup tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)

        backups = _scan_backups(backup_dir)
        matched = next((b for b in backups if b['filename'] == filename), None)
        if matched and matched.get('is_protected'):
            return Response(
                {'error': 'Backup terbaru dilindungi sistem agar tidak terhapus secara tidak sengaja.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            os.remove(target_path)
        except PermissionError:
            return Response(
                {'error': 'Izin sistem file ditolak saat menghapus backup. Periksa permission folder backups di server.'},
                status=status.HTTP_403_FORBIDDEN,
            )
        except OSError as exc:
            return Response(
                {'error': f'Gagal menghapus file backup: {str(exc)}'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR,
            )

        return Response({
            'success': True,
            'message': f'Backup {filename} berhasil dihapus.',
        }, status=status.HTTP_200_OK)


class AdminBackupBulkDeleteAPIView(generics.GenericAPIView):
    """
    Bulk-delete multiple non-protected backup files.
    Restricted to Admin / Superadmin.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def post(self, request):
        if not _verify_admin(request.user):
            return Response({'error': 'Akses ditolak. Hanya Admin/Superadmin.'}, status=status.HTTP_403_FORBIDDEN)

        filenames = request.data.get('filenames')
        if not isinstance(filenames, list) or not filenames:
            return Response(
                {'error': 'Pilih minimal 1 file backup untuk dihapus.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        backup_dir = _get_backup_dir()
        backups = _scan_backups(backup_dir)
        protected_set = {b['filename'] for b in backups if b.get('is_protected')}

        deleted = []
        skipped = []
        errors = []

        for raw_name in filenames:
            filename = str(raw_name).strip()
            target_path, _ = _resolve_safe_backup_path(backup_dir, filename)
            if not target_path or not os.path.isfile(target_path):
                errors.append({'filename': filename, 'error': 'File tidak ditemukan atau tidak valid.'})
                continue
            if filename in protected_set:
                skipped.append({'filename': filename, 'reason': 'Backup terbaru dilindungi sistem.'})
                continue
            try:
                os.remove(target_path)
                deleted.append(filename)
            except OSError as exc:
                errors.append({'filename': filename, 'error': str(exc)})

        if not deleted and errors:
            return Response({
                'success': False,
                'error': 'Gagal menghapus file backup terpilih.',
                'deleted': deleted,
                'skipped': skipped,
                'errors': errors,
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        return Response({
            'success': True,
            'deleted': deleted,
            'skipped': skipped,
            'errors': errors,
            'message': f'{len(deleted)} file backup berhasil dihapus.',
        }, status=status.HTTP_200_OK)


class AdminBackupRestoreDatabaseAPIView(generics.GenericAPIView):
    """
    Restore PostgreSQL database from a valid .sql backup file.
    Automatically creates a pre-restore safety snapshot first so admin can always revert to the latest state.
    Restricted to Admin / Superadmin.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def post(self, request, filename):
        if not _verify_admin(request.user):
            return Response({'error': 'Akses ditolak. Hanya Admin/Superadmin.'}, status=status.HTTP_403_FORBIDDEN)

        backup_dir = _get_backup_dir()
        target_path, backup_type = _resolve_safe_backup_path(backup_dir, filename)
        if not target_path or not os.path.isfile(target_path):
            return Response({'error': 'File backup tidak ditemukan.'}, status=status.HTTP_404_NOT_FOUND)
        if backup_type != 'database':
            return Response(
                {'error': 'Restore langsung dari UI hanya tersedia untuk backup database (.sql).'},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if os.path.getsize(target_path) == 0:
            return Response(
                {'error': 'File backup database berukuran 0 B (kosong/korup) dan tidak dapat di-restore.'},
                status=status.HTTP_400_BAD_REQUEST,
            )

        existing_state = _read_restore_state(backup_dir)
        is_returning_to_snapshot = bool(
            existing_state and existing_state.get('pre_restore_snapshot') == filename
        )

        # Mandatory safety snapshot of current live DB before overwriting
        timestamp = timezone.localtime().strftime('%Y%m%d_%H%M%S')
        snapshot_file, snap_err = _run_database_backup(backup_dir, timestamp, suffix='_pre_restore')
        if snap_err:
            return Response({
                'success': False,
                'error': f'Restore dibatalkan karena safety snapshot gagal dibuat: {snap_err}',
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        restore_err = _run_database_restore(target_path)
        if restore_err:
            snapshot_path = os.path.join(backup_dir, snapshot_file)
            rollback_err = _run_database_restore(snapshot_path)
            msg = f'Restore database gagal: {restore_err}'
            if rollback_err:
                msg += f' | Rollback otomatis juga gagal: {rollback_err}'
            else:
                msg += ' | Database telah dikembalikan otomatis ke kondisi sebelum restore.'
            return Response({'success': False, 'error': msg}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        if is_returning_to_snapshot:
            _write_restore_state(backup_dir, None)
            restore_state = None
        else:
            restore_state = {
                'active_restored_from': filename,
                'pre_restore_snapshot': snapshot_file,
                'restored_at': timezone.localtime().isoformat(),
            }
            _write_restore_state(backup_dir, restore_state)

        return Response({
            'success': True,
            'message': f'Database berhasil di-restore dari {filename}.',
            'safety_snapshot': snapshot_file,
            'restore_state': restore_state,
        }, status=status.HTTP_200_OK)
