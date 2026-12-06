"""
API Views for Tugas Isian (OpenAssignment):
- Student submission & editing with Layer 1 (rule-based) + Layer 2 (Gemini AI) validation
  and automatic lesson completion.
- Instructor / Admin response collection & Excel export.
"""

import io
import logging
from django.db.models import Q
from django.http import HttpResponse
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.authentication import JWTAuthentication
import openpyxl
from openpyxl.styles import Font, Alignment, PatternFill

from api import models as api_models
from api.utils.open_assignment_validator import (
    validate_layer1_rule_based,
    check_cross_question_duplicates,
    batch_validate_layer2_ai,
)

logger = logging.getLogger('api')


def _resolve_course(course_id):
    if not course_id:
        return None
    course = None
    if str(course_id).isdigit():
        course = api_models.Course.objects.filter(id=int(course_id)).first()
    if not course:
        course = api_models.Course.objects.filter(course_id=course_id).first()
    if not course:
        ec = api_models.EnrolledCourse.objects.filter(enrollment_id=course_id).first()
        if ec:
            course = ec.course
    return course


def _resolve_variant_item(variant_item_id):
    if not variant_item_id:
        return None
    item = None
    if str(variant_item_id).isdigit():
        item = api_models.VariantItem.objects.filter(id=int(variant_item_id)).first()
    if not item:
        item = api_models.VariantItem.objects.filter(variant_item_id=variant_item_id).first()
    return item


def _can_manage_course(user, course):
    if not user or not user.is_authenticated:
        return False
    if getattr(user, 'is_superuser', False) or getattr(user, 'is_staff', False):
        return True
    if getattr(course, 'teacher', None) and getattr(course.teacher, 'user', None) == user:
        return True
    return False


def _get_related_courses(course):
    """Return list of Course instances covering draft & published counterparts."""
    related = {course.id: course}
    parent = getattr(course, 'parent_course', None)
    if parent:
        related[parent.id] = parent
        for sibling in api_models.Course.objects.filter(parent_course=parent):
            related[sibling.id] = sibling
    for child in api_models.Course.objects.filter(parent_course=course):
        related[child.id] = child
    return list(related.values())


