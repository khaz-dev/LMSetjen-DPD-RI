"""
Management command to proactively warm the PublicStatsAPIView cache.
Recommended cron/scheduler interval: every 4 minutes (before the 5-minute fresh TTL expires)
so homepage visitors always receive X-Cache: HIT in milliseconds.

Usage:
    python manage.py refresh_public_stats
"""

import time
from django.core.management.base import BaseCommand
from api.views.course import PublicStatsAPIView


class Command(BaseCommand):
    help = "Pre-warm Redis/Django cache for /api/v1/statistics/public-stats/."

    def handle(self, *args, **options):
        start = time.monotonic()
        payload = PublicStatsAPIView.refresh_cache()
        elapsed_ms = (time.monotonic() - start) * 1000
        self.stdout.write(
            self.style.SUCCESS(
                f"Public stats cache refreshed in {elapsed_ms:.1f} ms "
                f"(students={payload['total_students']}, "
                f"enrollments={payload['total_enrollments']}, "
                f"completion_rate={payload['completion_rate']}%)"
            )
        )
