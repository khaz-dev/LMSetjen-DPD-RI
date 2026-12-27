"""
Django Management Command: cleanup_search_analytics
Membersihkan riwayat kata kunci pencarian (SearchAnalytics) dari kata-kata iseng/gibberish,
potongan ketikan (keystroke fragments), dan pencarian dengan 0 hasil kursus di LMSetjen DPD RI.
"""

import re
from django.core.management.base import BaseCommand
from django.db.models import Q
from api.models import SearchAnalytics, SearchLog, ContentGap, Course, Category
from api.cache_utils import TrendingCacheManager


class Command(BaseCommand):
    help = 'Membersihkan kata kunci pencarian gibberish dan nol hasil dari SearchAnalytics'

    def add_arguments(self, parser):
        parser.add_argument(
            '--dry-run',
            action='store_true',
            help='Tampilkan kata yang akan dihapus tanpa benar-benar menghapusnya',
        )

    def handle(self, *args, **options):
        dry_run = options.get('dry_run', False)

        self.stdout.write(self.style.WARNING(
            "\n" + "=" * 70 + "\n"
            "🧹 PEMBERSIHAN DATA PENCARIAN GIBBERISH / ISENG (LMSetjen DPD RI)\n"
            "=" * 70
        ))

        all_entries = SearchAnalytics.objects.all()
        total_count = all_entries.count()
        self.stdout.write(f"Total entri SearchAnalytics saat ini: {total_count}")

        # Kumpulkan teks referensi dari kursus aktif dan kategori resmi DPD RI
        published_courses = Course.objects.filter(
            platform_status='Published',
            teacher_course_status='Published',
            is_published_version=True
        )
        course_texts = []
        for c in published_courses:
            course_texts.append(c.title or '')
            if c.description:
                course_texts.append(c.description)

        category_titles = list(Category.objects.values_list('title', flat=True))
        all_reference_texts = " ".join(course_texts + category_titles)

        to_delete = []
        to_keep = []

        for item in all_entries:
            query = item.query.strip()
            
            # 1. Cek validasi anti-gibberish
            is_valid = SearchAnalytics.is_valid_query(query)
            if not is_valid:
                to_delete.append((item, "Gagal validasi anti-gibberish / karakter tidak wajar"))
                continue

            # 2. Cek apakah ada kursus aktif (Published) yang cocok dengan query ini
            matching_courses = published_courses.filter(
                Q(title__icontains=query) | Q(description__icontains=query) | Q(category__title__icontains=query)
            ).count()

            if matching_courses == 0:
                to_delete.append((item, "Nol hasil kursus (matching_courses = 0)"))
                continue

            # 3. Cek apakah kata membentuk batas kata utuh (bukan ketikan sepotong seperti 'beri', 'Rabua')
            # Jika query tidak cocok sebagai kata utuh dalam judul/deskripsi/kategori
            pattern = r'\b' + re.escape(query) + r'\b'
            has_word_match = bool(re.search(pattern, all_reference_texts, re.IGNORECASE))
            
            if not has_word_match and query.lower() not in {'asn', 'dpd', 'dpr', 'sdm', 'tik', 'it', 'ri'}:
                to_delete.append((item, f"Bukan kata utuh / fragmen ketikan (misal sepotong kata)"))
                continue

            to_keep.append((item, matching_courses))

        self.stdout.write(f"\nEntri yang akan DIHAPUS ({len(to_delete)}):")
        for item, reason in to_delete:
            self.stdout.write(self.style.ERROR(f"  ❌ '{item.query}' (search_count: {item.search_count}) -> Alasan: {reason}"))

        self.stdout.write(f"\nEntri yang akan DIPERTAHANKAN ({len(to_keep)}):")
        for item, count in to_keep:
            self.stdout.write(self.style.SUCCESS(f"  ✅ '{item.query}' (search_count: {item.search_count}, cocok dengan {count} kursus)"))

        if not dry_run:
            delete_ids = [item.id for item, _ in to_delete]
            if delete_ids:
                deleted_count, _ = SearchAnalytics.objects.filter(id__in=delete_ids).delete()
                self.stdout.write(self.style.SUCCESS(f"\nBerhasil menghapus {deleted_count} entri tidak valid."))

            # Promosikan pencarian 0-hasil yang valid ke ContentGap sebelum membersihkan SearchLog
            zero_logs = SearchLog.objects.filter(results_count=0)
            promoted_gaps = 0
            grouped_zero = {}
            for log in zero_logs.iterator():
                q_raw = (log.query or '').strip()
                if not q_raw or len(q_raw) < 3:
                    continue
                if not SearchAnalytics.is_valid_query(q_raw):
                    continue
                q_key = q_raw.lower()
                bucket = grouped_zero.setdefault(q_key, {'display': q_raw, 'count': 0, 'users': set()})
                bucket['count'] += 1
                if log.user_id:
                    bucket['users'].add(log.user_id)

            for q_key, info in grouped_zero.items():
                display_q = info['display'][:255]
                uniq_cnt = max(1, len(info['users']))
                cg = ContentGap.objects.filter(search_query__iexact=display_q).first()
                if cg is None:
                    cg = ContentGap.objects.create(
                        search_query=display_q,
                        attempt_count=info['count'],
                        unique_users=uniq_cnt,
                        priority_score=ContentGap.calculate_priority_score(info['count'], uniq_cnt),
                        suggested_course_title=display_q,
                    )
                else:
                    cg.attempt_count = max(cg.attempt_count, info['count'])
                    cg.unique_users = max(cg.unique_users, uniq_cnt)
                    cg.priority_score = ContentGap.calculate_priority_score(cg.attempt_count, cg.unique_users)
                    if not cg.suggested_course_title:
                        cg.suggested_course_title = display_q
                    cg.save(update_fields=['attempt_count', 'unique_users', 'priority_score', 'suggested_course_title', 'last_searched'])
                promoted_gaps += 1

            if promoted_gaps:
                self.stdout.write(self.style.SUCCESS(f"Berhasil mempromosikan {promoted_gaps} kata kunci 0-hasil yang valid ke ContentGap (Gap Kursus)."))

            # Bersihkan SearchLog yang memiliki 0 hasil setelah sinyal valid diamankan ke ContentGap
            log_deleted, _ = zero_logs.delete()
            if log_deleted:
                self.stdout.write(self.style.SUCCESS(f"Berhasil menghapus {log_deleted} SearchLog mentah ber-hasil 0."))

            # Seed data trending resmi jika entri kurang dari 4
            remaining = SearchAnalytics.objects.count()
            if remaining < 4:
                self.stdout.write(self.style.NOTICE(f"\nEntri tersisa ({remaining}) < 4. Menambahkan kata kunci terkurasi DPD RI..."))
                curated_keywords = [
                    ("BerAKHLAK", 10),
                    ("Design Thinking", 9),
                    ("Inovasi", 8),
                    ("Integritas & Antikorupsi", 7),
                    ("ASN Berintegritas", 6),
                    ("Etika Publik", 5),
                    ("Legislasi", 5),
                    ("Data Analytics", 5),
                    ("e-Parliament", 4),
                    ("Manajemen Talenta", 4),
                ]
                for kw, default_count in curated_keywords:
                    analytics, created = SearchAnalytics.objects.get_or_create(
                        query=kw,
                        defaults={'search_count': default_count}
                    )
                    if created:
                        self.stdout.write(self.style.SUCCESS(f"  ➕ Ditambahkan kata kunci resmi: '{kw}' ({default_count} count)"))

            # Invalidate cache trending searches agar frontend langsung ter-refresh
            TrendingCacheManager.invalidate_trending()
            self.stdout.write(self.style.SUCCESS("Cache trending searches berhasil di-reset (invalidated)."))
            self.stdout.write(self.style.SUCCESS("Selesai! Tampilan pill trending sekarang bersih, relevan, dan profesional.\n"))
        else:
            self.stdout.write(self.style.WARNING("\nMode --dry-run aktif. Tidak ada perubahan yang disimpan ke database."))
