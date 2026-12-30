from django.core.management.base import BaseCommand
from corpu.reminders import dispatch_idp_reminders


class Command(BaseCommand):
    help = (
        "Mengirim notifikasi pengingat otomatis untuk penyusunan IDP, Dialog Kinerja Atasan, "
        "dan Evaluasi Triwulanan (Kirkpatrick L3-L4)."
    )

    def add_arguments(self, parser):
        parser.add_argument("--year", type=int, default=None, help="Tahun periode IDP (default: periode aktif)")
        parser.add_argument("--quarter", type=int, default=None, choices=[1, 2, 3, 4], help="Triwulan target (1-4)")
        parser.add_argument(
            "--mode",
            type=str,
            default="all",
            choices=["all", "submission", "supervisor", "quarterly", "corpu_verify", "hcdp_eval", "se_lan_9_2025"],
            help="Jenis pengingat yang dikirim",
        )
        parser.add_argument("--dry-run", action="store_true", help="Simulasi tanpa mengirim notifikasi")

    def handle(self, *args, **options):
        summary = dispatch_idp_reminders(
            year=options["year"],
            quarter=options["quarter"],
            mode=options["mode"],
            dry_run=options["dry_run"],
        )
        if summary.get("error"):
            self.stderr.write(self.style.WARNING(summary["error"]))
            return

        prefix = "[DRY-RUN] " if summary["dry_run"] else ""
        self.stdout.write(
            self.style.SUCCESS(
                f"{prefix}Pengingat IDP {summary['period_year']} (TW {summary['quarter']}): "
                f"Penyusunan IDP={summary['submission_reminded']}, "
                f"Dialog Atasan={summary['supervisor_reminded']}, "
                f"Triwulan Pegawai={summary['quarterly_employee_reminded']}, "
                f"Triwulan Atasan={summary['quarterly_supervisor_reminded']}, "
                f"KK={summary.get('kk_reminded', 0)}, "
                f"CLO={summary.get('clo_reminded', 0)}, "
                f"BuktiRPL={summary.get('evidence_reminded', 0)}, "
                f"HCDPForm7_9={summary.get('hcdp_eval_reminded', 0)}, "
                f"SE_LAN_9_2025={summary.get('se_lan_reminded', 0)}, "
                f"Dilewati (baru dikirim)={summary['skipped_recent']}"
            )
        )
