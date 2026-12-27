from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import transaction

from api.models import ForumCategory, ForumTopic
from corpu.models import HCDPLearningProgram


def _pick_forum_category(text, categories_by_name, fallback_cat):
    t = (text or '').lower()
    if any(k in t for k in ('persidangan', 'e-parliament', 'risalah', 'akd')):
        return categories_by_name.get('keparlemenan & persidangan') or fallback_cat
    if any(k in t for k in ('legislative drafting', 'peraturan perundang', 'hukum', 'tata laksana')):
        return categories_by_name.get('hukum, organisasi & tata laksana') or fallback_cat
    if any(k in t for k in ('digital', 'data', 'ai', 'siber', 'e-office', 'sistem informasi')):
        return categories_by_name.get('teknologi informasi & digitalisasi') or fallback_cat
    if any(k in t for k in ('komunikasi', 'media', 'humas', 'protokol')):
        return categories_by_name.get('komunikasi publik & keprotokolan') or fallback_cat
    if any(k in t for k in ('pengawasan', 'akuntabilitas', 'sakip', 'audit')):
        return categories_by_name.get('pengawasan & akuntabilitas kinerja') or fallback_cat
    if any(k in t for k in ('perencanaan', 'anggaran', 'keuangan', 'pbj')):
        return categories_by_name.get('perencanaan & pengelolaan keuangan') or fallback_cat
    if any(k in t for k in ('legislasi', 'kebijakan', 'aspirasi', 'asmasda', 'strategic')):
        return categories_by_name.get('analisis kebijakan & keahlian') or fallback_cat
    return fallback_cat


def sync_hcdp_forum_topics(actor_user=None):
    """
    Generate & tautkan Topik Forum Komunitas Belajar untuk setiap HCDPLearningProgram
    yang belum memiliki linked_forum_topic secara idempoten (tanpa duplikasi).
    Author default menggunakan akun BPSDM (sdm@dpd.go.id).
    """
    User = get_user_model()
    bpsdm_user = User.objects.filter(email__iexact='sdm@dpd.go.id').first()
    author = (
        bpsdm_user
        or actor_user
        or User.objects.filter(is_superuser=True).order_by('id').first()
        or User.objects.order_by('id').first()
    )

    categories = list(ForumCategory.objects.filter(is_active=True).order_by('order', 'id'))
    if not categories:
        default_cat, _ = ForumCategory.objects.get_or_create(
            slug='ruang-terbuka-berbagi-wawasan',
            defaults={'name': 'Ruang Terbuka & Berbagi Wawasan Umum', 'is_active': True},
        )
        categories = [default_cat]

    categories_by_name = {c.name.strip().lower(): c for c in categories}
    fallback_cat = categories_by_name.get('ruang terbuka & berbagi wawasan umum') or categories[-1]

    unlinked_programs = list(
        HCDPLearningProgram.objects.filter(linked_forum_topic__isnull=True)
        .select_related('competency_need', 'competency_need__mandate')
        .order_by('id')
    )

    created_topics = 0
    linked_programs = 0

    with transaction.atomic():
        for prog in unlinked_programs:
            need = prog.competency_need
            comp_name = (need.competency_name if need else '') or 'Pengembangan Kompetensi ASN'
            mandate_title = (need.mandate.mandate_title if need and need.mandate else '') or 'HCDP Setjen DPD RI 2025-2029'
            pathway_label = prog.get_pathway_display()
            method_label = prog.get_method_display()

            raw_title = f"[HCDP] {comp_name} — {pathway_label}"
            topic_title = raw_title[:495]

            context_text = f"{comp_name} {prog.learning_objective} {mandate_title}"
            category = _pick_forum_category(context_text, categories_by_name, fallback_cat)

            content = (
                f"Ruang Komunitas Belajar & Berbagi Pengetahuan untuk Program HCDP Setjen DPD RI.\n\n"
                f"**Kompetensi:** {comp_name}\n"
                f"**Mandat Terkait:** {mandate_title}\n"
                f"**Metode & Jalur:** {method_label} — {pathway_label}\n"
                f"**Sasaran Peserta:** {prog.target_participants or 'Seluruh ASN Setjen DPD RI'}\n\n"
                f"**Tujuan Pembelajaran:**\n{prog.learning_objective}\n\n"
                f"---\n"
                f"Silakan bagikan pengalaman praktik kerja, studi kasus, bahan bacaan, atau tantangan implementasi "
                f"terkait kompetensi ini bersama rekan sejawat dan Kelompok Keahlian."
            )

            topic, created = ForumTopic.objects.get_or_create(
                title=topic_title,
                defaults={
                    'category': category,
                    'user': author,
                    'content': content,
                    'visibility': 'internal_setjen',
                    'is_pinned': False,
                },
            )
            if created:
                created_topics += 1

            prog.linked_forum_topic = topic
            prog.save(update_fields=['linked_forum_topic'])
            linked_programs += 1

        if bpsdm_user:
            ForumTopic.objects.filter(title__startswith='[HCDP] ').exclude(user=bpsdm_user).update(user=bpsdm_user)

    return {
        'created_topics': created_topics,
        'linked_programs': linked_programs,
        'total_programs': HCDPLearningProgram.objects.count(),
        'total_linked_forum': HCDPLearningProgram.objects.filter(linked_forum_topic__isnull=False).count(),
    }


class Command(BaseCommand):
    help = 'Generate Topik Forum Komunitas Belajar untuk setiap program HCDP yang belum tertaut topik forum.'

    def add_arguments(self, parser):
        parser.add_argument(
            '--skip-if-seeded',
            action='store_true',
            help='Lewati apabila seluruh program HCDP sudah memiliki tautan topik forum.',
        )

    def handle(self, *args, **options):
        if options.get('skip_if_seeded'):
            User = get_user_model()
            bpsdm_user = User.objects.filter(email__iexact='sdm@dpd.go.id').first()
            total = HCDPLearningProgram.objects.count()
            unlinked = HCDPLearningProgram.objects.filter(linked_forum_topic__isnull=True).count()
            wrong_author = (
                ForumTopic.objects.filter(title__startswith='[HCDP] ').exclude(user=bpsdm_user).exists()
                if bpsdm_user
                else False
            )
            if total > 0 and unlinked == 0 and not wrong_author:
                self.stdout.write(
                    self.style.SUCCESS(
                        f'[SKIP] Seluruh {total} program HCDP sudah memiliki tautan topik forum.'
                    )
                )
                return

        stats = sync_hcdp_forum_topics()
        self.stdout.write(
            self.style.SUCCESS(
                f"Generate topik forum HCDP selesai: +{stats['created_topics']} topik baru, "
                f"{stats['linked_programs']} program ditautkan "
                f"({stats['total_linked_forum']}/{stats['total_programs']} tertaut)."
            )
        )