class StudentOpenAssignmentSubmitAPIView(APIView):
    """
    POST: Submit or update answers for a Tugas Isian (open_assignment) item.
    Runs Layer 1 (rule-based anti-gibberish + min words/chars) and Layer 2 (Gemini AI relevance check).
    Automatically marks the VariantItem as CompletedLesson when all required answers pass.
    """
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def post(self, request):
        user = request.user
        variant_item_id = request.data.get("variant_item_id")
        answers_payload = request.data.get("answers", [])

        variant_item = _resolve_variant_item(variant_item_id)
        if not variant_item:
            return Response({"error": "Pelajaran Tugas Isian tidak ditemukan."}, status=status.HTTP_404_NOT_FOUND)
        if variant_item.item_type != 'open_assignment':
            return Response({"error": "Item ini bukan bertipe Tugas Isian."}, status=status.HTTP_400_BAD_REQUEST)

        course = variant_item.variant.course
        questions = list(variant_item.open_assignment_questions.all().order_by('order', 'id'))
        if not questions:
            return Response({"error": "Belum ada pertanyaan yang dikonfigurasi pada Tugas Isian ini."}, status=status.HTTP_400_BAD_REQUEST)

        # Map submitted answers by question_id
        answer_map = {}
        if isinstance(answers_payload, list):
            for entry in answers_payload:
                if isinstance(entry, dict) and entry.get("question_id") is not None:
                    answer_map[str(entry["question_id"])] = str(entry.get("answer_text") or "")
        elif isinstance(answers_payload, dict):
            for qid, text in answers_payload.items():
                answer_map[str(qid)] = str(text or "")

        # 1. Layer 1 Validation (deterministic rule-based)
        layer1_errors = {}
        word_counts = {}
        ai_candidates = []

        for q in questions:
            ans_text = answer_map.get(str(q.question_id), "").strip()
            is_valid, err_msg, wc = validate_layer1_rule_based(
                answer_text=ans_text,
                question_text=q.question_text,
                min_words=q.min_words or 5,
                min_chars=q.min_chars or 20,
                is_required=q.is_required,
            )
            word_counts[str(q.question_id)] = wc
            if not is_valid:
                layer1_errors[str(q.question_id)] = err_msg
            elif ans_text and q.enable_ai_check:
                ai_candidates.append({
                    "question_id": str(q.question_id),
                    "question_text": q.question_text,
                    "helper_text": q.helper_text or "",
                    "answer_text": ans_text,
                })

        # Cross-question duplicate check (prevent copy-pasting same answer across questions)
        dup_errors = check_cross_question_duplicates(questions, answer_map)
        for dup_qid, dup_msg in dup_errors.items():
            if dup_qid not in layer1_errors:
                layer1_errors[dup_qid] = dup_msg

        if layer1_errors:
            return Response(
                {
                    "error": "Beberapa jawaban belum memenuhi kriteria penulisan.",
                    "validation_layer": "rule_based",
                    "question_errors": layer1_errors,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        # 2. Layer 2 Validation (AI relevance check via Gemini)
        ai_results = {}
        if ai_candidates:
            ai_results = batch_validate_layer2_ai(ai_candidates)
            ai_errors = {}
            for qid, (is_rel, reason) in ai_results.items():
                if not is_rel:
                    ai_errors[qid] = reason or "Jawaban dinilai belum relevan atau kurang sesuai dengan pertanyaan."
            if ai_errors:
                return Response(
                    {
                        "error": "Beberapa jawaban perlu diperjelas agar sesuai dengan pertanyaan.",
                        "validation_layer": "ai_relevance",
                        "question_errors": ai_errors,
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )

        # 3. Save/Update Submission & Answers
        submission, _ = api_models.OpenAssignmentSubmission.objects.update_or_create(
            user=user,
            variant_item=variant_item,
            defaults={
                "course": course,
                "is_completed": True,
            },
        )

        saved_answers = []
        for q in questions:
            qid = str(q.question_id)
            ans_text = answer_map.get(qid, "").strip()
            wc = word_counts.get(qid, 0)
            ai_passed, ai_fb = ai_results.get(qid, (True, ""))
            ans_obj, _ = api_models.OpenAssignmentAnswer.objects.update_or_create(
                submission=submission,
                question=q,
                defaults={
                    "answer_text": ans_text,
                    "word_count": wc,
                    "ai_relevance_passed": ai_passed,
                    "ai_feedback": ai_fb,
                },
            )
            saved_answers.append({
                "question_id": q.question_id,
                "answer_text": ans_obj.answer_text,
                "word_count": ans_obj.word_count,
                "ai_relevance_passed": ans_obj.ai_relevance_passed,
                "ai_feedback": ans_obj.ai_feedback or "",
                "updated_at": ans_obj.updated_at.isoformat() if ans_obj.updated_at else None,
            })

        # 4. Auto-mark CompletedLesson
        api_models.CompletedLesson.objects.get_or_create(
            user=user,
            course=course,
            variant_item=variant_item,
        )

        return Response(
            {
                "message": "Jawaban Tugas Isian berhasil disimpan dan pelajaran ditandai selesai!",
                "is_completed": True,
                "submission": {
                    "submission_id": submission.submission_id,
                    "is_completed": submission.is_completed,
                    "submitted_at": submission.submitted_at.isoformat() if submission.submitted_at else None,
                    "updated_at": submission.updated_at.isoformat() if submission.updated_at else None,
                    "answers": saved_answers,
                },
            },
            status=status.HTTP_200_OK,
        )


class CourseOpenAssignmentSubmissionsAPIView(APIView):
    """
    GET: Collect all Tugas Isian questions & student submissions for a course
    (used on /instructor/courses/:course_id/evaluation/ and admin views).
    """
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def get(self, request, course_id):
        course = _resolve_course(course_id)
        if not course:
            return Response({"error": "Kursus tidak ditemukan."}, status=status.HTTP_404_NOT_FOUND)
        if not _can_manage_course(request.user, course):
            return Response({"error": "Anda tidak memiliki akses ke data evaluasi kursus ini."}, status=status.HTTP_403_FORBIDDEN)

        variant_item_filter = request.query_params.get("variant_item_id")
        search = (request.query_params.get("search") or "").strip()
        related_courses = _get_related_courses(course)

        assignment_items = list(
            api_models.VariantItem.objects.filter(
                variant__course=course, item_type='open_assignment'
            ).select_related('variant').prefetch_related('open_assignment_questions').order_by('variant__id', 'order', 'id')
        )
        if not assignment_items and len(related_courses) > 1:
            assignment_items = list(
                api_models.VariantItem.objects.filter(
                    variant__course__in=related_courses, item_type='open_assignment'
                ).select_related('variant').prefetch_related('open_assignment_questions').order_by('variant__id', 'order', 'id')
            )

        assignments_data = []
        for item in assignment_items:
            assignments_data.append({
                "variant_item_id": item.variant_item_id,
                "title": item.title,
                "module_title": item.variant.title if item.variant else "",
                "questions": [
                    {
                        "question_id": q.question_id,
                        "question_text": q.question_text,
                        "helper_text": q.helper_text or "",
                        "is_required": q.is_required,
                        "order": q.order,
                    }
                    for q in item.open_assignment_questions.all().order_by('order', 'id')
                ],
            })

        submissions_qs = api_models.OpenAssignmentSubmission.objects.filter(
            course__in=related_courses
        ).select_related('user', 'user__profile', 'variant_item', 'variant_item__variant').prefetch_related('answers__question').order_by('-updated_at')

        if variant_item_filter and variant_item_filter != "all":
            matched_item = next((a for a in assignment_items if a.variant_item_id == variant_item_filter), None)
            if matched_item:
                submissions_qs = submissions_qs.filter(
                    Q(variant_item__variant_item_id=variant_item_filter)
                    | Q(variant_item__title=matched_item.title)
                )
            else:
                submissions_qs = submissions_qs.filter(variant_item__variant_item_id=variant_item_filter)

        if search:
            submissions_qs = submissions_qs.filter(
                Q(user__full_name__icontains=search)
                | Q(user__email__icontains=search)
                | Q(user__username__icontains=search)
                | Q(answers__answer_text__icontains=search)
            ).distinct()

        submissions_data = []
        for sub in submissions_qs:
            profile = getattr(sub.user, 'profile', None)
            full_name = getattr(sub.user, 'full_name', None) or (profile.full_name if profile and profile.full_name else sub.user.username)
            submissions_data.append({
                "submission_id": sub.submission_id,
                "variant_item_id": sub.variant_item.variant_item_id,
                "variant_item_title": sub.variant_item.title,
                "module_title": sub.variant_item.variant.title if sub.variant_item.variant else "",
                "user_id": sub.user.id,
                "full_name": full_name,
                "email": sub.user.email,
                "nip": getattr(profile, 'nip', '') or '',
                "unit_kerja": getattr(profile, 'unit_kerja', '') or '',
                "is_completed": sub.is_completed,
                "submitted_at": sub.submitted_at.isoformat() if sub.submitted_at else None,
                "updated_at": sub.updated_at.isoformat() if sub.updated_at else None,
                "answers": [
                    {
                        "question_id": ans.question.question_id,
                        "question_order": ans.question.order,
                        "question_text": ans.question.question_text,
                        "answer_text": ans.answer_text,
                        "word_count": ans.word_count,
                        "ai_relevance_passed": ans.ai_relevance_passed,
                        "ai_feedback": ans.ai_feedback or "",
                    }
                    for ans in sub.answers.all().order_by('question__order', 'id')
                ],
            })

        total_enrolled = api_models.EnrolledCourse.objects.filter(course__in=related_courses).count()

        return Response(
            {
                "course_id": course.course_id,
                "course_title": course.title,
                "assignments": assignments_data,
                "submissions": submissions_data,
                "summary": {
                    "total_assignments": len(assignments_data),
                    "total_submissions": len(submissions_data),
                    "total_enrolled": total_enrolled,
                },
            },
            status=status.HTTP_200_OK,
        )


class CourseOpenAssignmentExportExcelAPIView(APIView):
    """
    GET: Export all Tugas Isian answers for a course to an Excel (.xlsx) workbook.
    """
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def get(self, request, course_id):
        course = _resolve_course(course_id)
        if not course:
            return Response({"error": "Kursus tidak ditemukan."}, status=status.HTTP_404_NOT_FOUND)
        if not _can_manage_course(request.user, course):
            return Response({"error": "Anda tidak memiliki akses."}, status=status.HTTP_403_FORBIDDEN)

        variant_item_filter = request.query_params.get("variant_item_id")
        related_courses = _get_related_courses(course)

        wb = openpyxl.Workbook()
        # Remove default sheet
        wb.remove(wb.active)

        assignment_items = list(
            api_models.VariantItem.objects.filter(
                variant__course=course, item_type='open_assignment'
            ).select_related('variant').prefetch_related('open_assignment_questions').order_by('variant__id', 'order', 'id')
        )
        if not assignment_items and len(related_courses) > 1:
            assignment_items = list(
                api_models.VariantItem.objects.filter(
                    variant__course__in=related_courses, item_type='open_assignment'
                ).select_related('variant').prefetch_related('open_assignment_questions').order_by('variant__id', 'order', 'id')
            )
        if variant_item_filter and variant_item_filter != "all":
            assignment_items = [it for it in assignment_items if it.variant_item_id == variant_item_filter]

        if not assignment_items:
            ws = wb.create_sheet(title="Tugas Isian")
            ws.append(["Belum ada item Tugas Isian pada kursus ini."])
        else:
            header_fill = PatternFill(start_color="0F766E", end_color="0F766E", fill_type="solid")
            header_font = Font(bold=True, color="FFFFFF")

            for idx, item in enumerate(assignment_items, start=1):
                safe_title = (item.title or f"Tugas {idx}")[:28].replace("/", "-").replace("\\", "-").replace("*", "").replace("?", "").replace("[", "").replace("]", "").replace(":", "")
                ws = wb.create_sheet(title=f"{idx}. {safe_title}"[:31])

                questions = list(item.open_assignment_questions.all().order_by('order', 'id'))
                headers = ["No", "Nama Peserta", "Email", "NIP", "Unit Kerja", "Waktu Kirim", "Terakhir Diperbarui"]
                for q in questions:
                    headers.append(f"P{q.order}: {q.question_text[:80]}")

                ws.append(headers)
                for col_idx in range(1, len(headers) + 1):
                    cell = ws.cell(row=1, column=col_idx)
                    cell.fill = header_fill
                    cell.font = header_font
                    cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)

                submissions = api_models.OpenAssignmentSubmission.objects.filter(
                    course__in=related_courses
                ).filter(
                    Q(variant_item=item) | Q(variant_item__title=item.title)
                ).select_related('user', 'user__profile').prefetch_related('answers__question').order_by('submitted_at')

                for row_num, sub in enumerate(submissions, start=1):
                    profile = getattr(sub.user, 'profile', None)
                    full_name = getattr(sub.user, 'full_name', None) or (profile.full_name if profile and profile.full_name else sub.user.username)
                    ans_by_qid = {ans.question.question_id: ans.answer_text for ans in sub.answers.all()}
                    ans_by_order = {ans.question.order: ans.answer_text for ans in sub.answers.all()}
                    row = [
                        row_num,
                        full_name,
                        sub.user.email,
                        getattr(profile, 'nip', '') or '-',
                        getattr(profile, 'unit_kerja', '') or '-',
                        sub.submitted_at.strftime("%Y-%m-%d %H:%M") if sub.submitted_at else "-",
                        sub.updated_at.strftime("%Y-%m-%d %H:%M") if sub.updated_at else "-",
                    ]
                    for q in questions:
                        row.append(ans_by_qid.get(q.question_id) or ans_by_order.get(q.order, ""))
                    ws.append(row)

                # Set column widths
                ws.column_dimensions["A"].width = 6
                ws.column_dimensions["B"].width = 28
                ws.column_dimensions["C"].width = 28
                ws.column_dimensions["D"].width = 20
                ws.column_dimensions["E"].width = 24
                ws.column_dimensions["F"].width = 18
                ws.column_dimensions["G"].width = 18
                for q_i in range(len(questions)):
                    col_letter = openpyxl.utils.get_column_letter(8 + q_i)
                    ws.column_dimensions[col_letter].width = 45

        output = io.BytesIO()
        wb.save(output)
        output.seek(0)
        filename = f"Rekap_Tugas_Isian_{course.course_id}.xlsx"
        response = HttpResponse(
            output.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        )
        response["Content-Disposition"] = f'attachment; filename="{filename}"'
        return response
