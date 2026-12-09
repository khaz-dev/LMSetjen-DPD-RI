"""
Management command to index Published course content (syllabus, PDF, PPTX, DOCX, SCORM/H5P)
into CourseContentChunk for Manta AI RAG retrieval.

Usage:
    python manage.py index_course_rag
    python manage.py index_course_rag --course-id 46
    python manage.py index_course_rag --embed
"""

import os
from django.conf import settings
from django.core.management.base import BaseCommand

from api.models import Course
from api.services.manta_rag import index_course_content


class Command(BaseCommand):
    help = "Index Published course content into CourseContentChunk for Manta AI RAG."

    def add_arguments(self, parser):
        parser.add_argument("--course-id", type=int, default=None, help="Specific Course ID to index.")
        parser.add_argument(
            "--embed",
            action="store_true",
            help="Also generate Gemini vector embeddings for each chunk.",
        )

    def handle(self, *args, **options):
        course_id = options.get("course_id")
        embed = bool(options.get("embed"))
        api_key = os.environ.get("GEMINI_API_KEY") or getattr(settings, "GEMINI_API_KEY", None)

        if embed and not api_key:
            self.stdout.write(self.style.WARNING("GEMINI_API_KEY is not set; indexing text chunks without embeddings."))
            embed = False

        if course_id:
            qs = Course.objects.filter(id=course_id)
        else:
            qs = Course.objects.filter(platform_status="Published", is_published_version=True)

        total_courses = qs.count()
        if total_courses == 0:
            self.stdout.write(self.style.WARNING("No matching courses found to index."))
            return

        total_chunks = 0
        for course in qs.iterator():
            count = index_course_content(course, embed=embed, api_key=api_key)
            total_chunks += count
            self.stdout.write(f"Indexed course #{course.id} ({course.title[:50]}): {count} chunk(s) updated.")

        self.stdout.write(
            self.style.SUCCESS(f"Done. Processed {total_courses} course(s), {total_chunks} chunk(s) created/updated.")
        )

