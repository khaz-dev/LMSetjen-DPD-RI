from types import SimpleNamespace
from django.core.management.base import BaseCommand, CommandError
from django.test import RequestFactory
from rest_framework.request import Request
from rest_framework.parsers import JSONParser

from api import models as api_models
from api.views.sync_ai import SyncExternalUsersAPIView, categorize_users_for_sync
from userauths.models import User


class Command(BaseCommand):
    help = "Sinkronisasi data pegawai eksternal (CMB/SIASN/Peta Jabatan) termasuk noHP secara otomatis."

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Hanya cek jumlah data new/changed/unchanged tanpa menulis ke database.",
        )

    def handle(self, *args, **options):
        dry_run = options.get("dry_run", False)
        view = SyncExternalUsersAPIView()

        if dry_run:
            import requests
            from django.conf import settings

            external_api_url = view._build_external_api_url()
            token_candidates = view._build_external_api_token_candidates()
            verify_mode = view._build_external_api_verify()
            if not token_candidates:
                raise CommandError("EXTERNAL_API_TOKEN tidak tersedia atau tidak valid.")

            full_api_url = view._append_external_api_query_params(external_api_url)
            response = None
            for idx, token in enumerate(token_candidates):
                headers = view._build_external_api_headers(token)
                response = requests.get(
                    full_api_url,
                    headers=headers,
                    verify=verify_mode,
                    timeout=getattr(settings, "EXTERNAL_API_TIMEOUT", 60),
                )
                if response.status_code in {401, 403} and idx < len(token_candidates) - 1:
                    continue
                break

            if response is None or response.status_code != 200:
                code = response.status_code if response is not None else "N/A"
                raise CommandError(f"Dry-run gagal menghubungi API eksternal (HTTP {code}).")

            ok, err_msg, raw_users_data = view._extract_users_payload(response.json())
            if not ok:
                raise CommandError(f"Dry-run gagal membaca payload API: {err_msg}")
            users_data = [
                view._normalize_external_user(item, idx)
                for idx, item in enumerate(raw_users_data)
                if isinstance(item, dict)
            ]
            categorized = categorize_users_for_sync(users_data)
            with_phone = sum(1 for u in users_data if u.get("phone"))
            self.stdout.write(
                self.style.SUCCESS(
                    f"[DRY-RUN] Total API: {len(users_data)} | Dengan noHP: {with_phone} | "
                    f"New: {len(categorized['new'])} | Changed: {len(categorized['changed'])} | "
                    f"Unchanged: {len(categorized['unchanged'])}"
                )
            )
            return

        admin_user = (
            User.objects.filter(is_active=True, is_admin=True).order_by("id").first()
            or User.objects.filter(is_active=True, is_superuser=True).order_by("id").first()
        )
        actor = admin_user or SimpleNamespace(
            id=None,
            username="cron_system",
            role="admin",
            is_admin=True,
            is_staff=True,
            is_authenticated=True,
        )

        factory = RequestFactory()
        django_req = factory.post("/api/v1/ai/sync-external-users/")
        drf_req = Request(django_req, parsers=[JSONParser()])
        drf_req._user = actor

        res = view.post(drf_req)
        data = getattr(res, "data", {}) or {}
        if res.status_code >= 400:
            raise CommandError(f"Sinkronisasi gagal (HTTP {res.status_code}): {data.get('error', data)}")

        summary = data.get("summary") or data
        created = summary.get("created", 0)
        updated = summary.get("updated", 0)
        unchanged = summary.get("unchanged", 0)
        failed = summary.get("failed", 0)

        if admin_user:
            try:
                api_models.ActivityLog.objects.create(
                    user=admin_user,
                    activity_type="external_user_sync",
                    role_at_time="admin",
                    title="Sinkronisasi Otomatis Pegawai (Cron 00:00 WIB)",
                    description=(
                        f"Cron job selesai: {created} baru, {updated} diperbarui, "
                        f"{unchanged} tidak berubah, {failed} gagal."
                    ),
                    success=(failed == 0),
                    metadata={
                        "source": "cron",
                        "created": created,
                        "updated": updated,
                        "unchanged": unchanged,
                        "failed": failed,
                    },
                )
            except Exception as log_err:
                self.stderr.write(f"Warning gagal mencatat ActivityLog: {log_err}")

        self.stdout.write(
            self.style.SUCCESS(
                f"Sinkronisasi pegawai selesai: created={created}, updated={updated}, "
                f"unchanged={unchanged}, failed={failed}"
            )
        )

        try:
            from django.core.management import call_command
            call_command("sync_sotk_hierarchy")
        except Exception as sotk_err:
            self.stderr.write(f"Warning gagal menjalankan sync_sotk_hierarchy: {sotk_err}")
