from django.core.management.base import BaseCommand
from api.okk_master_service import backfill_internal_unor_induk


class Command(BaseCommand):
    help = "Backfill Profile.unor_induk_nama for Internal DPD RI users from OKK Master Pegawai API (st_unor_induk)."

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Preview changes without saving to the database.',
        )

    def handle(self, *args, **options):
        dry_run = options.get('dry_run', False)
        if dry_run:
            self.stdout.write(self.style.WARNING("Running in DRY-RUN mode..."))

        stats = backfill_internal_unor_induk(dry_run=dry_run)
        if stats.get('warning'):
            self.stdout.write(self.style.WARNING(f"Warning: {stats['warning']}"))

        self.stdout.write(
            self.style.SUCCESS(
                f"API records: {stats['total_api_records']} | "
                f"Internal users: {stats['total_internal_users']} | "
                f"Matched: {stats['matched']} | "
                f"Updated: {stats['updated']} | "
                f"Unchanged: {stats['unchanged']} | "
                f"Unmatched: {stats['unmatched']}"
            )
        )
