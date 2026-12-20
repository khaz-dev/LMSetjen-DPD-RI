# Trigger auto-reload for in-memory throttle cache reset
from urllib3.exceptions import InsecureRequestWarning
from api.avatar_utils import resolve_profile_avatar_url
from django.shortcuts import render, redirect
from django.conf import settings
from django.contrib.auth.hashers import check_password
from django.db import models
from django.db.models import Q, F, Value, Count, Sum, Avg, Max
from django.db.models.functions import ExtractMonth
from django.core.files.uploadedfile import InMemoryUploadedFile
from django.http import Http404, HttpResponse, JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.clickjacking import xframe_options_exempt
from django.utils.decorators import method_decorator
from django.utils import timezone
from django.contrib.postgres.search import SearchVector, SearchQuery, SearchRank
from django.views.decorators.cache import cache_page
from django.core.cache import cache

try:
    from api.cache_utils import cache_search_results, cache_suggestions, SearchCacheManager, TrendingCacheManager
except ImportError:
    def cache_search_results(timeout=300):
        return lambda f: f
    def cache_suggestions(timeout=600):
        return lambda f: f

from api import serializer as api_serializer
from api import models as api_models
from userauths.models import User, Profile, OrganizationUnit, Position, UsedSSOToken

from rest_framework_simplejwt.views import TokenObtainPairView
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework import generics, status, viewsets
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.exceptions import PermissionDenied
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework.response import Response
from rest_framework.decorators import api_view, permission_classes, APIView
from rest_framework.pagination import PageNumberPagination

from api.permissions import IsAdminUser, IsOwnerOrStaff
from api.serializer import MyTokenObtainPairSerializer
from api.version import APP_VERSION, APP_NAME

import random
from decimal import Decimal
import requests

import logging
logger = logging.getLogger('api')
security_logger = logging.getLogger('security')
from datetime import datetime, timedelta
from django.utils.dateparse import parse_datetime
import base64
import hashlib
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes
from cryptography.hazmat.primitives import padding

from django.core.files.storage import default_storage
import os
import re
from urllib.parse import urlparse, urlunparse, parse_qsl, urlencode
try:
    from moviepy.editor import VideoFileClip
except ImportError:
    VideoFileClip = None
from django.core.files.base import ContentFile
import math
from rest_framework.parsers import MultiPartParser, FormParser
from drf_yasg.utils import swagger_auto_schema
from drf_yasg import openapi

from api.views.helpers import _SYNC_STATE, reset_sync_state, update_sync_state, get_sync_state, csrf_failure, generate_tokens_with_role


@method_decorator(csrf_exempt, name='dispatch')
class TeacherCourseDetailAPIView(generics.RetrieveDestroyAPIView):
    """
    Teacher Course Detail API (Retrieve/Delete)
    
    [*] PHASE 4.76 FIX: Enforces draft-only editing for published courses
    
    When instructor tries to edit a published course:
    1. Returns draft version info if it exists
    2. Creates draft version if it doesn't exist
    3. Returns error if trying to edit published course directly
    
    This ensures published courses are always read-only at the database level.
    """
    serializer_class = api_serializer.CourseEditSerializer
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def get_serializer_class(self):
        if self.request.query_params.get('mode') == 'evaluation':
            return api_serializer.TeacherCourseEvaluationHeaderSerializer
        return api_serializer.CourseEditSerializer

    def get_object(self):
        course_id = self.kwargs['course_id']
        try:
            qs = api_models.Course.objects.select_related(
                'category',
                'teacher',
                'teacher__user',
                'parent_course',
            )
            if self.request.query_params.get('mode') != 'evaluation':
                qs = qs.prefetch_related(
                    'curriculum__variant_items',
                    'quizzes__questions__choices',
                    'quizzes__questions__variant',
                    'games',
                    'features',
                    'requirements',
                    'learning_outcomes',
                    'tags',
                    'published_copies__category',
                    'published_copies__curriculum__variant_items',
                    'published_copies__quizzes__questions__choices',
                    'published_copies__games',
                    'published_copies__features',
                    'published_copies__requirements',
                    'published_copies__learning_outcomes',
                )
            if str(course_id).isdigit():
                course = qs.filter(Q(course_id=str(course_id)) | Q(id=int(course_id))).first()
                if course is None:
                    raise api_models.Course.DoesNotExist
            else:
                course = qs.get(course_id=course_id)
            
            # 🔒 FIX: Pastikan user yang login adalah pemilik kursus ini (atau admin)
            user = self.request.user
            is_admin = (
                getattr(user, 'is_admin', False) or 
                getattr(user, 'is_staff', False) or 
                getattr(user, 'current_role', '') == 'admin' or 
                getattr(user, 'role', '') == 'admin'
            )
            if not is_admin and (not course.teacher or course.teacher.user != user):
                from rest_framework.exceptions import PermissionDenied
                raise PermissionDenied("Akses ditolak. Anda tidak memiliki izin memodifikasi kursus ini.")

            # [*] PHASE 4.76: CRITICAL - Enforce draft-only editing
            # If trying to edit a published course, return error
            # Instructor must use "Edit Versi Terbaru" to create a draft first
            if course.is_published_version:
                # 🔒 SECURITY: Use logging instead of print
                is_for_edit = self.request.query_params.get('for_edit') == 'true'
                import logging
                logger = logging.getLogger('api')
                if is_for_edit:
                    logger.warning(f"[Teacher Course Detail] [FAIL] Attempt to edit published course directly: {course.title}")
                else:
                    logger.info(f"[Teacher Course Detail] [OK] Loading published course for viewing/evaluation: {course.title}")
                # Return course with signal (will be handled in get method)
                setattr(course, '_is_published_version_attempt', True)
                return course
            
            # Check if this is a draft of a published course
            if course.parent_course and course.parent_course.is_published_version:
                # 🔒 SECURITY: Use logging instead of print
                import logging
                logger = logging.getLogger('api')
                logger.info(f"[Teacher Course Detail] [OK] Loading draft revision for editing: {course.title}")
                return course
            
            # Regular draft course
            return course
            
        except api_models.Course.DoesNotExist:
            from rest_framework.exceptions import NotFound
            raise NotFound(f"Course with ID {course_id} does not exist")
    
    def get(self, request, *args, **kwargs):
        """[*] PHASE 4.76: Override get to handle published course error properly"""
        try:
            course = self.get_object()
            
            # Check if this is a published course access attempt for editing
            is_view_mode = (
                request.query_params.get('mode') in ['view', 'readonly', 'evaluation']
                or request.query_params.get('readonly') == 'true'
                or request.query_params.get('view_only') == 'true'
            )
            is_for_edit = request.query_params.get('for_edit') == 'true'
            
            # Block direct editing of published course (instructors must create draft)
            # Allow read-only operations such as course evaluation, gamification preview, review, etc.
            if hasattr(course, '_is_published_version_attempt') and course._is_published_version_attempt:
                if is_for_edit:
                    return Response({
                        "detail": {
                            "error": "Cannot edit published course directly",
                            "message": "Untuk mengedit kursus yang sudah dipublikasikan, gunakan tombol 'Edit Versi Terbaru' untuk membuat draft editing.",
                            "action": "edit_published",
                            "published_course_id": str(course.course_id)
                        }
                    }, status=status.HTTP_403_FORBIDDEN)

            if request.query_params.get('mode') == 'evaluation':
                from django.core.cache import cache
                cache_key = f"teacher_course_eval_header:v1:{course.course_id}"
                cached = cache.get(cache_key)
                if cached is not None:
                    return Response(cached, status=status.HTTP_200_OK)
                data = self.get_serializer(course).data
                cache.set(cache_key, data, timeout=120)
                return Response(data, status=status.HTTP_200_OK)

            serializer = self.get_serializer(course)
            return Response(serializer.data, status=status.HTTP_200_OK)
            
        except Exception as e:
            print(f"Error in TeacherCourseDetailAPIView.get: {e}")
            import traceback
            traceback.print_exc()
            
            if hasattr(e, 'detail'):
                return Response(
                    {"detail": e.detail}, 
                    status=getattr(e, 'status_code', status.HTTP_400_BAD_REQUEST)
                )
            
            return Response(
                {"detail": "Failed to retrieve course"}, 
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )

    def destroy(self, request, *args, **kwargs):
        """[*] PHASE 4.76: Prevent direct deletion of published courses"""
        course = self.get_object()
        if course.is_published_version:
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("Kursus yang sudah dipublikasikan tidak dapat dihapus secara langsung.")
        return super().destroy(request, *args, **kwargs)
            
    def retrieve(self, request, *args, **kwargs):
        try:
            instance = self.get_object()
            serializer = self.get_serializer(instance)
            return Response(serializer.data, status=status.HTTP_200_OK)
        except Exception as e:
            print(f"Error retrieving course {self.kwargs.get('course_id')}: {e}")
            import traceback
            traceback.print_exc()
            
            # If it's a permission denied error, return the custom error response
            if hasattr(e, 'detail') and isinstance(e.detail, dict):
                return Response(e.detail, status=status.HTTP_403_FORBIDDEN)
            
            return Response(
                {"error": f"Failed to retrieve course: {str(e)}"}, 
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )
    
    def destroy(self, request, *args, **kwargs):
        try:
            course = self.get_object()
            course_title = course.title
            course_id = course.course_id
            
            # Log the deletion
            print(f"Deleting course: {course_title} (ID: {course_id})")
            
            # ✨ PHASE 4.101: DELETE COURSE FILES BEFORE DELETING COURSE
            # Prevent orphaned files in storage
            if course.image:
                print(f"[Memory Cleanup] Deleting course image: {course.image}")
                delete_orphaned_file(course.image)
            
            if course.file:
                print(f"[Memory Cleanup] Deleting course file: {course.file}")
                delete_orphaned_file(course.file)
            
            # Delete the course (this will cascade delete related objects due to model relationships)
            course.delete()
            
            return Response({
                "success": True,
                "message": f"Course '{course_title}' has been successfully deleted",
                "course_id": str(course_id)
            }, status=status.HTTP_200_OK)
            
        except api_models.Course.DoesNotExist:
            return Response({
                "success": False,
                "error": "Course not found. It may have already been deleted."
            }, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            print(f"Error deleting course {self.kwargs.get('course_id')}: {e}")
            import traceback
            traceback.print_exc()
            return Response({
                "success": False,
                "error": f"Failed to delete course: {str(e)}"
            }, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    


def _parse_teacher_id(raw_id):
    """Safely parse teacher_id route kwarg; returns positive int or None."""
    if raw_id is None:
        return None
    s = str(raw_id).strip()
    if s.isdigit():
        val = int(s)
        return val if val > 0 else None
    return None


class TeacherSummaryAPIView(generics.ListAPIView):
    """
    Teacher Summary API (Mengatasi Temuan Pentest H-01 IDOR)
    Optimized: single SQL DISTINCT count + Redis cache (Zero N+1).
    """
    serializer_class = api_serializer.TeacherSummarySerializer
    permission_classes = [IsAuthenticated, IsOwnerOrStaff]
    authentication_classes = [JWTAuthentication]

    def get_queryset(self):
        from django.core.cache import cache

        teacher_id = _parse_teacher_id(self.kwargs.get('teacher_id'))
        empty_summary = [{"total_courses": 0, "total_students": 0, "average_rating": 0.0, "total_reviews": 0}]
        if not teacher_id:
            return empty_summary

        cache_key = f"teacher_summary:v1:{teacher_id}"
        cached = cache.get(cache_key)
        if cached is not None:
            return cached

        try:
            teacher = api_models.Teacher.objects.get(id=teacher_id)
        except api_models.Teacher.DoesNotExist:
            return empty_summary

        total_courses = api_models.Course.objects.filter(
            teacher=teacher,
            is_published_version=False,
            parent_course__isnull=True,
        ).count()

        total_students = (
            api_models.EnrolledCourse.objects.filter(
                Q(teacher=teacher) | Q(course__teacher=teacher),
                user_id__isnull=False,
            )
            .values('user_id')
            .distinct()
            .count()
        )

        review_agg = api_models.Review.objects.filter(
            course__teacher=teacher,
            active=True,
        ).aggregate(avg_r=Avg('rating'), cnt=Count('id'))

        result = [{
            "total_courses": total_courses,
            "total_students": total_students,
            "average_rating": round(float(review_agg['avg_r']), 1) if review_agg['avg_r'] is not None else 0.0,
            "total_reviews": int(review_agg['cnt'] or 0),
        }]
        cache.set(cache_key, result, timeout=120)
        return result

    def list(self, request, *args, **kwargs):
        queryset = self.get_queryset()
        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)


class OptionalTeacherCoursePagination(PageNumberPagination):
    """Paginate teacher courses only when page or page_size query param is provided."""
    page_size = 20
    page_size_query_param = 'page_size'
    max_page_size = 100

    def paginate_queryset(self, queryset, request, view=None):
        if 'page' not in request.query_params and 'page_size' not in request.query_params:
            return None
        return super().paginate_queryset(queryset, request, view=view)


class TeacherCourseListAPIView(generics.ListAPIView):
    """
    Teacher Draft Course List API (Mengatasi Temuan Pentest H-01 IDOR)
    Optimized: bulk preloads for ?view=dashboard (Zero N+1) + optional pagination.
    """
    serializer_class = api_serializer.CourseSerializer
    permission_classes = [IsAuthenticated, IsOwnerOrStaff]
    authentication_classes = [JWTAuthentication]
    pagination_class = OptionalTeacherCoursePagination

    def get_serializer_class(self):
        if self.request.query_params.get('view') == 'dashboard':
            return api_serializer.TeacherCourseDashboardSerializer
        return api_serializer.CourseSerializer

    def get_queryset(self):
        teacher_id = _parse_teacher_id(self.kwargs.get('teacher_id'))
        if not teacher_id:
            return api_models.Course.objects.none()

        try:
            teacher = api_models.Teacher.objects.get(id=teacher_id)
            qs = api_models.Course.objects.filter(
                teacher=teacher,
                is_published_version=False,
                parent_course__isnull=True,
            ).select_related('category', 'teacher', 'teacher__user')

            search = (self.request.query_params.get('search') or '').strip()
            if search:
                qs = qs.filter(
                    Q(title__icontains=search)
                    | Q(category__title__icontains=search)
                    | Q(level__icontains=search)
                )

            status_param = (self.request.query_params.get('status') or '').strip()
            if status_param and status_param.lower() != 'all':
                if status_param == 'Rejected':
                    qs = qs.filter(Q(platform_status='Rejected') | (Q(rejection_reason__isnull=False) & ~Q(rejection_reason='')))
                elif status_param == 'Review':
                    qs = qs.filter(Q(platform_status='Review') | Q(teacher_course_status='Review')).exclude(platform_status='Rejected')
                elif status_param == 'Published':
                    qs = qs.filter(Q(platform_status='Published') | Q(is_published_version=True)).exclude(
                        Q(platform_status__in=['Rejected', 'Review']) | Q(teacher_course_status='Review')
                    )
                elif status_param == 'Draft':
                    qs = qs.filter(Q(platform_status='Draft') | Q(teacher_course_status='Draft')).exclude(
                        Q(platform_status__in=['Rejected', 'Review', 'Published']) | Q(teacher_course_status='Review')
                    )

            level_param = (self.request.query_params.get('level') or '').strip()
            if level_param and level_param.lower() != 'all':
                qs = qs.filter(level__iexact=level_param)

            sort_param = (self.request.query_params.get('sort') or 'newest').strip()
            if sort_param == 'oldest':
                qs = qs.order_by('date')
            elif sort_param == 'title_asc':
                qs = qs.order_by('title')
            elif sort_param == 'title_desc':
                qs = qs.order_by('-title')
            elif sort_param == 'students_desc':
                qs = qs.annotate(
                    _enr_direct=Count('enrolledcourse', distinct=True),
                    _enr_pub=Count('published_copies__enrolledcourse', distinct=True),
                ).order_by(-(F('_enr_direct') + F('_enr_pub')), '-date')
            else:
                qs = qs.order_by('-date')

            return qs
        except api_models.Teacher.DoesNotExist:
            return api_models.Course.objects.none()

    def _build_teacher_courses_summary(self, teacher_id):
        from django.core.cache import cache
        cache_key = f"teacher_courses_summary:v1:{teacher_id}"
        cached = cache.get(cache_key)
        if cached is not None:
            return cached

        base_courses = list(
            api_models.Course.objects.filter(
                teacher_id=teacher_id,
                is_published_version=False,
                parent_course__isnull=True,
            ).values('id', 'platform_status', 'teacher_course_status', 'is_published_version', 'rejection_reason')
        )
        total_courses = len(base_courses)
        if total_courses == 0:
            summary = {
                'totalCourses': 0,
                'publishedCourses': 0,
                'draftCourses': 0,
                'totalStudents': 0,
                'avgCompletionRate': 0,
                'totalPendingIntegrity': 0,
            }
            cache.set(cache_key, summary, timeout=60)
            return summary

        parent_ids = [c['id'] for c in base_courses]
        published_ids = set()
        published_count = 0
        draft_count = 0
        for c in base_courses:
            has_rej = bool(c['rejection_reason']) or c['platform_status'] == 'Rejected'
            is_rev = (not has_rej) and (c['platform_status'] == 'Review' or c['teacher_course_status'] == 'Review')
            is_pub = (not has_rej) and (not is_rev) and (c['platform_status'] == 'Published' or c['is_published_version'])
            if is_pub:
                published_count += 1
                published_ids.add(c['id'])
            elif has_rej or is_rev or c['platform_status'] == 'Draft' or c['teacher_course_status'] == 'Draft':
                draft_count += 1

        copy_to_parent = {cid: cid for cid in parent_ids}
        all_related_ids = set(parent_ids)
        for copy_id, parent_id in api_models.Course.objects.filter(
            parent_course_id__in=parent_ids
        ).values_list('id', 'parent_course_id'):
            copy_to_parent[copy_id] = parent_id
            all_related_ids.add(copy_id)

        cert_by_cid = dict(
            api_models.Certificate.objects.filter(course_id__in=all_related_ids)
            .values('course_id')
            .annotate(c=Count('user_id', distinct=True))
            .values_list('course_id', 'c')
        )
        enr_agg = (
            api_models.EnrolledCourse.objects.filter(course_id__in=all_related_ids)
            .values('course_id')
            .annotate(
                total_cnt=Count('id'),
                grad_cnt=Count('id', filter=Q(cached_completion_percentage__gte=100.0)),
                pending_cnt=Count('id', filter=Q(integrity_status='pending_review')),
            )
        )
        total_students = 0
        total_published_students = 0
        total_graduated = 0
        total_pending_integrity = 0
        for row in enr_agg:
            cid_row = row['course_id']
            p_cid = copy_to_parent.get(cid_row)
            t_cnt = row['total_cnt'] or 0
            total_students += t_cnt
            if p_cid in published_ids:
                total_published_students += t_cnt
                total_graduated += min(t_cnt, max(row['grad_cnt'] or 0, cert_by_cid.get(cid_row, 0)))
                total_pending_integrity += row['pending_cnt'] or 0

        avg_completion_rate = round((total_graduated / total_published_students) * 100) if total_published_students > 0 else 0
        summary = {
            'totalCourses': total_courses,
            'publishedCourses': published_count,
            'draftCourses': draft_count,
            'totalStudents': total_students,
            'avgCompletionRate': avg_completion_rate,
            'totalPendingIntegrity': total_pending_integrity,
        }
        cache.set(cache_key, summary, timeout=60)
        return summary

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        target_courses = list(page) if page is not None else list(queryset)

        serializer_context = self.get_serializer_context()
        if request.query_params.get('view') == 'dashboard' and target_courses:
            from api.views.admin_views import AdminCourseListAPIView
            serializer_context['admin_course_preloads'] = AdminCourseListAPIView()._build_admin_course_preloads(target_courses)

        serializer = self.get_serializer(target_courses, many=True, context=serializer_context)
        if page is not None:
            resp = self.get_paginated_response(serializer.data)
            if request.query_params.get('view') == 'dashboard':
                teacher_id = _parse_teacher_id(self.kwargs.get('teacher_id'))
                resp.data['summary'] = self._build_teacher_courses_summary(teacher_id) if teacher_id else {}
            return resp
        return Response(serializer.data)



# ✨ PHASE 4.77+: New endpoint for public instructor profile page
class TeacherPublishedCoursesAPIView(generics.ListAPIView):
    """
    Returns PUBLISHED courses for a teacher (for public profile display)
    
    Different from TeacherCourseListAPIView which returns draft courses for instructor dashboard.
    This endpoint is specifically for the public instructor profile page.
    Uses lightweight CourseListSerializer to avoid deep nested serialization (students,
    curriculum, quizzes, completed_lesson) and N+1 queries.
    """
    serializer_class = api_serializer.CourseListSerializer
    permission_classes = [AllowAny]
    pagination_class = None  # Direct array response

    def get_queryset(self):
        teacher_id = self.kwargs['teacher_id']
        
        # Handle case where teacher_id is 0 or invalid
        if not teacher_id or teacher_id == 0:
            return api_models.Course.objects.none()
        
        if not api_models.Teacher.objects.filter(id=teacher_id).exists():
            return api_models.Course.objects.none()

        # ✨ PHASE 4.77: Return PUBLISHED courses (visible to students)
        # - is_published_version=True: Only published versions
        # These are the courses students can enroll in and see on the public profile
        return api_models.Course.objects.filter(
            teacher_id=teacher_id,
            is_published_version=True,  # Only published courses
            platform_status='Published'  # Ensure they're actually published
        ).select_related(
            'category',
            'teacher',
            'teacher__user',
            'parent_course',
        ).order_by('-date')



class TeacherReviewListAPIView(generics.ListAPIView):
    serializer_class = api_serializer.ReviewSerializer
    permission_classes = [AllowAny]

    def get_queryset(self):
        teacher_id = _parse_teacher_id(self.kwargs.get('teacher_id'))
        if not teacher_id:
            return api_models.Review.objects.none()

        try:
            teacher = api_models.Teacher.objects.get(id=teacher_id)
            return (
                api_models.Review.objects.filter(course__teacher=teacher)
                .select_related('user', 'user__profile', 'course')
                .order_by('-date')
            )
        except api_models.Teacher.DoesNotExist:
            return api_models.Review.objects.none()

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        limit = request.query_params.get('limit')
        if limit and str(limit).isdigit() and int(limit) > 0:
            limited_qs = queryset[:min(int(limit), 100)]
            serializer = self.get_serializer(limited_qs, many=True)
            return Response(serializer.data)
        return super().list(request, *args, **kwargs)
    


@method_decorator(csrf_exempt, name='dispatch')
class TeacherReviewDetailAPIView(generics.RetrieveUpdateAPIView):
    """
    Teacher Review Detail API
    
    CSRF exempt because:
    - Uses JWT authentication for teacher operations
    - Review updates validated by serializer
    - Public endpoint for teacher dashboard
    """
    serializer_class = api_serializer.ReviewSerializer
    permission_classes = [IsAuthenticated, IsOwnerOrStaff]
    authentication_classes = [JWTAuthentication]

    def get_object(self):
        teacher_id = self.kwargs['teacher_id']
        review_id = self.kwargs['review_id']
        
        # Handle case where teacher_id is 0 or invalid
        if not teacher_id or teacher_id == 0:
            from rest_framework.exceptions import NotFound
            raise NotFound('Teacher not found')
        
        try:
            teacher = api_models.Teacher.objects.get(id=teacher_id)
            return api_models.Review.objects.get(course__teacher=teacher, id=review_id)
        except api_models.Teacher.DoesNotExist:
            from rest_framework.exceptions import NotFound
            raise NotFound('Teacher not found')



# ✨ PHASE 4.210: Review Abuse Report API
class ReviewAbuseReportAPIView(generics.CreateAPIView):
    """
    Report a review for abuse
    
    Allows instructors to report inappropriate student reviews to admins
    """
    serializer_class = api_serializer.ReviewAbuseSerializer
    permission_classes = [AllowAny]
    
    def create(self, request, *args, **kwargs):
        try:
            review_id = self.kwargs.get('review_id')
            
            try:
                review = api_models.Review.objects.get(id=review_id)
            except api_models.Review.DoesNotExist:
                return Response(
                    {'error': 'Ulasan tidak ditemukan'},
                    status=status.HTTP_404_NOT_FOUND
                )
            
            # Get the current user (teacher)
            user_id = request.data.get('reported_by')
            
            try:
                user = User.objects.get(id=user_id)
            except User.DoesNotExist:
                return Response(
                    {'error': 'Pengguna tidak ditemukan'},
                    status=status.HTTP_404_NOT_FOUND
                )
            
            # Check if user already reported this review
            existing_report = api_models.ReviewAbuse.objects.filter(
                review=review,
                reported_by=user
            ).exists()
            
            if existing_report:
                return Response(
                    {'error': 'Anda sudah melaporkan review ini sebelumnya'},
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            # Create the abuse report
            serializer = self.get_serializer(data=request.data)
            serializer.is_valid(raise_exception=True)
            serializer.save(review=review, reported_by=user)
            
            return Response(
                {
                    'success': True,
                    'message': 'Laporan penyalahgunaan berhasil dikirim ke Admin',
                    'data': serializer.data
                },
                status=status.HTTP_201_CREATED
            )
        except api_models.ReviewAbuse.DoesNotExist:
            return Response(
                {'error': 'Database belum siap. Hubungi Administrator.'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )
        except Exception as e:
            import traceback
            traceback.print_exc()
            return Response(
                {'error': f'Terjadi kesalahan server: {str(e)}'},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )



# ✨ PHASE 4.210: Teacher Abuse Reports - View submitted abuse reports
class TeacherAbuseReportsAPIView(generics.ListAPIView):
    """
    List all abuse reports submitted by a teacher
    """
    serializer_class = api_serializer.ReviewAbuseSerializer
    permission_classes = [AllowAny]
    
    def get_queryset(self):
        teacher_id = self.kwargs.get('teacher_id')
        
        try:
            teacher = api_models.Teacher.objects.get(id=teacher_id)
            user = teacher.user
            return api_models.ReviewAbuse.objects.filter(reported_by=user).select_related('review', 'reviewed_by')
        except api_models.Teacher.DoesNotExist:
            return api_models.ReviewAbuse.objects.none()



# ✨ PHASE 4.210: Teacher Update Abuse Report - Allow instructors to update their own reports
class TeacherAbuseReportDetailAPIView(generics.UpdateAPIView):
    """
    Allow teachers to update their own abuse reports
    """
    serializer_class = api_serializer.ReviewAbuseSerializer
    permission_classes = [IsAuthenticated]  # Require authentication
    lookup_field = 'id'
    
    def get_queryset(self):
        # Only allow teachers to update their own reports
        return api_models.ReviewAbuse.objects.filter(reported_by=self.request.user).select_related('review', 'reported_by', 'reviewed_by')
    
    def update(self, request, *args, **kwargs):
        report = self.get_object()
        
        # Allow updating reason and description if status is pending, reviewed, or dismissed
        # Teachers can update their report at any stage except if action was already taken
        if report.status not in ['pending', 'dismissed', 'reviewed']:
            return Response(
                {"error": "Laporan dengan status 'Action Taken' tidak dapat diperbarui. Hubungi admin untuk informasi lebih lanjut."},
                status=400
            )
        
        # Update only allowed fields
        reason = request.data.get('reason')
        description = request.data.get('description')
        
        if reason:
            report.reason = reason
        if description is not None:
            report.description = description
        
        # Reset status to pending when resubmitting
        report.status = 'pending'
        report.reviewed_by = None
        report.reviewed_at = None
        report.review_notes = ''
        
        report.save()
        
        serializer = self.get_serializer(report)
        return Response(serializer.data)



# ✨ PHASE 4.210: Teacher Close Abuse Report - Allow instructors to mark report as resolved
class TeacherAbuseReportCloseAPIView(generics.UpdateAPIView):
    """
    Allow teachers to mark their abuse reports as resolved/closed
    """
    serializer_class = api_serializer.ReviewAbuseSerializer
    permission_classes = [IsAuthenticated]
    lookup_field = 'id'
    
    def get_queryset(self):
        # Only allow teachers to close their own reports
        return api_models.ReviewAbuse.objects.filter(reported_by=self.request.user).select_related('review', 'reported_by', 'reviewed_by')
    
    def update(self, request, *args, **kwargs):
        from django.utils import timezone
        from rest_framework.response import Response
        
        report = self.get_object()
        
        # Check if already closed
        if report.closed_by_reporter:
            return Response(
                {"error": "Laporan ini sudah ditandai sebagai selesai"},
                status=400
            )
        
        # Mark as closed
        report.closed_by_reporter = True
        report.closed_by_reporter_at = timezone.now()
        report.save()
        
        serializer = self.get_serializer(report)
        return Response(serializer.data)



class TeacherStudentsListAPIView(viewsets.ViewSet):
    permission_classes = [IsAuthenticated, IsOwnerOrStaff]
    authentication_classes = [JWTAuthentication]
    
    def list(self, request, teacher_id=None):
        try:
            parsed_teacher_id = _parse_teacher_id(teacher_id)
            if not parsed_teacher_id:
                return Response([])

            teacher = api_models.Teacher.objects.get(id=parsed_teacher_id)

            enrolled_courses = (
                api_models.EnrolledCourse.objects
                .filter(Q(teacher=teacher) | Q(course__teacher=teacher), user_id__isnull=False)
                .select_related('course', 'user', 'user__profile', 'user__profile__organization_unit', 'user__profile__position')
                .order_by('-date')
            )
            limit_param = request.query_params.get('limit')
            if limit_param and str(limit_param).isdigit() and int(limit_param) > 0:
                # Fetch bounded rows in SQL when dashboard only needs recent students
                enrolled_courses = enrolled_courses[:min(int(limit_param) * 3, 500)]
            
            students_map = {}
            for ec in enrolled_courses:
                if not ec.user_id:
                    continue
                user = ec.user
                if not user:
                    continue
                
                uid = user.id
                if uid not in students_map:
                    # Resolve full name
                    full_name = None
                    image_url = None
                    country = None
                    unit_kerja = None
                    position_name = None
                    
                    profile = getattr(user, 'profile', None)
                    if profile:
                        full_name = profile.full_name or None
                        country = profile.country or None
                        image_url = resolve_profile_avatar_url(profile=profile, request=request)
                        if getattr(profile, 'organization_unit', None):
                            unit_kerja = profile.organization_unit.name
                        if getattr(profile, 'position', None):
                            position_name = profile.position.name
                    
                    if not full_name:
                        if getattr(user, 'full_name', None):
                            full_name = user.full_name
                        elif getattr(user, 'username', None):
                            full_name = user.username
                        elif user.first_name or user.last_name:
                            full_name = f"{user.first_name} {user.last_name}".strip()
                        elif user.email:
                            full_name = user.email.split('@')[0]
                        else:
                            full_name = f"Student {user.id}"
                    
                    students_map[uid] = {
                        "user_id": user.id,
                        "full_name": full_name,
                        "image": image_url,
                        "country": country,
                        "unit_kerja": unit_kerja or country,
                        "position": position_name,
                        "nip": getattr(user, 'nip', None),
                        "date": ec.date,
                        "email": user.email if getattr(user, 'email', None) else None,
                        "courses": []
                    }
                
                # Append course if not already added
                if ec.course:
                    if not any(c.get('id') == ec.course.id for c in students_map[uid]['courses']):
                        students_map[uid]['courses'].append({
                            "id": ec.course.id,
                            "title": ec.course.title,
                            "date": ec.date,
                            "enrollment_id": ec.enrollment_id
                        })

            students = list(students_map.values())
            for s in students:
                s['courses_count'] = len(s['courses'])

            if limit_param and str(limit_param).isdigit() and int(limit_param) > 0:
                students = students[:min(int(limit_param), 100)]

            return Response(students)
        except api_models.Teacher.DoesNotExist:
            return Response({'error': 'Teacher not found'}, status=404)
        except Exception as e:
            print(f"Error in TeacherStudentsListAPIView: {str(e)}")
            import traceback
            traceback.print_exc()
            return Response({'error': str(e)}, status=500)



class TeacherBestSellingCourseAPIView(viewsets.ViewSet):
    permission_classes = [IsAuthenticated, IsOwnerOrStaff]
    authentication_classes = [JWTAuthentication]

    def list(self, request, teacher_id=None):
        try:
            parsed_teacher_id = _parse_teacher_id(teacher_id)
            if not parsed_teacher_id:
                return Response([])

            from django.core.cache import cache
            from api.url_utils import clean_and_process_image_url

            limit_param = request.query_params.get('limit')
            limit_val = min(int(limit_param), 100) if (limit_param and str(limit_param).isdigit() and int(limit_param) > 0) else None

            cache_key = f"teacher_best_courses:v1:{parsed_teacher_id}:{limit_val or 'all'}"
            cached = cache.get(cache_key)
            if cached is not None:
                return Response(cached)

            teacher = api_models.Teacher.objects.get(id=parsed_teacher_id)
            courses = list(
                api_models.Course.objects.filter(
                    teacher=teacher,
                    is_published_version=False,
                    parent_course__isnull=True,
                )
            )
            if not courses:
                cache.set(cache_key, [], timeout=120)
                return Response([])

            course_ids = [c.id for c in courses]

            # Include published copies so enrollments & reviews on published versions roll up accurately
            copy_to_parent = {cid: cid for cid in course_ids}
            all_related_ids = set(course_ids)
            for copy_id, parent_id in api_models.Course.objects.filter(
                parent_course_id__in=course_ids
            ).values_list('id', 'parent_course_id'):
                copy_to_parent[copy_id] = parent_id
                all_related_ids.add(copy_id)

            # 1. Bulk sales counts (working + published copies)
            sales_map = {cid: 0 for cid in course_ids}
            for cid, cnt in (
                api_models.EnrolledCourse.objects.filter(course_id__in=all_related_ids)
                .values('course_id')
                .annotate(c=Count('id'))
                .values_list('course_id', 'c')
            ):
                parent_cid = copy_to_parent.get(cid)
                if parent_cid is not None:
                    sales_map[parent_cid] += cnt or 0

            # 2. Bulk average ratings (working + published copies)
            rating_sum_map = {cid: 0.0 for cid in course_ids}
            rating_cnt_map = {cid: 0 for cid in course_ids}
            for cid, cnt, total_r in (
                api_models.Review.objects.filter(course_id__in=all_related_ids, active=True)
                .values('course_id')
                .annotate(c=Count('id'), s=Sum('rating'))
                .values_list('course_id', 'c', 's')
            ):
                parent_cid = copy_to_parent.get(cid)
                if parent_cid is not None:
                    rating_cnt_map[parent_cid] += cnt or 0
                    rating_sum_map[parent_cid] += float(total_r or 0)

            # 3. Bulk lecture durations
            lectures_map = {cid: [] for cid in course_ids}
            for cid, dur in api_models.VariantItem.objects.filter(
                variant__course_id__in=course_ids
            ).values_list('variant__course_id', 'duration'):
                if dur is not None:
                    total_seconds = int(dur.total_seconds())
                    minutes, seconds = divmod(total_seconds, 60)
                    content_dur = f"{minutes}m {seconds}s"
                else:
                    content_dur = "0m 0s"
                lectures_map[cid].append({'content_duration': content_dur})

            courses_with_sales = []
            for course in courses:
                cid = course.id
                sales = sales_map.get(cid, 0)
                r_cnt = rating_cnt_map.get(cid, 0)
                avg_rating = round(rating_sum_map[cid] / r_cnt, 1) if r_cnt > 0 else 0
                courses_with_sales.append({
                    'id': cid,
                    'course_id': course.course_id,
                    'image': clean_and_process_image_url(course.image),
                    'title': course.title if course.title else 'Untitled Course',
                    'sales': sales,
                    'students_count': sales,
                    'students': {'length': sales},
                    'average_rating': avg_rating,
                    'total_jam_pelatihan': getattr(course, 'total_jam_pelatihan', 0) or 0,
                    'lectures': lectures_map.get(cid, []),
                })

            courses_with_sales.sort(key=lambda x: x['sales'], reverse=True)
            if limit_val is not None:
                courses_with_sales = courses_with_sales[:limit_val]

            cache.set(cache_key, courses_with_sales, timeout=120)
            return Response(courses_with_sales)
        except api_models.Teacher.DoesNotExist:
            return Response({'error': 'Teacher not found'}, status=404)
        except Exception as e:
            return Response({'error': str(e)}, status=500)
    


class TeacherCourseOrdersListAPIView(generics.ListAPIView):
    # Changed to use EnrolledCourse instead of CartOrder
    serializer_class = api_serializer.EnrolledCourseSerializer
    permission_classes = [IsAuthenticated, IsOwnerOrStaff]
    authentication_classes = [JWTAuthentication]

    def get_queryset(self):
        teacher_id = self.kwargs['teacher_id']
        
        # Handle case where teacher_id is 0 or invalid
        if not teacher_id or teacher_id == 0:
            return api_models.EnrolledCourse.objects.none()
        
        try:
            teacher = api_models.Teacher.objects.get(id=teacher_id)
            return api_models.EnrolledCourse.objects.filter(teacher=teacher)
        except api_models.Teacher.DoesNotExist:
            return api_models.EnrolledCourse.objects.none()



class TeacherQAPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = 'page_size'
    max_page_size = 100


class TeacherQuestionAnswerListAPIView(generics.ListAPIView):
    serializer_class = api_serializer.Question_AnswerSerializer
    permission_classes = [IsAuthenticated, IsOwnerOrStaff]
    authentication_classes = [JWTAuthentication]
    pagination_class = TeacherQAPagination

    def get_queryset(self):
        from django.db.models import Prefetch
        teacher_id = _parse_teacher_id(self.kwargs.get('teacher_id'))
        if not teacher_id:
            return api_models.Question_Answer.objects.none()

        try:
            teacher = api_models.Teacher.objects.get(id=teacher_id)
            qs = (
                api_models.Question_Answer.objects.filter(course__teacher=teacher)
                .select_related(
                    'user',
                    'user__profile',
                    'user__profile__organization_unit',
                    'user__profile__position',
                    'variant_item',
                    'variant_item__variant',
                    'course',
                    'course__teacher',
                )
                .prefetch_related(
                    Prefetch(
                        'reply_messages',
                        queryset=api_models.Question_Answer_Message.objects.select_related(
                            'user',
                            'user__profile',
                            'user__profile__organization_unit',
                            'user__profile__position',
                        ).order_by('date'),
                    )
                )
            )

            course_id_param = (self.request.query_params.get('course_id') or '').strip()
            if course_id_param:
                course_filter = (
                    Q(id=int(course_id_param)) | Q(course_id=course_id_param)
                    if course_id_param.isdigit()
                    else Q(course_id=course_id_param)
                )
                target_courses = list(
                    api_models.Course.objects.filter(teacher=teacher).filter(course_filter).values_list('id', 'parent_course_id')
                )
                if target_courses:
                    related_ids = set()
                    parent_ids = set()
                    for cid, pid in target_courses:
                        related_ids.add(cid)
                        if pid:
                            parent_ids.add(pid)
                            related_ids.add(pid)
                    copy_ids = api_models.Course.objects.filter(
                        Q(parent_course_id__in=related_ids | parent_ids)
                    ).values_list('id', flat=True)
                    related_ids.update(copy_ids)
                    qs = qs.filter(course_id__in=related_ids)
                else:
                    return api_models.Question_Answer.objects.none()

            search_param = (self.request.query_params.get('search') or '').strip()
            if search_param:
                qs = qs.filter(
                    Q(title__icontains=search_param)
                    | Q(user__full_name__icontains=search_param)
                )

            return qs.order_by('-date')
        except api_models.Teacher.DoesNotExist:
            return api_models.Question_Answer.objects.none()

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        target_items = list(page) if page is not None else list(queryset)

        serializer_context = self.get_serializer_context()
        if target_items:
            qa_ids = [q.id for q in target_items]
            course_ids = {q.course_id for q in target_items if q.course_id}

            likes_count_map = dict(
                api_models.Question_Answer_Like.objects.filter(question_id__in=qa_ids)
                .values('question_id')
                .annotate(c=Count('id'))
                .values_list('question_id', 'c')
            )
            serializer_context['likes_count_map'] = likes_count_map

            if request.user and request.user.is_authenticated:
                serializer_context['user_liked_ids'] = set(
                    api_models.Question_Answer_Like.objects.filter(
                        question_id__in=qa_ids, user=request.user
                    ).values_list('question_id', flat=True)
                )
                serializer_context['user_enrollment_map'] = dict(
                    api_models.EnrolledCourse.objects.filter(
                        user=request.user, course_id__in=course_ids
                    ).values_list('course_id', 'enrollment_id')
                )
            else:
                serializer_context['user_liked_ids'] = set()
                serializer_context['user_enrollment_map'] = {}

        serializer = self.get_serializer(target_items, many=True, context=serializer_context)
        if page is not None:
            return self.get_paginated_response(serializer.data)
        return Response(serializer.data)
    


class TeacherNotificationListAPIView(generics.ListAPIView):
    serializer_class = api_serializer.NotificationSerializer
    permission_classes = [IsAuthenticated, IsOwnerOrStaff]
    authentication_classes = [JWTAuthentication]

    def get_queryset(self):
        teacher_id = self.kwargs['teacher_id']
        
        # Handle case where teacher_id is 0 or invalid
        if not teacher_id or teacher_id == 0:
            return api_models.Notification.objects.none()
        
        try:
            teacher = api_models.Teacher.objects.get(id=teacher_id)
            # Return ALL notifications (both seen and unseen) - Phase 4.36
            return api_models.Notification.objects.filter(teacher=teacher).order_by('-date')
        except api_models.Teacher.DoesNotExist:
            return api_models.Notification.objects.none()
    


@method_decorator(csrf_exempt, name='dispatch')
class TeacherNotificationDetailAPIView(generics.RetrieveUpdateAPIView):
    """
    Teacher Notification Detail API
    
    CSRF exempt because:
    - Uses JWT authentication for teacher operations
    - Notification updates (mark as read) validated by serializer
    - Public endpoint for teacher dashboard
    """
    serializer_class = api_serializer.NotificationSerializer
    permission_classes = [IsAuthenticated, IsOwnerOrStaff]
    authentication_classes = [JWTAuthentication]

    def get_object(self):
        teacher_id = self.kwargs['teacher_id']
        noti_id = self.kwargs['noti_id']
        teacher = api_models.Teacher.objects.get(id=teacher_id)
        return api_models.Notification.objects.get(teacher=teacher, id=noti_id)




@method_decorator(csrf_exempt, name='dispatch')
class TeacherCreateFromProfileAPIView(APIView):
    """
    Teacher Profile Creation API
    
    Secured by JWT authentication and ownership validation
    """
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]
    
    def post(self, request):
        try:
            user_id = request.data.get('user_id')
            if not user_id:
                return Response({'error': 'User ID is required'}, status=status.HTTP_400_BAD_REQUEST)
            
            # 🔒 Validasi kepemilikan
            is_admin = getattr(request.user, 'is_admin', False) or getattr(request.user, 'is_staff', False)
            if str(request.user.id) != str(user_id) and not is_admin:
                return Response({'error': 'Akses ditolak. Anda tidak berhak membuat profil instruktur untuk user lain.'}, status=status.HTTP_403_FORBIDDEN)
            
            # Check if teacher already exists
            existing_teacher = api_models.Teacher.objects.filter(user_id=user_id).first()
            if existing_teacher:
                teacher_data = api_serializer.BasicTeacherSerializer(existing_teacher).data
                return Response({'teacher': teacher_data}, status=status.HTTP_200_OK)
            
            # Get user profile
            try:
                from userauths.models import Profile
                profile = Profile.objects.get(user_id=user_id)
            except Profile.DoesNotExist:
                return Response({'error': 'Profile not found'}, status=status.HTTP_404_NOT_FOUND)
            
            # Create teacher from profile
            teacher = api_models.Teacher.create_from_profile(profile.user)
            teacher_data = api_serializer.BasicTeacherSerializer(teacher).data
            
            return Response({
                'message': 'Teacher created successfully',
                'teacher': teacher_data
            }, status=status.HTTP_201_CREATED)
            
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)




class TeacherProfileAPIView(generics.RetrieveAPIView):
    """
    Teacher Profile API (Private Dashboard)
    
    Secured with:
    - JWT authentication (IsAuthenticated)
    - Anti-IDOR Object-Level Authorization:
      Hanya pemilik akun instruktur atau admin/staff yang berhak melihat profil internal instruktur.
    """
    serializer_class = api_serializer.BasicTeacherSerializer
    permission_classes = [IsAuthenticated, IsOwnerOrStaff]
    authentication_classes = [JWTAuthentication]
    
    def get_object(self):
        user_id = self.kwargs.get('user_id')
        request_user = self.request.user
        
        # 🔒 Anti-IDOR Check:
        # Hanya izinkan akses jika user mengakses profilnya sendiri atau admin/staff
        is_admin_or_staff = (
            request_user.is_staff or 
            getattr(request_user, 'is_admin', False) or 
            getattr(request_user, 'role', None) == 'admin'
        )
        if str(request_user.id) != str(user_id) and not is_admin_or_staff:
            security_logger.warning(
                f"[IDOR ATTEMPT] User {request_user.id} ({request_user.email}) "
                f"attempted unauthorized access to teacher profile of user_id={user_id}"
            )
            raise PermissionDenied("Anda tidak memiliki izin untuk mengakses profil instruktur ini.")
        
        teacher = api_models.Teacher.objects.filter(user_id=user_id).first()
        if not teacher:
            # If teacher doesn't exist, create one from profile
            try:
                from userauths.models import Profile
                profile = Profile.objects.get(user_id=user_id)
                teacher = api_models.Teacher.create_from_profile(profile.user)
            except Profile.DoesNotExist:
                raise Http404("Data instruktur tidak ditemukan.")
        return teacher




# [*] PHASE 4.43: Public Teacher Detail API - Get teacher by teacher_id (not user_id)
# This endpoint returns full teacher data including expertise for public instructor profiles
class TeacherDetailAPIView(generics.RetrieveAPIView):
    """
    Public Teacher Detail API
    
    URL: GET /api/v1/teacher/detail/<teacher_id>/
    Usage: Fetch teacher data including expertise for public instructor profiles
    Serializer: TeacherSerializer (includes expertise)
    Permission: AllowAny (public access)
    
    [*] PHASE 4.43: Added for public profile page to show expertise section
    """
    serializer_class = api_serializer.TeacherSerializer
    permission_classes = [AllowAny]
    
    def get_object(self):
        teacher_id = self.kwargs['teacher_id']
        
        try:
            teacher = api_models.Teacher.objects.get(id=teacher_id)
            return teacher
        except api_models.Teacher.DoesNotExist:
            from rest_framework.exceptions import NotFound
            raise NotFound(detail=f"Teacher with ID {teacher_id} not found")




@method_decorator(csrf_exempt, name='dispatch')
class TeacherProfileUpdateAPIView(APIView):
    """
    Teacher Profile Update API
    
    CSRF exempt because:
    - Uses JWT authentication for teacher operations
    - Secured by JWT token validation (IsAuthenticated)
    - Anti-IDOR Object-Level Authorization (IsOwnerOrStaff):
      Hanya pemilik akun instruktur atau admin/staff yang dapat mengubah data profil.
    """
    permission_classes = [IsAuthenticated, IsOwnerOrStaff]
    authentication_classes = [JWTAuthentication]
    
    def patch(self, request, user_id):
        try:
            if not user_id:
                return Response({'error': 'User ID is required'}, status=status.HTTP_400_BAD_REQUEST)
            
            request_user = request.user
            is_admin_or_staff = (
                request_user.is_staff or 
                getattr(request_user, 'is_admin', False) or 
                getattr(request_user, 'role', None) == 'admin'
            )
            if str(request_user.id) != str(user_id) and not is_admin_or_staff:
                security_logger.warning(
                    f"[IDOR ATTEMPT] User {request_user.id} ({request_user.email}) "
                    f"attempted unauthorized patch on teacher profile of user_id={user_id}"
                )
                return Response(
                    {'error': 'Anda tidak memiliki izin untuk mengubah profil instruktur ini.'},
                    status=status.HTTP_403_FORBIDDEN
                )
            
            # Get user to fetch actual full_name
            try:
                user = User.objects.get(id=user_id)
            except User.DoesNotExist:
                return Response({'error': 'User not found'}, status=status.HTTP_404_NOT_FOUND)
            
            # [*] PHASE 4.39: Get or create teacher with correct full_name from user
            teacher, created = api_models.Teacher.objects.get_or_create(
                user_id=user_id,
                defaults={'full_name': user.full_name}  # Get actual user's full_name, not placeholder
            )
            
            # Update teacher fields
            teacher_fields = ['bio', 'facebook', 'twitter', 'linkedin', 'youtube', 'instagram', 'tiktok', 'about']
            for field in teacher_fields:
                if field in request.data:
                    setattr(teacher, field, request.data[field])
            
            if 'country' in request.data and request.data['country'] is not None:
                setattr(teacher, 'country', request.data['country'])
            
            teacher.save()
            
            # Demographic and user fields update
            user_updated = False
            for u_field in ['full_name', 'phone', 'instansi_asal', 'pekerjaan', 'provinsi', 'kota_kabupaten']:
                if u_field in request.data and request.data[u_field] is not None:
                    setattr(user, u_field, request.data[u_field])
                    user_updated = True
            
            if 'country' in request.data and request.data['country'] is not None:
                user.negara = request.data['country']
                user_updated = True
                
            if user_updated:
                user.save()
            
            # ✨ Synchronize with userauths Profile to prevent data divergence
            try:
                from userauths.models import Profile
                user_profile = Profile.objects.filter(user=user).first()
                if user_profile:
                    user_profile._syncing = True
                    for field in teacher_fields:
                        if field in request.data:
                            setattr(user_profile, field, request.data[field])
                    for field in ['instansi_asal', 'pekerjaan', 'provinsi', 'kota_kabupaten']:
                        if field in request.data:
                            setattr(user_profile, field, request.data[field])
                    if 'country' in request.data:
                        user_profile.country = request.data['country']
                    user_profile.save()
            except Exception as pe:
                print(f"Error syncing Teacher update to Profile: {pe}")
            
            teacher_data = api_serializer.BasicTeacherSerializer(teacher).data
            
            return Response({
                'message': 'Teacher profile updated successfully',
                'teacher': teacher_data
            }, status=status.HTTP_200_OK)
            
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    



# ✨ PHASE 4.78: Instructor Request API Views
# Handles requests from students to become instructors, with admin approval workflow

class InstructorRequestCreateAPIView(generics.ListCreateAPIView):
    """
    ✨ PHASE 4.78: Student submit request to become instructor & check pending requests
    
    GET /api/v1/instructor-request/
    - Returns current user's pending/latest instructor request
    - Returns empty if no request exists
    
    POST /api/v1/instructor-request/
    - Creates new instructor request
    
    Request Body (POST):
    {
        "expertise_areas": "Python, Web Development, Data Science",
        "bio": "I have 5 years of experience as a full stack developer...",
        "experience_level": "ADVANCED"
    }
    
    Response (both GET and POST):
    {
        "id": 1,
        "expertise_areas": "...",
        "bio": "...",
        "experience_level": "ADVANCED",
        "request_date": "2026-02-22T...",
        "status": "PENDING"
    }
    """
    serializer_class = api_serializer.InstructorRequestCreateSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = None  # Disable pagination for single request
    
    def get_queryset(self):
        """Get current user's instructor requests, ordered by status then most recent first
        
        ✨ PHASE 4.79: Returns PENDING first, then REJECTED (for reapply workflow)
        ✨ PHASE 4.81: Also returns APPROVED requests (for completeness)
        This ensures we get the current active request, not old historical requests
        """
        return api_models.InstructorRequest.objects.filter(
            user=self.request.user,
            status__in=['PENDING', 'REJECTED', 'APPROVED']  # ✨ PHASE 4.81: Added APPROVED
        ).order_by('-status', '-request_date')  # REJECTED before PENDING before APPROVED, then by date
    
    def list(self, request, *args, **kwargs):
        """Override list to return only the latest request or object details
        
        ✨ PHASE 4.79: Updated to work with reapply workflow
        - Returns PENDING request if exists (user is currently applying)
        - Returns REJECTED request if exists (user can reapply)
        - Returns None if no active request
        """
        queryset = self.get_queryset()
        
        # Prefer PENDING over REJECTED (PENDING means currently reviewing)
        active_request = queryset.filter(status='PENDING').first()
        if not active_request:
            # No PENDING, check for REJECTED (user can reapply)
            active_request = queryset.filter(status='REJECTED').first()
        
        if active_request:
            serializer = self.get_serializer(active_request)
            return Response(serializer.data)
        else:
            # No active request found - return empty response
            return Response(None)
    
    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['request'] = self.request
        return context
    
    def perform_create(self, serializer):
        serializer.save()


        # Optionally send notification email to admin
        # from django.core.mail import send_mail
        # send_mail(
        #     "Permintaan Instructor Baru",
        #     f"User {self.request.user.full_name} mengajukan permintaan menjadi instructor",
        #     "system@lmsetjen.id",
        #     ["admin@lmsetjen.id"]
        # )


class InstructorRequestDetailAPIView(generics.RetrieveAPIView):
    """
    ✨ PHASE 4.78: Student view their own request status
    
    GET /api/v1/instructor-request/{request_id}/
    """
    serializer_class = api_serializer.InstructorRequestDetailSerializer
    permission_classes = [IsAuthenticated]
    
    def get_queryset(self):
        # Students can only see their own requests
        return api_models.InstructorRequest.objects.filter(user=self.request.user)
    
    def get_object(self):
        request_id = self.kwargs.get('request_id')
        queryset = self.get_queryset()
        return generics.get_object_or_404(queryset, id=request_id)




class RankedInstructorsAPIView(generics.ListAPIView):
    """
    API endpoint to retrieve ranked instructors by points.
    Supports filtering by period: lifetime, yearly, monthly
    ✨ PHASE 10.1: Ranking component integration
    """
    serializer_class = api_serializer.RankedInstructorSerializer
    permission_classes = [AllowAny]
    pagination_class = None
    
    def get_queryset(self):
        """Get top ranked instructors sorted by points"""
        period = self.kwargs.get('period', 'lifetime')
        from django.utils import timezone
        now = timezone.now()
        
        try:
            limit = int(self.request.query_params.get('limit', 25))
        except (TypeError, ValueError):
            limit = 25

        if period == 'yearly':
            queryset = api_models.InstructorPoints.objects.filter(
                yearly_year=now.year,
                yearly_points__gt=0
            ).order_by('-yearly_points')[:limit]
        elif period == 'monthly':
            queryset = api_models.InstructorPoints.objects.filter(
                monthly_year=now.year,
                monthly_month=now.month,
                monthly_points__gt=0
            ).order_by('-monthly_points')[:limit]
        else:  # lifetime
            queryset = api_models.InstructorPoints.objects.filter(
                lifetime_points__gt=0
            ).order_by('-lifetime_points')[:limit]
        
        return queryset
    
    def list(self, request, *args, **kwargs):
        """Get ranked instructors with rank position"""
        period = self.kwargs.get('period', 'lifetime')
        queryset = self.get_queryset()
        serializer = self.get_serializer(queryset, many=True)
        
        # Add rank position to each result
        data = serializer.data
        for idx, item in enumerate(data, start=1):
            item['rank_position'] = idx
            if period == 'yearly':
                item['points'] = item.get('yearly_points', 0)
            elif period == 'monthly':
                item['points'] = item.get('monthly_points', 0)
            else:
                item['points'] = item.get('lifetime_points', 0)
            item['period'] = period
            
            # Determine rank badge
            if idx == 1:
                item['rank'] = "🥇"
            elif idx == 2:
                item['rank'] = "🥈"
            elif idx == 3:
                item['rank'] = "🥉"
            else:
                item['rank'] = f"#{idx}"
        
        return Response(data, status=status.HTTP_200_OK)





# ✨ PHASE 53 EXTENDED: Instructor Activities for Dashboard
class InstructorActivityPagination(PageNumberPagination):
    page_size = 10
    page_size_query_param = 'page_size'
    max_page_size = 100

    def get_page_size(self, request):
        if 'page_size' in request.query_params:
            return super().get_page_size(request)
        # Fallback support for 'limit' query parameter
        if 'limit' in request.query_params:
            try:
                limit = int(request.query_params['limit'])
                if limit > 0:
                    return min(limit, self.max_page_size)
            except (ValueError, TypeError):
                pass
        return super().get_page_size(request)

    def get_page_number(self, request, paginator):
        if self.page_query_param in request.query_params:
            return super().get_page_number(request, paginator)
        # Fallback support for 'offset' query parameter when 'page' is not provided
        if 'offset' in request.query_params:
            try:
                offset = int(request.query_params['offset'])
                limit = self.get_page_size(request) or self.page_size
                if limit > 0 and offset >= 0:
                    return (offset // limit) + 1
            except (ValueError, TypeError):
                pass
        return super().get_page_number(request, paginator)

class InstructorActivitiesAPIView(generics.ListAPIView):
    """
    PHASE 53+: Hybrid Aktivitas Terbaru - Student + Instructor Activities
    
    GET /api/v1/instructor/activities/
    Dashboard endpoint showing BOTH instructor teaching activities AND student learning activities
    from all instructor's courses in chronological order
    
    Permissions:
    - Requires instructor/teacher role
    - Only shows activities from their own courses
    
    ✨ PHASE 53+ HYBRID UPDATE:
    - Shows student activities (role_at_time='student') - what students do
    - Shows instructor teaching activities (role_at_time='instructor') - what instructor creates/manages
    - Merged chronologically and visually distinguished in frontend
    """
    serializer_class = api_serializer.ActivityLogListSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = InstructorActivityPagination
    
    def get_queryset(self):
        """Filter activities for instructor's courses - BOTH student and instructor activities"""
        user = self.request.user
        
        # Get all course IDs taught by this instructor
        course_ids = list(api_models.Course.objects.filter(teacher__user=user).values_list('id', flat=True))
        
        from django.db.models import Q
        queryset = (
            api_models.ActivityLog.objects.filter(
                Q(course_id__in=course_ids) | Q(user=user, role_at_time='instructor')
            )
            .select_related('user', 'course')
        )
        
        # Filter by activity type
        activity_type = self.request.query_params.get('activity_type')
        if activity_type:
            queryset = queryset.filter(activity_type=activity_type)
        
        # Filter by specific course (include both working course and its published copies)
        course_id = (self.request.query_params.get('course_id') or '').strip()
        if course_id:
            if course_id.isdigit():
                matched_ids = set(
                    api_models.Course.objects.filter(
                        Q(id=int(course_id)) | Q(parent_course_id=int(course_id))
                    ).values_list('id', flat=True)
                )
            else:
                matched_ids = set(
                    api_models.Course.objects.filter(
                        Q(course_id=course_id) | Q(parent_course__course_id=course_id)
                    ).values_list('id', flat=True)
                )
            queryset = queryset.filter(course_id__in=matched_ids) if matched_ids else queryset.none()
        
        # Filter by specific user (for finding specific student or instructor activities)
        user_id = self.request.query_params.get('user_id')
        if user_id:
            queryset = queryset.filter(user_id=user_id)
        
        # Filter by success status
        success = self.request.query_params.get('success')
        if success:
            queryset = queryset.filter(success=success.lower() == 'true')
        
        # Filter by role (optional - can show only student or only instructor activities)
        role_filter = self.request.query_params.get('role')
        if role_filter and role_filter in ['student', 'instructor', 'admin', 'system']:
            queryset = queryset.filter(role_at_time=role_filter)

        # Filter by points awarded
        has_points = self.request.query_params.get('has_points')
        if has_points and has_points.lower() == 'true':
            queryset = queryset.filter(points_awarded__gt=0)

        # Filter by actionable (exam / integrity / quiz pending)
        actionable = self.request.query_params.get('actionable')
        if actionable and actionable.lower() == 'true':
            queryset = queryset.filter(
                Q(activity_type__in=['quiz_attempted', 'quiz_passed', 'exam_verified', 'grade_recorded']) |
                Q(title__icontains='ujian') |
                Q(description__icontains='ujian') |
                Q(title__icontains='integritas')
            )

        # Filter by search keyword
        search = self.request.query_params.get('search')
        if search:
            search = search.strip()
            queryset = queryset.filter(
                Q(title__icontains=search) |
                Q(description__icontains=search) |
                Q(course__title__icontains=search) |
                Q(user__full_name__icontains=search)
            )

        return queryset.order_by('-activity_date')





class InstructorCourseActivitiesAPIView(generics.ListAPIView):
    """
    PHASE 53+: Hybrid course activities - Student + Instructor activities for specific course
    
    GET /api/v1/instructor/course/<course_id>/activities/
    Shows BOTH student and instructor activities for a specific course
    """
    serializer_class = api_serializer.ActivityLogListSerializer
    permission_classes = [IsAuthenticated]
    pagination_class = InstructorActivityPagination
    
    def get_queryset(self):
        """Get both student and instructor activities for instructor's course"""
        course_id = self.kwargs.get('course_id')
        user = self.request.user
        
        try:
            # Get the course and verify instructor owns it
            course = api_models.Course.objects.get(id=course_id)
            # Verify current user is the teacher of this course
            if course.teacher and course.teacher.user != user:
                # Instructor doesn't own this course, return empty
                return api_models.ActivityLog.objects.none()
        except api_models.Course.DoesNotExist:
            return api_models.ActivityLog.objects.none()
        
        # Get ALL activities for this course (REMOVED .exclude(user=user))
        # ✨ PHASE 53+ FIX: Show both student and instructor teaching activities
        queryset = api_models.ActivityLog.objects.filter(
            course_id=course_id
        )
        
        # Filter by activity type
        activity_type = self.request.query_params.get('activity_type')
        if activity_type:
            queryset = queryset.filter(activity_type=activity_type)
        
        # Filter by specific user (student or instructor)
        user_id = self.request.query_params.get('user_id')
        if user_id:
            queryset = queryset.filter(user_id=user_id)
        
        # Filter by role (optional)
        role_filter = self.request.query_params.get('role')
        if role_filter and role_filter in ['student', 'instructor', 'admin', 'system']:
            queryset = queryset.filter(role_at_time=role_filter)
        
        return queryset.order_by('-activity_date')





class InstructorActivityAnalyticsAPIView(APIView):
    """
    PHASE 53: Get activity analytics for instructor dashboard
    
    GET /api/v1/instructor/activities/analytics/
    """
    permission_classes = [IsAuthenticated]
    
    def get(self, request):
        user = request.user
        
        # Verify user is instructor
        if not (user.role in ['instructor', 'teacher'] or getattr(user, 'is_instructor', False)):
            return Response({
                'error': 'Only instructors can access activity analytics'
            }, status=status.HTTP_403_FORBIDDEN)
        
        # Get all courses taught by this instructor
        courses = api_models.Course.objects.filter(teacher__user=user)
        
        # Get activities for all courses taught
        all_activities = api_models.ActivityLog.objects.filter(course__in=courses)
        
        now = timezone.now()
        week_ago = now - timedelta(days=7)
        today = now.date()
        
        # Calculate overall stats
        total_student_activities = all_activities.count()
        activities_this_week = all_activities.filter(activity_date__gte=week_ago).count()
        
        # Average engagement score
        avg_engagement = all_activities.aggregate(
            avg=Avg('activity_score')
        )['avg'] or 0
        
        # Students active today
        students_active_today = all_activities.filter(
            activity_date__date=today
        ).values('user').distinct().count()
        
        # Completion rate (% of lessons/quizzes completed)
        total_completion_activities = all_activities.filter(
            activity_type__in=['lesson_completed', 'quiz_passed', 'course_completed']
        ).count()
        completion_rate = (total_completion_activities / total_student_activities * 100) if total_student_activities > 0 else 0
        
        # Course breakdown
        course_breakdown = []
        for course in courses:
            course_activities = all_activities.filter(course=course)
            enrollments = api_models.StudentCourseEnrollment.objects.filter(course=course)
            enrolled_count = enrollments.count()
            active_students = course_activities.values('user').distinct().count()
            
            course_avg_engagement = course_activities.aggregate(
                avg=Avg('activity_score')
            )['avg'] or 0
            
            course_breakdown.append({
                'course_id': course.id,
                'course_title': course.title,
                'total_activities': course_activities.count(),
                'enrolled_students': enrolled_count,
                'active_students': active_students,
                'avg_engagement': round(course_avg_engagement, 2)
            })
        
        # Recent student activities
        recent_activities = all_activities.order_by('-activity_date')[:10]
        
        data = {
            'total_student_activities': total_student_activities,
            'activities_this_week': activities_this_week,
            'avg_engagement_score': round(avg_engagement, 2),
            'students_active_today': students_active_today,
            'completion_rate': round(completion_rate, 2),
            'course_activity_breakdown': course_breakdown,
            'recent_student_activities': recent_activities
        }
        
        serializer = api_serializer.InstructorActivityStatsSerializer(data)
        return Response(serializer.data, status=status.HTTP_200_OK)


class InstructorPointsBreakdownAPIView(APIView):
    """
    GET /api/v1/instructor/points-breakdown/
    GET /api/v1/instructor/points-breakdown/?teacher_id=<id>&user_id=<id>
    
    Provides comprehensive breakdown of how an instructor earned points:
    - Lifetime, Yearly, and Monthly points
    - Categorized summary (published courses, student enrollments, student ratings/testimonials)
    - Full chronological history from PointsAuditLog
    - Clear rules explaining point awards
    """
    permission_classes = [AllowAny]
    
    def get(self, request, *args, **kwargs):
        user = request.user if request.user.is_authenticated else None
        
        teacher_id = _parse_teacher_id(request.query_params.get('teacher_id'))
        user_id = _parse_teacher_id(request.query_params.get('user_id'))
        
        target_user = None
        target_teacher = None
        
        # Resolve target_user: check user_id first, then teacher_id (Teacher or InstructorPoints id), then request.user
        if user_id:
            target_user = api_models.User.objects.filter(id=user_id).first()
            if target_user:
                target_teacher = api_models.Teacher.objects.filter(user=target_user).first()
                
        if not target_user and teacher_id:
            target_teacher = api_models.Teacher.objects.filter(id=teacher_id).first()
            if target_teacher:
                target_user = target_teacher.user
            else:
                ip_rec = api_models.InstructorPoints.objects.filter(id=teacher_id).first()
                if ip_rec and ip_rec.user:
                    target_user = ip_rec.user
                    target_teacher = api_models.Teacher.objects.filter(user=target_user).first()
                    
        if not target_user and user:
            target_user = user
            target_teacher = api_models.Teacher.objects.filter(user=user).first()
            
        if not target_user:
            return Response(
                {"detail": "Instruktur / Pengguna tidak ditemukan"},
                status=status.HTTP_404_NOT_FOUND
            )

        period = request.query_params.get('period', 'lifetime')
        if period not in ('lifetime', 'yearly', 'monthly'):
            period = 'lifetime'

        from django.core.cache import cache
        cache_key = f"instructor_points_breakdown:v2:{target_user.id}:{period}"
        cached_payload = cache.get(cache_key)
        if cached_payload is not None:
            return Response(cached_payload, status=status.HTTP_200_OK)
                    
        # Valid instructor point activity types in accordance with platform gamification rules
        VALID_INSTRUCTOR_ACTIVITIES = [
            'course_published',
            'student_enrollment',
            'student_rating',
            'platform_testimonial',
            'student_completion',
            'qa_answer',
            'exam_verification',
        ]
        
        from django.utils import timezone
        now = timezone.now()
        
        # Self-healing synchronization via InstructorPoints.reconcile_points
        points_record = api_models.InstructorPoints.reconcile_points(target_user)
        lifetime_points_actual = points_record.lifetime_points
        yearly_points_actual = points_record.yearly_points
        monthly_points_actual = points_record.monthly_points
        
        # Base queryset for valid instructor logs
        instructor_logs_qs = api_models.PointsAuditLog.objects.filter(
            user=target_user,
            points_type='instructor',
            activity_type__in=VALID_INSTRUCTOR_ACTIVITIES
        )
        
        # Filter audit logs and points based on period (lifetime, yearly, monthly)
        period = request.query_params.get('period', 'lifetime')
        
        if period == 'monthly':
            period_logs_qs = instructor_logs_qs.filter(
                awarded_at__year=now.year,
                awarded_at__month=now.month
            ).order_by('-awarded_at')
            current_period_points = monthly_points_actual
        elif period == 'yearly':
            period_logs_qs = instructor_logs_qs.filter(
                awarded_at__year=now.year
            ).order_by('-awarded_at')
            current_period_points = yearly_points_actual
        else:
            period = 'lifetime'
            period_logs_qs = instructor_logs_qs.order_by('-awarded_at')
            current_period_points = lifetime_points_actual
        
        # Fetch only the latest 50 rows for history display (never load all logs into RAM)
        audit_logs = list(period_logs_qs[:50])
        
        history = []
        for log in audit_logs:
            # Format friendly activity type display
            disp = log.get_activity_type_display()
            if log.activity_type == 'student_rating' and 'testimonial' in (log.description or '').lower():
                disp = "Testimoni Platform"
            elif log.activity_type == 'platform_testimonial':
                disp = "Testimoni Platform"
                
            clean_desc = (log.description or '').strip()
            if not clean_desc:
                clean_desc = f"{disp}: Perolehan Poin"

            history.append({
                'id': log.id,
                'activity_type': log.activity_type,
                'activity_type_display': disp,
                'points_awarded': log.points_awarded,
                'description': clean_desc,
                'course_id': log.course_id,
                'quiz_id': log.quiz_id,
                'review_id': log.review_id,
                'awarded_at': log.awarded_at,
            })
            
        # Summary counts & points by activity_type computed 100% in SQL
        def _agg_audit_summary(qs):
            agg = qs.aggregate(
                cp_pts=Sum('points_awarded', filter=Q(activity_type='course_published')),
                cp_cnt=Count('id', filter=Q(activity_type='course_published')),
                sc_pts=Sum('points_awarded', filter=Q(activity_type='student_completion')),
                sc_cnt=Count('id', filter=Q(activity_type='student_completion')),
                se_pts=Sum('points_awarded', filter=Q(activity_type='student_enrollment')),
                se_cnt=Count('id', filter=Q(activity_type='student_enrollment')),
                sr_pts=Sum('points_awarded', filter=Q(activity_type='student_rating') & ~Q(description__icontains='testimonial')),
                sr_cnt=Count('id', filter=Q(activity_type='student_rating') & ~Q(description__icontains='testimonial')),
                ev_pts=Sum('points_awarded', filter=Q(activity_type='exam_verification')),
                ev_cnt=Count('id', filter=Q(activity_type='exam_verification')),
                qa_pts=Sum('points_awarded', filter=Q(activity_type='qa_answer')),
                qa_cnt=Count('id', filter=Q(activity_type='qa_answer')),
                pt_pts=Sum('points_awarded', filter=Q(activity_type='platform_testimonial') | (Q(activity_type='student_rating') & Q(description__icontains='testimonial'))),
                pt_cnt=Count('id', filter=Q(activity_type='platform_testimonial') | (Q(activity_type='student_rating') & Q(description__icontains='testimonial'))),
            )
            return {
                'course_published': {'points': agg['cp_pts'] or 0, 'count': agg['cp_cnt'] or 0},
                'student_completion': {'points': agg['sc_pts'] or 0, 'count': agg['sc_cnt'] or 0},
                'student_enrollment': {'points': agg['se_pts'] or 0, 'count': agg['se_cnt'] or 0},
                'student_rating': {'points': agg['sr_pts'] or 0, 'count': agg['sr_cnt'] or 0},
                'exam_verification': {'points': agg['ev_pts'] or 0, 'count': agg['ev_cnt'] or 0},
                'qa_answer': {'points': agg['qa_pts'] or 0, 'count': agg['qa_cnt'] or 0},
                'platform_testimonial': {'points': agg['pt_pts'] or 0, 'count': agg['pt_cnt'] or 0},
            }

        summary = _agg_audit_summary(period_logs_qs)
        
        # Rank position in rankings
        rank_pos = None
        if lifetime_points_actual > 0:
            rank_pos = api_models.InstructorPoints.objects.filter(
                lifetime_points__gt=lifetime_points_actual
            ).count() + 1
            
        rules = [
            {
                'key': 'course_published',
                'title': 'Publikasi Kursus Berkualitas',
                'points_text': '+200 Poin / Kursus',
                'description': 'Diberikan otomatis setiap kursus Anda berhasil dipublikasikan untuk peserta.'
            },
            {
                'key': 'student_completion',
                'title': 'Kelulusan Peserta (Bertingkat)',
                'points_text': '+5 / +3 / +1 Poin (Maks 250 pt/kursus)',
                'description': 'Lulusan ke 1–25 (+5 pt), ke 26–50 (+3 pt), ke 51–100 (+1 pt) per kursus.'
            },
            {
                'key': 'student_enrollment',
                'title': 'Milestone Peserta Terdaftar',
                'points_text': 'Maks +120 Poin / Kursus',
                'description': 'Bonus milestone saat kursus mencapai 25 (+25 pt), 50 (+25 pt), 100 (+30 pt), dan 250 peserta (+40 pt).'
            },
            {
                'key': 'student_rating',
                'title': 'Ulasan Positif Peserta (≥ 4★)',
                'points_text': '+5 s/d +10 Poin (Maks 150 pt/kursus)',
                'description': 'Ulasan ke 1–15: 4★ (+5 pt), 5★ (+10 pt); ulasan ke 16–30: 4★ (+2 pt), 5★ (+3 pt).'
            },
            {
                'key': 'exam_verification',
                'title': 'Pengesahan Integritas Ujian',
                'points_text': '+3 Poin (Maks 90 pt/kursus)',
                'description': 'Diberikan saat memverifikasi integritas hasil ujian peserta (maks 30 verifikasi pertama per kursus).'
            },
            {
                'key': 'qa_answer',
                'title': 'Menjawab Diskusi Q&A',
                'points_text': '+5 Poin (Maks 30 pt/hari)',
                'description': 'Diberikan saat Anda aktif membimbing dan menjawab pertanyaan peserta di ruang diskusi materi.'
            },
            {
                'key': 'platform_contribution',
                'title': 'Testimoni & Kontribusi Platform',
                'points_text': '+20 Poin',
                'description': 'Diberikan sebagai apresiasi kontribusi testimoni dan feedback instruktur pada platform.'
            }
        ]

        # Build instructor gamification tier & contribution badges (lifetime metrics, 100% SQL)
        lifetime_summary = summary if period == 'lifetime' else _agg_audit_summary(instructor_logs_qs)
        published_count = lifetime_summary['course_published']['count']
        completion_count = lifetime_summary['student_completion']['count']
        rating_count = lifetime_summary['student_rating']['count']
        qa_count = lifetime_summary['qa_answer']['count']
        exam_verif_count = lifetime_summary['exam_verification']['count']

        pts = lifetime_points_actual
        level, level_name, level_icon, level_color, min_xp, next_level_xp, next_level_name, max_level = (
            lambda info: (info[0], info[1], info[3], info[2], info[4], info[5], info[6], info[7])
        )(api_models.InstructorPoints.get_level_info(pts))

        if level < max_level:
            span = max(1, next_level_xp - min_xp)
            xp_progress_pct = min(100, int(((pts - min_xp) / float(span)) * 100))
            remaining_xp = max(0, next_level_xp - pts)
        else:
            xp_progress_pct = 100
            remaining_xp = 0

        instructor_badges = [
            {
                'id': 'course_creator',
                'title': 'Perintis Kurikulum',
                'icon': 'fas fa-rocket',
                'color': '#10b981',
                'description': 'Mempublikasikan minimal 1 kursus pelatihan di LMS Setjen DPD RI.',
                'is_unlocked': published_count >= 1,
                'progress': f'{min(published_count, 1)}/1 Kursus',
            },
            {
                'id': 'multi_author',
                'title': 'Arsitek Pengetahuan',
                'icon': 'fas fa-layer-group',
                'color': '#0ea5e9',
                'description': 'Mempublikasikan 3 kursus pelatihan atau lebih.',
                'is_unlocked': published_count >= 3,
                'progress': f'{min(published_count, 3)}/3 Kursus',
            },
            {
                'id': 'mentor_graduates',
                'title': 'Pembimbing Lulusan',
                'icon': 'fas fa-graduation-cap',
                'color': '#6366f1',
                'description': 'Meluluskan minimal 5 peserta hingga meraih sertifikat.',
                'is_unlocked': completion_count >= 5,
                'progress': f'{min(completion_count, 5)}/5 Lulusan',
            },
            {
                'id': 'star_educator',
                'title': 'Instruktur Favorit',
                'icon': 'fas fa-star',
                'color': '#f59e0b',
                'description': 'Menerima minimal 3 ulasan bintang dari peserta.',
                'is_unlocked': rating_count >= 3,
                'progress': f'{min(rating_count, 3)}/3 Ulasan',
            },
            {
                'id': 'qa_supporter',
                'title': 'Sahabat Diskusi',
                'icon': 'fas fa-comments',
                'color': '#0d9488',
                'description': 'Aktif menjawab minimal 5 pertanyaan peserta di ruang Q&A.',
                'is_unlocked': qa_count >= 5,
                'progress': f'{min(qa_count, 5)}/5 Jawaban',
            },
            {
                'id': 'integrity_guardian',
                'title': 'Penjaga Integritas',
                'icon': 'fas fa-shield-halved',
                'color': '#8b5cf6',
                'description': 'Memverifikasi dan mengesahkan integritas ujian peserta.',
                'is_unlocked': exam_verif_count >= 1,
                'progress': f'{min(exam_verif_count, 1)}/1 Verifikasi',
            },
        ]
        gamification_data = {
            'level': level,
            'max_level': max_level,
            'level_name': level_name,
            'level_icon': level_icon,
            'level_color': level_color,
            'xp': pts,
            'xp_progress_pct': xp_progress_pct,
            'next_level_name': next_level_name,
            'remaining_xp': remaining_xp,
            'total_published_courses': published_count,
            'total_graduates': completion_count,
            'unlocked_count': sum(1 for b in instructor_badges if b['is_unlocked']),
            'total_badges': len(instructor_badges),
            'badges': instructor_badges,
        }
        
        payload = {
            'user_id': target_user.id,
            'teacher_name': target_user.get_full_name() or target_user.username,
            'period': period,
            'period_points': current_period_points,
            'lifetime_points': lifetime_points_actual,
            'yearly_points': yearly_points_actual,
            'monthly_points': monthly_points_actual,
            'rank_position': rank_pos,
            'summary': summary,
            'history': history,
            'rules': rules,
            'gamification': gamification_data
        }
        cache.set(cache_key, payload, timeout=60)
        return Response(payload, status=status.HTTP_200_OK)






class TeacherVerifyStudentIntegrityAPIView(APIView):
    """
    Instruktur memverifikasi atau menganulir status integritas ujian peserta kursus,
    serta memberikan izin penerbitan sertifikat atau mereset pengerjaan Post-Test yang terindikasi curang.
    """
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def post(self, request):
        try:
            course_id = request.data.get('course_id')
            user_id = request.data.get('user_id')
            action = request.data.get('action') # 'approve' | 'reject' | 'reset_post_test'
            notes = request.data.get('notes', '')

            user = request.user
            is_staff = getattr(user, 'is_staff', False) or getattr(user, 'is_admin', False)
            teacher = api_models.Teacher.objects.filter(user=user).first()

            course = api_models.Course.objects.filter(course_id=course_id).first()
            if not course:
                return Response({"error": "Kursus tidak ditemukan"}, status=status.HTTP_404_NOT_FOUND)

            related_course_ids = course.get_related_course_ids()
            if not is_staff and (not teacher or (course.teacher != teacher and not api_models.Course.objects.filter(id__in=related_course_ids, teacher=teacher).exists())):
                return Response({"error": "Akses ditolak. Anda bukan instruktur untuk kursus ini."}, status=status.HTTP_403_FORBIDDEN)

            target_student = User.objects.filter(id=user_id).first()
            if not target_student:
                return Response({"error": "Peserta tidak ditemukan"}, status=status.HTTP_404_NOT_FOUND)

            enrollment = api_models.EnrolledCourse.objects.filter(user=target_student, course_id__in=related_course_ids).first()
            if not enrollment:
                return Response({"error": "Data enrollment peserta tidak ditemukan"}, status=status.HTTP_404_NOT_FOUND)

            if action == 'approve':
                enrollment.manual_integrity_approved = True
                enrollment.integrity_status = 'verified'
                enrollment.integrity_notes = notes or f"Disahkan dan diverifikasi secara manual oleh Instruktur {user.full_name}."
                enrollment.save(update_fields=['manual_integrity_approved', 'integrity_status', 'integrity_notes'])

                # Update or validate existing certificate
                cert = api_models.Certificate.objects.filter(user=target_student, course_id__in=related_course_ids).first()
                if cert:
                    cert.is_valid = True
                    cert.integrity_status = 'verified'
                    cert.integrity_verified_by = user
                    cert.integrity_verified_at = timezone.now()
                    cert.save(update_fields=['is_valid', 'integrity_status', 'integrity_verified_by', 'integrity_verified_at'])

                # ✨ Notifikasi Otomatis ke Siswa & Instruktur
                try:
                    # 1. Notifikasi Siswa
                    api_models.Notification.objects.create(
                        user=target_student,
                        course=course,
                        type="Exam Verified", 
                        title=f"Hasil Ujian Disahkan - {course.title}",
                        message=f"Selamat! Hasil evaluasi ujian Anda untuk materi '{course.title}' telah diverifikasi dan disahkan oleh Instruktur {user.full_name}. Hak penerbitan sertifikat kelulusan telah dibuka.",
                        seen=False
                    )
                    api_models.ActivityLog.objects.create(
                        user=target_student,
                        activity_type='quiz_passed',
                        role_at_time='student',
                        course=course,
                        title=f"Hasil Ujian Disahkan: {course.title}",
                        description=f"Integritas ujian Post-Test telah disahkan secara resmi oleh Instruktur {user.full_name}.",
                        success=True,
                        metadata={'verified_by': user.full_name, 'action': 'approve', 'course_id': course.id}
                    )
                    # 2. Notifikasi & Log Instruktur
                    if teacher:
                        api_models.Notification.objects.create(
                            user=user,
                            teacher=teacher,
                            course=course,
                            type="Exam Verified", 
                            title=f"Pengesahan Ujian Berhasil: {target_student.full_name}",
                            message=f"Anda telah memverifikasi dan mengesahkan integritas hasil ujian peserta {target_student.full_name} pada materi '{course.title}'.",
                            seen=False
                        )
                    # Award +3 points to the instructor for exam verification (capped at 90 pt per course)
                    already_awarded = api_models.PointsAuditLog.objects.filter(
                        user=user,
                        points_type='instructor',
                        activity_type='exam_verification',
                        course_id=course.id,
                        description__icontains=f"(User #{target_student.id})"
                    ).exists()
                    existing_verif_pts = sum(
                        l.points_awarded for l in api_models.PointsAuditLog.objects.filter(
                            user=user,
                            points_type='instructor',
                            activity_type='exam_verification',
                            course_id=course.id
                        )
                    )
                    verif_pts = api_models.InstructorPoints.EXAM_VERIF_POINTS
                    under_cap = existing_verif_pts + verif_pts <= api_models.InstructorPoints.EXAM_VERIF_COURSE_CAP
                    if not already_awarded and under_cap:
                        inst_pts, _ = api_models.InstructorPoints.objects.get_or_create(
                            user=user,
                            defaults={'teacher': teacher}
                        )
                        inst_pts.add_points(
                            user,
                            verif_pts,
                            'exam_verification',
                            course_id=course.id,
                            description=f"Pengesahan integritas ujian peserta: {target_student.full_name} (User #{target_student.id}) pada {course.title}"
                        )
                        api_models.InstructorPoints.reconcile_points(user)

                    awarded_verif_pts = verif_pts if (not already_awarded and under_cap) else 0
                    api_models.ActivityLog.objects.create(
                        user=user,
                        activity_type='grade_recorded',
                        role_at_time='instructor',
                        course=course,
                        title=f"Mengesahkan Ujian Peserta: {target_student.full_name}",
                        description=f"Memverifikasi integritas ujian {target_student.full_name} untuk kursus {course.title}" + (f" (+{awarded_verif_pts} Poin)." if awarded_verif_pts else "."),
                        points_awarded=awarded_verif_pts,
                        success=True,
                        metadata={'student_name': target_student.full_name, 'student_id': target_student.id, 'action': 'approve', 'course_id': course.id}
                    )
                except Exception as notif_e:
                    print(f"Error creating notification: {notif_e}")

                return Response({
                    "success": True,
                    "message": f"Hasil ujian {target_student.full_name} berhasil diverifikasi dan disahkan. Peserta kini berhak menerbitkan sertifikat.",
                    "integrity_status": "verified"
                }, status=status.HTTP_200_OK)

            elif action == 'reject':
                enrollment.manual_integrity_approved = False
                enrollment.integrity_status = 'rejected'
                enrollment.integrity_notes = notes or f"Dibatalkan oleh instruktur {user.full_name} karena indikasi pelanggaran integritas ujian."
                enrollment.save(update_fields=['manual_integrity_approved', 'integrity_status', 'integrity_notes'])

                cert = api_models.Certificate.objects.filter(user=target_student, course_id__in=related_course_ids).first()
                if cert:
                    cert.is_valid = False
                    cert.integrity_status = 'rejected'
                    cert.integrity_verified_by = user
                    cert.integrity_verified_at = timezone.now()
                    cert.save(update_fields=['is_valid', 'integrity_status', 'integrity_verified_by', 'integrity_verified_at'])

                # ✨ Notifikasi Otomatis Penolakan
                try:
                    api_models.Notification.objects.create(
                        user=target_student,
                        course=course,
                        type="Exam Rejected", 
                        title=f"Hasil Ujian Tidak Disahkan - {course.title}",
                        message=f"Hasil evaluasi ujian Anda untuk materi '{course.title}' tidak disahkan oleh Instruktur {user.full_name}. Catatan: {enrollment.integrity_notes}",
                        seen=False
                    )
                    if teacher:
                        api_models.Notification.objects.create(
                            user=user,
                            teacher=teacher,
                            course=course,
                            type="Exam Rejected", 
                            title=f"Penolakan Ujian: {target_student.full_name}",
                            message=f"Anda telah menolak integritas hasil ujian peserta {target_student.full_name} pada materi '{course.title}'.",
                            seen=False
                        )
                except Exception as notif_e:
                    print(f"Error creating notification: {notif_e}")

                return Response({
                    "success": True,
                    "message": f"Hasil ujian {target_student.full_name} ditolak. Sertifikat dibekukan.",
                    "integrity_status": "rejected"
                }, status=status.HTTP_200_OK)

            elif action == 'reset_post_test':
                pre_post_quiz = api_models.Quiz.objects.filter(course_id__in=related_course_ids, quiz_type='pre_post_test', is_active=True).first()
                if pre_post_quiz:
                    attempts = api_models.QuizAttempt.objects.filter(user=target_student, quiz=pre_post_quiz)
                    pre_att = attempts.filter(attempt_type='pre_test').first() or attempts.order_by('date_attempted').first()
                    post_attempts = attempts.filter(attempt_type='post_test')
                    if not post_attempts.exists() and attempts.count() >= 2:
                        post_attempts = attempts.exclude(id=pre_att.id if pre_att else None)
                    post_attempts.delete()

                enrollment.manual_integrity_approved = False
                enrollment.integrity_status = 'verified'
                enrollment.integrity_notes = "Ujian Post-test telah di-reset oleh Instruktur untuk kesempatan ujian ulang."
                enrollment.save(update_fields=['manual_integrity_approved', 'integrity_status', 'integrity_notes'])

                # Hapus sertifikat lama jika ada agar siswa harus lulus ulang
                api_models.Certificate.objects.filter(user=target_student, course_id__in=related_course_ids).delete()

                # ✨ Notifikasi Otomatis Reset Ujian
                try:
                    # 1. Notifikasi Siswa
                    api_models.Notification.objects.create(
                        user=target_student,
                        course=course,
                        type="Exam Reset", 
                        title=f"Ujian Post-Test Di-reset - {course.title}",
                        message=f"Ujian Post-Test Anda untuk materi '{course.title}' telah di-reset oleh Instruktur {user.full_name}. Kesempatan ujian ulang telah dibuka, silakan kerjakan kembali dengan tertib dan jujur.",
                        seen=False
                    )
                    api_models.ActivityLog.objects.create(
                        user=target_student,
                        activity_type='quiz_attempted',
                        role_at_time='student',
                        course=course,
                        title=f"Ujian Post-Test Di-reset: {course.title}",
                        description=f"Post-Test di-reset oleh Instruktur {user.full_name} untuk kesempatan ujian ulang.",
                        success=True,
                        metadata={'reset_by': user.full_name, 'action': 'reset_post_test', 'course_id': course.id}
                    )
                    # 2. Notifikasi & Log Instruktur
                    if teacher:
                        api_models.Notification.objects.create(
                            user=user,
                            teacher=teacher,
                            course=course,
                            type="Exam Reset", 
                            title=f"Reset Ujian: {target_student.full_name}",
                            message=f"Anda telah mereset percobaan Post-Test peserta {target_student.full_name} pada materi '{course.title}'.",
                            seen=False
                        )
                    api_models.ActivityLog.objects.create(
                        user=user,
                        activity_type='quiz_updated',
                        role_at_time='instructor',
                        course=course,
                        title=f"Reset Ujian Peserta: {target_student.full_name}",
                        description=f"Mereset percobaan Post-Test peserta {target_student.full_name} untuk kursus {course.title}.",
                        success=True,
                        metadata={'student_name': target_student.full_name, 'student_id': target_student.id, 'action': 'reset_post_test', 'course_id': course.id}
                    )
                except Exception as notif_e:
                    print(f"Error creating notification: {notif_e}")

                return Response({
                    "success": True,
                    "message": f"Ujian Post-Test {target_student.full_name} berhasil di-reset. Peserta kini dapat mengerjakan ulang tes dengan benar.",
                    "integrity_status": "reset"
                }, status=status.HTTP_200_OK)

            else:
                return Response({"error": "Aksi tidak dikenal (pilihan: approve, reject, reset_post_test)"}, status=status.HTTP_400_BAD_REQUEST)

        except Exception as e:
            return Response({"error": f"Terjadi kesalahan: {str(e)}"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class TeacherNotificationMarkAllReadAPIView(APIView):
    """Tandai semua notifikasi instruktur sebagai telah dibaca (Anti-IDOR protected)"""
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def post(self, request, teacher_id):
        try:
            teacher = api_models.Teacher.objects.filter(id=teacher_id).first()
            if not teacher:
                return Response({"error": "Instruktur tidak ditemukan"}, status=status.HTTP_404_NOT_FOUND)
            
            if not request.user.is_staff and teacher.user != request.user:
                return Response({"error": "Akses ditolak"}, status=status.HTTP_403_FORBIDDEN)

            updated = api_models.Notification.objects.filter(teacher=teacher, seen=False).update(seen=True)
            return Response({"success": True, "updated_count": updated}, status=status.HTTP_200_OK)
        except Exception as e:
            return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class TeacherPendingVerificationsAPIView(APIView):
    """
    GET /api/v1/teacher/pending-verifications/<teacher_id>/
    
    Mengambil daftar ujian peserta yang menunggu verifikasi integritas oleh instruktur
    (integrity_status='pending_review' and manual_integrity_approved=False).
    """
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def get(self, request, teacher_id):
        user = request.user
        parsed_teacher_id = _parse_teacher_id(teacher_id)
        teacher = api_models.Teacher.objects.filter(id=parsed_teacher_id).first() if parsed_teacher_id else None
        if not teacher:
            teacher = api_models.Teacher.objects.filter(user=user).first()

        if not teacher:
            return Response({"pending_count": 0, "results": []}, status=status.HTTP_200_OK)

        is_staff = getattr(user, 'is_staff', False) or getattr(user, 'is_admin', False)
        if teacher.user != user and not is_staff:
            from rest_framework.exceptions import PermissionDenied
            raise PermissionDenied("Akses ditolak.")

        # Ambil ID kursus yang diampu instruktur ini
        course_ids = list(api_models.Course.objects.filter(teacher=teacher).values_list('id', flat=True))
        if not course_ids:
            return Response({"pending_count": 0, "results": []}, status=status.HTTP_200_OK)

        # Ambil peserta yang berstatus pending_review integritas ujian (bounded top 50)
        pending_qs = api_models.EnrolledCourse.objects.filter(
            course_id__in=course_ids,
            integrity_status='pending_review',
            manual_integrity_approved=False
        )
        pending_count = pending_qs.count()
        pending_enrollments = (
            pending_qs.select_related('user', 'course', 'user__profile')
            .order_by('-date')[:50]
        )

        results = []
        for e in pending_enrollments:
            std = e.user
            results.append({
                'enrollment_id': e.id,
                'user_id': std.id if std else None,
                'student_name': std.full_name or std.username if std else "Peserta",
                'student_email': std.email if std else "",
                'student_image': resolve_profile_avatar_url(user=std, request=request) if std else None,
                'course_id': e.course.course_id or str(e.course.id),
                'course_title': e.course.title,
                'integrity_status': e.integrity_status,
                'integrity_notes': e.integrity_notes or "Terdeteksi anomali pada rekaman ujian post-test",
                'date': e.date,
                'evaluation_url': f"/instructor/courses/{e.course.course_id or e.course.id}/evaluation/"
            })

        return Response({
            "pending_count": pending_count,
            "results": results
        }, status=status.HTTP_200_OK)


class TeacherCourseExportRecapAPIView(APIView):
    """
    Ekspor Laporan Rekapitulasi Pelatihan & Kehadiran Pegawai/Peserta ke file Excel (.xlsx).
    Kop Dokumen Resmi Sekretariat Jenderal DPD RI dengan statistik evaluasi, efektivitas belajar,
    status integritas ujian, dan lembar evaluasi kepuasan peserta.
    """
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def get(self, request, course_id):
        import io
        import openpyxl
        from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
        from openpyxl.utils import get_column_letter
        from api.views.student import CourseLeaderboardAPIView

        # 1. Resolusi course & validasi hak akses
        course = None
        if str(course_id).isdigit():
            course = api_models.Course.objects.filter(id=int(course_id)).first()
        if not course:
            course = api_models.Course.objects.filter(course_id=str(course_id)).first()
        if not course:
            course = api_models.Course.objects.filter(slug=str(course_id)).first()

        if not course:
            return Response({"error": "Kursus tidak ditemukan"}, status=status.HTTP_404_NOT_FOUND)

        user = request.user
        is_staff = getattr(user, 'is_staff', False) or getattr(user, 'is_admin', False)
        teacher = api_models.Teacher.objects.filter(user=user).first()
        related_course_ids = course.get_related_course_ids() if hasattr(course, 'get_related_course_ids') else {course.id}

        if not is_staff and (not teacher or (course.teacher != teacher and not api_models.Course.objects.filter(id__in=related_course_ids, teacher=teacher).exists())):
            return Response({"error": "Akses ditolak. Anda bukan instruktur untuk kursus ini."}, status=status.HTTP_403_FORBIDDEN)

        # 2. Ambil data analitik & leaderboard lengkap (mode=evaluation)
        orig_get = request.GET
        mutable_get = orig_get.copy()
        mutable_get["mode"] = "evaluation"
        request._request.GET = mutable_get
        try:
            lb_view = CourseLeaderboardAPIView()
            lb_response = lb_view.get(request, course_id)
        finally:
            request._request.GET = orig_get

        if lb_response.status_code != 200:
            return Response({"error": "Gagal mengagregasi data rekapitulasi kursus"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        data = lb_response.data
        all_leaderboard = data.get("leaderboard", [])
        evaluation = data.get("evaluation", {})

        def get_progress_status(s):
            cs = s.get("completion_stats", {})
            if cs.get("is_enrolled") is False:
                return "not_enrolled"
            if s.get("integrity_check", {}).get("has_certificate") is True:
                return "completed"
            ls = s.get("learning_stats", {})
            qs = s.get("quiz_stats", {})
            gs = s.get("gamification_stats", {})
            has_started = bool(
                cs.get("has_started")
                or (cs.get("completion_percentage") or 0) > 0
                or ls.get("has_pre")
                or ls.get("has_post")
                or (qs.get("passed_quizzes") or 0) > 0
                or (gs.get("completed_games") or 0) > 0
            )
            return "in_progress" if has_started else "not_started"

        user_type_filter = str(orig_get.get("user_type", "ALL")).strip().upper()
        progress_status_filter = str(orig_get.get("progress_status", "ALL")).strip().lower()
        group_by_param = str(orig_get.get("group_by", "unit_organisasi")).strip()
        group_value_param = orig_get.get("group_value")
        search_param = str(orig_get.get("search", "")).strip().lower()

        valid_group_fields = {
            "pangkat_golongan": "Pangkat / Golongan Ruang",
            "unit_langsung": "Unit Langsung",
            "unit_organisasi": "Unit Organisasi",
            "jabatan": "Jabatan Saat Ini",
            "jenjang_jabatan": "Jenjang Jabatan",
        }
        if group_by_param not in valid_group_fields:
            group_by_param = "unit_organisasi"

        leaderboard = list(all_leaderboard)
        if user_type_filter != "ALL":
            leaderboard = [
                s for s in leaderboard
                if str(s.get("employee_info", {}).get("user_type", "UMUM")).upper() == user_type_filter
            ]
        elif progress_status_filter != "not_enrolled":
            # Pada mode ALL (kecuali filter not_enrolled), fokus pada peserta terdaftar
            leaderboard = [
                s for s in leaderboard
                if s.get("completion_stats", {}).get("is_enrolled", True) is not False
            ]
        if progress_status_filter in ("completed", "in_progress", "not_started", "not_enrolled"):
            leaderboard = [s for s in leaderboard if get_progress_status(s) == progress_status_filter]
        if user_type_filter == "INTERNAL" and group_value_param:
            leaderboard = [
                s for s in leaderboard
                if (
                    (str(s.get("employee_info", {}).get(group_by_param, "")).strip() or "Belum Diisi")
                    if str(s.get("employee_info", {}).get(group_by_param, "")).strip() not in ("", "-")
                    else "Belum Diisi"
                ) == group_value_param
            ]
        if search_param:
            def _matches_search(s):
                emp = s.get("employee_info", {})
                haystack = " ".join(
                    str(v) for v in [
                        s.get("full_name"), s.get("username"), emp.get("nip"),
                        emp.get("unit_langsung"), emp.get("unit_organisasi"),
                        emp.get("jabatan"), emp.get("jenjang_jabatan"), emp.get("pangkat_golongan"),
                    ] if v
                ).lower()
                return search_param in haystack
            leaderboard = [s for s in leaderboard if _matches_search(s)]

        total_students = len(leaderboard)
        completed_students = sum(1 for s in leaderboard if get_progress_status(s) == "completed")
        completion_pct = round((completed_students / total_students * 100), 1) if total_students > 0 else 0.0

        # Hitung JP
        total_jp = 0
        try:
            lectures = course.lectures() if callable(getattr(course, 'lectures', None)) else getattr(course, 'lectures', [])
            total_sec = sum(l.content_duration_seconds for l in lectures if hasattr(l, 'content_duration_seconds') and l.content_duration_seconds)
            total_jp = max(1, (total_sec + 2699) // 2700) if total_sec else 2
        except Exception:
            total_jp = 2

        # 3. Bangun Workbook Excel
        wb = openpyxl.Workbook()
        
        # Styles
        font_header_title = Font(name="Calibri", size=13, bold=True, color="0F766E")
        font_instansi = Font(name="Calibri", size=11, bold=True, color="1E293B")
        font_meta_lbl = Font(name="Calibri", size=10, bold=True, color="334155")
        font_meta_val = Font(name="Calibri", size=10, color="0F172A")
        
        font_th = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        fill_th = PatternFill(start_color="0F766E", end_color="0F766E", fill_type="solid")
        fill_alt = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
        fill_white = PatternFill(start_color="FFFFFF", end_color="FFFFFF", fill_type="solid")
        
        border_thin = Border(
            left=Side(style='thin', color='CBD5E1'),
            right=Side(style='thin', color='CBD5E1'),
            top=Side(style='thin', color='CBD5E1'),
            bottom=Side(style='thin', color='CBD5E1')
        )
        border_th = Border(
            left=Side(style='thin', color='0D665F'),
            right=Side(style='thin', color='0D665F'),
            top=Side(style='medium', color='0D665F'),
            bottom=Side(style='medium', color='0D665F')
        )
        
        align_center = Alignment(horizontal="center", vertical="center", wrap_text=True)
        align_left = Alignment(horizontal="left", vertical="center")
        align_right = Alignment(horizontal="right", vertical="center")

        # ----------------- SHEET 1: REKAPITULASI PELATIHAN -----------------
        ws1 = wb.active
        ws1.title = "Rekapitulasi Pelatihan"
        ws1.views.sheetView[0].showGridLines = True

        # Kop Instansi
        ws1.merge_cells("A1:Y1")
        ws1["A1"] = "SEKRETARIAT JENDERAL DEWAN PERWAKILAN DAERAH REPUBLIK INDONESIA"
        ws1["A1"].font = font_instansi
        ws1["A1"].alignment = align_center

        ws1.merge_cells("A2:Y2")
        ws1["A2"] = "BIRO ORGANISASI KEANGGOTAAN DAN KEPEGAWAIAN (LMS SETJEN DPD RI)"
        ws1["A2"].font = Font(name="Calibri", size=10, bold=True, color="475569")
        ws1["A2"].alignment = align_center

        ws1.merge_cells("A3:Y3")
        ws1["A3"] = "LAPORAN REKAPITULASI EVALUASI PELATIHAN & KEHADIRAN PEGAWAI"
        ws1["A3"].font = font_header_title
        ws1["A3"].alignment = align_center

        # Metadata Kursus
        ws1["A5"] = "Judul Pelatihan:"
        ws1["A5"].font = font_meta_lbl
        ws1["B5"] = course.title
        ws1["B5"].font = Font(name="Calibri", size=10, bold=True)

        ws1["A6"] = "Instruktur:"
        ws1["A6"].font = font_meta_lbl
        ws1["B6"] = course.teacher.user.get_full_name() if (course.teacher and course.teacher.user) else "-"
        ws1["B6"].font = font_meta_val

        ws1["A7"] = "Beban Jam Pelajaran:"
        ws1["A7"].font = font_meta_lbl
        ws1["B7"] = f"{total_jp} JP"
        ws1["B7"].font = font_meta_val

        ws1["G5"] = "Kategori / Tingkat:"
        ws1["G5"].font = font_meta_lbl
        ws1["H5"] = f"{getattr(course.category, 'title', '-')} ({course.level or 'Semua Tingkat'})"
        ws1["H5"].font = font_meta_val

        ws1["G6"] = "Total Peserta / Kelulusan:"
        ws1["G6"].font = font_meta_lbl
        ws1["H6"] = f"{total_students} Pegawai ({completed_students} Tuntas - {completion_pct}%)"
        ws1["H6"].font = font_meta_val

        ws1["G7"] = "Waktu Unduh Rekap:"
        ws1["G7"].font = font_meta_lbl
        ws1["H7"] = timezone.now().strftime("%d %B %Y %H:%M WIB")
        ws1["H7"].font = font_meta_val

        # Headers Tabel Peserta
        headers1 = [
            "No", "Peringkat", "NIP", "Nama Pegawai", "Tipe Peserta",
            "Pangkat / Golongan", "Unit Langsung", "Unit Organisasi", "Jabatan", "Jenjang Jabatan",
            "Tgl Terdaftar", "Tgl Selesai", "Durasi Belajar", "Progres (%)", "Status Ketuntasan",
            "Pre-Test", "Post-Test", "Peningkatan", "N-Gain (%)", "Efektivitas Belajar",
            "Rata-rata Kuis", "Skor Gamifikasi", "Total Poin (XP)", "Status Integritas Ujian", "No. Sertifikat"
        ]

        row_th = 9
        for col_idx, h in enumerate(headers1, start=1):
            cell = ws1.cell(row=row_th, column=col_idx, value=h)
            cell.font = font_th
            cell.fill = fill_th
            cell.alignment = align_center
            cell.border = border_th
        ws1.row_dimensions[row_th].height = 28

        # Isi Baris Data Peserta
        for idx, s in enumerate(leaderboard, start=1):
            r_idx = row_th + idx
            emp = s.get("employee_info", {})
            ls = s.get("learning_stats", {})
            cs = s.get("completion_stats", {})
            qs = s.get("quiz_stats", {})
            gs = s.get("gamification_stats", {})
            integ = s.get("integrity_check", {})

            # Dates
            st_date = cs.get("start_time")
            st_fmt = st_date[:10] if isinstance(st_date, str) and len(st_date) >= 10 else "-"
            fn_date = cs.get("finish_time")
            fn_fmt = fn_date[:10] if isinstance(fn_date, str) and len(fn_date) >= 10 else ("-" if not cs.get("is_completed") else "Tuntas")

            # Status Ketuntasan (murni berdasarkan sertifikat valid)
            p_status = get_progress_status(s)
            if p_status == "completed":
                status_tuntas = "Selesai (Sertifikat)"
            elif p_status == "in_progress":
                status_tuntas = "Sedang Progress"
            elif p_status == "not_started":
                status_tuntas = "Terdaftar, Belum Mulai"
            else:
                status_tuntas = "Belum Mendaftar"

            # Integritas
            is_valid_int = integ.get("is_valid", True)
            is_manual = integ.get("is_manual_approved", False)
            if is_manual:
                integ_txt = "Disahkan Manual"
            elif is_valid_int:
                integ_txt = "Valid"
            else:
                integ_txt = "Perlu Investigasi"

            row_vals = [
                idx,
                f"#{s.get('rank', idx)}",
                emp.get("nip", "-"),
                s.get("full_name", s.get("username", "-")),
                emp.get("user_type_label", "-"),
                emp.get("pangkat_golongan", emp.get("golongan", "-")),
                emp.get("unit_langsung", emp.get("unit_kerja", "-")),
                emp.get("unit_organisasi", "-"),
                emp.get("jabatan", "-"),
                emp.get("jenjang_jabatan", "-"),
                st_fmt,
                fn_fmt,
                cs.get("duration_human", "-"),
                cs.get("completion_percentage", 0),
                status_tuntas,
                ls.get("pre_score") if ls.get("pre_score") is not None else "-",
                ls.get("post_score") if ls.get("post_score") is not None else "-",
                f"+{ls.get('improvement', 0)}" if ls.get("has_pre") and ls.get("has_post") else "-",
                f"{ls.get('normalized_gain', 0)}%" if ls.get("has_pre") and ls.get("has_post") else "-",
                ls.get("status", "-"),
                qs.get("avg_score", 0),
                gs.get("points", 0),
                s.get("total_points", 0),
                integ_txt,
                integ.get("certificate_id") or "-"
            ]

            fill_row = fill_white if idx % 2 == 0 else fill_alt
            for col_idx, val in enumerate(row_vals, start=1):
                cell = ws1.cell(row=r_idx, column=col_idx, value=val)
                cell.font = Font(name="Calibri", size=9.5)
                cell.fill = fill_row
                cell.border = border_thin
                
                # Alignments
                if col_idx in [1, 2, 11, 12, 13, 14, 15, 16, 17, 18, 19, 24]:
                    cell.alignment = align_center
                elif col_idx in [21, 22, 23]:
                    cell.alignment = align_right
                else:
                    cell.alignment = align_left

            ws1.row_dimensions[r_idx].height = 20

        # Freeze Panes
        ws1.freeze_panes = "A10"

        # Auto-adjust column widths
        for col in ws1.columns:
            max_len = 0
            col_letter = get_column_letter(col[0].column)
            for cell in col:
                # ignore merged title rows
                if cell.row < 9:
                    continue
                val_str = str(cell.value or "")
                if len(val_str) > max_len:
                    max_len = len(val_str)
            ws1.column_dimensions[col_letter].width = max(max_len + 4, 12)

        # ----------------- SHEET 2: EVALUASI KEPUASAN & REVIEW -----------------
        ws2 = wb.create_sheet(title="Evaluasi Kepuasan")
        ws2.views.sheetView[0].showGridLines = True

        ws2.merge_cells("A1:E1")
        ws2["A1"] = "EVALUASI KEPUASAN & MASUKAN PESERTA PELATIHAN"
        ws2["A1"].font = font_header_title
        ws2["A1"].alignment = align_center

        ws2["A3"] = "Rata-rata Penilaian:"
        ws2["A3"].font = font_meta_lbl
        ws2["B3"] = f"{evaluation.get('average_rating', 0)} / 5.0 Bintang"
        ws2["B3"].font = font_meta_val

        ws2["A4"] = "Tingkat Kepuasan Peserta:"
        ws2["A4"].font = font_meta_lbl
        ws2["B4"] = f"{evaluation.get('satisfaction_rate', 0)}%"
        ws2["B4"].font = font_meta_val

        ws2["A5"] = "Total Masukan Masuk:"
        ws2["A5"].font = font_meta_lbl
        ws2["B5"] = f"{evaluation.get('total_reviews', 0)} Ulasan"
        ws2["B5"].font = font_meta_val

        headers2 = ["No", "Nama Peserta", "Rating (Bintang)", "Tanggal", "Ulasan & Masukan Pegawai"]
        row_th2 = 7
        for col_idx, h in enumerate(headers2, start=1):
            cell = ws2.cell(row=row_th2, column=col_idx, value=h)
            cell.font = font_th
            cell.fill = fill_th
            cell.alignment = align_center
            cell.border = border_th
        ws2.row_dimensions[row_th2].height = 26

        reviews = evaluation.get("reviews", [])
        for idx, rev in enumerate(reviews, start=1):
            r_idx = row_th2 + idx
            r_vals = [
                idx,
                rev.get("full_name", "-"),
                f"{rev.get('rating', 0)} Bintang",
                rev.get("date", "-"),
                rev.get("review", "-")
            ]
            fill_row = fill_white if idx % 2 == 0 else fill_alt
            for col_idx, val in enumerate(r_vals, start=1):
                cell = ws2.cell(row=r_idx, column=col_idx, value=val)
                cell.font = Font(name="Calibri", size=9.5)
                cell.fill = fill_row
                cell.border = border_thin
                if col_idx in [1, 3, 4]:
                    cell.alignment = align_center
                else:
                    cell.alignment = align_left

            ws2.row_dimensions[r_idx].height = 22

        for col in ws2.columns:
            max_len = 0
            col_letter = get_column_letter(col[0].column)
            for cell in col:
                if cell.row < 7:
                    continue
                val_str = str(cell.value or "")
                if len(val_str) > max_len:
                    max_len = len(val_str)
            ws2.column_dimensions[col_letter].width = min(max(max_len + 4, 12), 60)

        # ----------------- SHEET 3: EVALUASI KIRKPATRICK (LEVEL 1 & 2) -----------------
        ws3 = wb.create_sheet(title="Evaluasi Kirkpatrick L1 & L2")
        ws3.views.sheetView[0].showGridLines = True

        ws3.merge_cells("A1:E1")
        ws3["A1"] = "REKAPITULASI EVALUASI KEDIKLATAN MODEL KIRKPATRICK (LEVEL 1 & 2)"
        ws3["A1"].font = font_header_title
        ws3["A1"].alignment = align_center

        ws3.merge_cells("A2:E2")
        ws3["A2"] = "STANDAR PENJAMINAN MUTU PUSBANGKOM SETJEN DPD RI & LAN RI"
        ws3["A2"].font = Font(name="Calibri", size=10, bold=True, color="475569")
        ws3["A2"].alignment = align_center

        # Bagian A: Kirkpatrick Level 1 (Reaction)
        ws3["A4"] = "A. EVALUASI KIRKPATRICK LEVEL 1 (REACTION / KEPUASAN PESERTA)"
        ws3["A4"].font = Font(name="Calibri", size=11, bold=True, color="0F766E")

        avg_eval_score = float(evaluation.get('average_rating', 0.0) or 0.0)
        satisfaction_pct = float(evaluation.get('satisfaction_rate', 0.0) or 0.0)
        total_eval_reviews = int(evaluation.get('total_reviews', 0) or 0)
        pred_l1 = "Sangat Memuaskan" if avg_eval_score >= 4.5 else ("Memuaskan" if avg_eval_score >= 3.75 else ("Cukup" if avg_eval_score >= 3.0 else "Perlu Evaluasi"))

        l1_rows = [
            ("Indeks Kepuasan Rata-rata", f"{avg_eval_score:.1f} / 5.0 Skala Likert"),
            ("Persentase Kepuasan Peserta", f"{satisfaction_pct:.1f}%"),
            ("Predikat Mutu Pelatihan", pred_l1),
            ("Total Aparatur Responden", f"{total_eval_reviews} Pegawai"),
            ("Dimensi Evaluasi", "Materi & Relevansi Tupoksi, Kualitas Pengajar, Platform LMS, Dampak Awal")
        ]
        for idx, (lbl, val) in enumerate(l1_rows, start=5):
            ws3[f"A{idx}"] = lbl
            ws3[f"A{idx}"].font = font_meta_lbl
            ws3[f"B{idx}"] = val
            ws3[f"B{idx}"].font = font_meta_val

        # Bagian B: Kirkpatrick Level 2 (Learning)
        r_start_l2 = 12
        ws3[f"A{r_start_l2}"] = "B. EVALUASI KIRKPATRICK LEVEL 2 (LEARNING / CAPAIAN HASIL BELAJAR & N-GAIN)"
        ws3[f"A{r_start_l2}"].font = Font(name="Calibri", size=11, bold=True, color="0F766E")

        # Hitung rerata pre, post, n-gain dari data peserta
        valid_pre = [float(s.get("learning_stats", {}).get("pre_score")) for s in leaderboard if s.get("learning_stats", {}).get("pre_score") is not None]
        valid_post = [float(s.get("learning_stats", {}).get("post_score")) for s in leaderboard if s.get("learning_stats", {}).get("post_score") is not None]
        valid_ngain = [float(s.get("learning_stats", {}).get("normalized_gain")) for s in leaderboard if s.get("learning_stats", {}).get("normalized_gain") is not None and s.get("learning_stats", {}).get("has_pre") and s.get("learning_stats", {}).get("has_post")]

        avg_pre_val = round(sum(valid_pre) / len(valid_pre), 1) if valid_pre else 0.0
        avg_post_val = round(sum(valid_post) / len(valid_post), 1) if valid_post else 0.0
        avg_ngain_val = round(sum(valid_ngain) / len(valid_ngain), 1) if valid_ngain else 0.0
        avg_delta_val = round(avg_post_val - avg_pre_val, 1)

        pred_l2 = "Efektivitas Sangat Tinggi (g >= 70%)" if avg_ngain_val >= 70.0 else ("Efektivitas Sedang (30% <= g < 70%)" if avg_ngain_val >= 30.0 else "Peningkatan Terbatas (g < 30%)")

        l2_rows = [
            ("Rata-rata Baseline Pre-Test", f"{avg_pre_val}"),
            ("Rata-rata Nilai Akhir Post-Test", f"{avg_post_val}"),
            ("Rerata Lonjakan Nilai (Delta)", f"+{avg_delta_val} Poin"),
            ("Rerata Indeks N-Gain Hake", f"{avg_ngain_val}%"),
            ("Predikat Efektivitas Kelas", pred_l2),
            ("Tingkat Ketuntasan Materi", f"{completion_pct}% ({completed_students} dari {total_students} Tuntas)"),
            ("Metode Evaluasi Baku", "Hake's Normalized Gain Method (Standar Lembaga Administrasi Negara RI)")
        ]
        for idx, (lbl, val) in enumerate(l2_rows, start=r_start_l2+1):
            ws3[f"A{idx}"] = lbl
            ws3[f"A{idx}"].font = font_meta_lbl
            ws3[f"B{idx}"] = val
            ws3[f"B{idx}"].font = font_meta_val

        ws3.column_dimensions["A"].width = 36
        ws3.column_dimensions["B"].width = 45

        # ----------------- SHEET 4: REKAP INTERNAL DPD RI -----------------
        internal_all = [
            s for s in all_leaderboard
            if str(s.get("employee_info", {}).get("user_type", "UMUM")).upper() == "INTERNAL"
        ]
        ws4 = wb.create_sheet(title="Rekap Internal DPD RI")
        ws4.views.sheetView[0].showGridLines = True

        group_label_title = valid_group_fields.get(group_by_param, "Unit Organisasi")
        ws4.merge_cells("A1:I1")
        ws4["A1"] = f"REKAPITULASI MONITORING PEGAWAI INTERNAL SETJEN DPD RI ({group_label_title.upper()})"
        ws4["A1"].font = font_header_title
        ws4["A1"].alignment = align_center

        ws4.merge_cells("A2:I2")
        ws4["A2"] = f"Kursus: {course.title} | Total Seluruh Pegawai Internal DPD RI: {len(internal_all)} Pegawai"
        ws4["A2"].font = Font(name="Calibri", size=10, bold=True, color="475569")
        ws4["A2"].alignment = align_center

        group_map = {}
        for s in internal_all:
            emp = s.get("employee_info", {})
            raw_val = str(emp.get(group_by_param, "") or "").strip()
            g_name = raw_val if raw_val and raw_val != "-" else "Belum Diisi"
            if g_name not in group_map:
                group_map[g_name] = {
                    "name": g_name,
                    "total": 0,
                    "completed": 0,
                    "in_progress": 0,
                    "not_started": 0,
                    "not_enrolled": 0,
                }
            group_map[g_name]["total"] += 1
            st = get_progress_status(s)
            group_map[g_name][st] += 1

        grouped_rows = sorted(
            group_map.values(),
            key=lambda g: (-g["completed"], -g["total"], g["name"])
        )

        headers4 = [
            "No",
            group_label_title,
            "Total Pegawai",
            "Sudah Menyelesaikan (Sertifikat)",
            "Sedang Progress",
            "Terdaftar, Belum Mulai",
            "Belum Mendaftar",
            "Rasio Selesai / Total",
            "Ketuntasan (%)",
        ]
        row_th4 = 4
        for col_idx, h in enumerate(headers4, start=1):
            cell = ws4.cell(row=row_th4, column=col_idx, value=h)
            cell.font = font_th
            cell.fill = fill_th
            cell.alignment = align_center
            cell.border = border_th
        ws4.row_dimensions[row_th4].height = 26

        for idx, g in enumerate(grouped_rows, start=1):
            r_idx = row_th4 + idx
            pct_done = round((g["completed"] / g["total"] * 100), 1) if g["total"] > 0 else 0.0
            vals4 = [
                idx,
                g["name"],
                g["total"],
                g["completed"],
                g["in_progress"],
                g["not_started"],
                g["not_enrolled"],
                f"{g['completed']} / {g['total']}",
                f"{pct_done}%",
            ]
            fill_row = fill_white if idx % 2 == 0 else fill_alt
            for col_idx, val in enumerate(vals4, start=1):
                cell = ws4.cell(row=r_idx, column=col_idx, value=val)
                cell.font = Font(name="Calibri", size=9.5)
                cell.fill = fill_row
                cell.border = border_thin
                cell.alignment = align_left if col_idx == 2 else align_center
            ws4.row_dimensions[r_idx].height = 20

        ws4.column_dimensions["A"].width = 6
        ws4.column_dimensions["B"].width = 42
        ws4.column_dimensions["C"].width = 16
        ws4.column_dimensions["D"].width = 30
        ws4.column_dimensions["E"].width = 18
        ws4.column_dimensions["F"].width = 22
        ws4.column_dimensions["G"].width = 18
        ws4.column_dimensions["H"].width = 20
        ws4.column_dimensions["I"].width = 16

        # 4. Generate Output Buffer
        output = io.BytesIO()
        wb.save(output)
        output.seek(0)

        clean_title = "".join(c for c in course.title if c.isalnum() or c in (' ', '_', '-')).strip().replace(' ', '_')[:35]
        timestamp = timezone.now().strftime("%Y%m%d_%H%M")
        filename = f"Rekapitulasi_Pelatihan_{clean_title}_{timestamp}.xlsx"

        # ✨ PHASE 65: Catat Log Ekspor Rekapitulasi Nilai & Kehadiran Excel
        try:
            api_models.ActivityLog.objects.create(
                user=request.user,
                activity_type='grades_exported',
                role_at_time='instructor',
                course=course,
                title=f"Ekspor Rekap Nilai: {course.title}",
                description=f"Mengunduh rekapitulasi nilai dan kehadiran pelatihan '{course.title}' ke format Excel ({filename}).",
                success=True,
                metadata={
                    'course_id': str(course.id),
                    'course_title': course.title,
                    'filename': filename,
                    'exported_at': str(timezone.now())
                }
            )
        except Exception as log_e:
            print(f"[ActivityLog] Error logging grade export: {log_e}")

        response = HttpResponse(
            output.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        )
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        response['Access-Control-Expose-Headers'] = 'Content-Disposition'
        return response


# ============================================================================
# ✨ INSTRUCTOR COURSE CERTIFICATE TEMPLATE MANAGEMENT
# ============================================================================

@method_decorator(csrf_exempt, name='dispatch')
class TeacherCourseCertificateTemplateAPIView(APIView):
    """
    Endpoint Instruktur untuk membaca dan mengelola template sertifikat khusus per kursus.
    Jika 'use_system_default' bernilai True, kursus otomatis menggunakan sertifikat default sistem LMSetjen DPD RI.
    Jika 'use_system_default' bernilai False, kursus menggunakan kustomisasi yang dibuat instruktur.
    """
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def _get_course_and_verify(self, request, course_id):
        try:
            course = api_models.Course.objects.get(course_id=course_id)
        except api_models.Course.DoesNotExist:
            return None, Response({'error': 'Kursus tidak ditemukan'}, status=status.HTTP_404_NOT_FOUND)

        is_admin = getattr(request.user, 'is_admin', False) or getattr(request.user, 'is_staff', False)
        if course.teacher.user != request.user and not is_admin:
            return None, Response({'error': 'Akses ditolak. Anda bukan instruktur pengampu kursus ini.'}, status=status.HTTP_403_FORBIDDEN)

        return course, None

    def get(self, request, course_id):
        course, err_response = self._get_course_and_verify(request, course_id)
        if err_response:
            return err_response

        template = getattr(course, 'certificate_template', None)
        system_default = api_models.CertificateTemplateConfig.get_active_config()
        effective_template = api_models.CertificateTemplateConfig.get_template_for_course(course)

        curriculum_modules = []
        try:
            for idx, variant in enumerate(course.curriculum(), start=1):
                curriculum_modules.append({
                    'no': idx,
                    'title': variant.title,
                    'jp': 2
                })
        except Exception:
            pass

        data = {
            'use_system_default': template.use_system_default if template else True,
            'template': api_serializer.CertificateTemplateConfigSerializer(template, context={'request': request}).data if template else None,
            'effective_template': api_serializer.CertificateTemplateConfigSerializer(effective_template, context={'request': request}).data,
            'system_default': api_serializer.CertificateTemplateConfigSerializer(system_default, context={'request': request}).data,
            'course_curriculum_modules': curriculum_modules,
            'course': {
                'id': course.id,
                'course_id': course.course_id,
                'title': course.title,
                'slug': course.slug,
                'level': course.level,
                'category': course.category.title if course.category else 'Umum',
                'teacher_name': course.teacher.full_name if course.teacher else '',
                'total_jam_pelatihan': course.total_jam_pelatihan,
            }
        }
        return Response(data, status=status.HTTP_200_OK)

    def post(self, request, course_id):
        course, err_response = self._get_course_and_verify(request, course_id)
        if err_response:
            return err_response

        template, created = api_models.CertificateTemplateConfig.objects.get_or_create(
            course=course,
            defaults={
                'template_name': f"Template Khusus - {course.title[:40]}",
                'use_system_default': False,
                'is_active': True,
            }
        )

        data = request.data
        use_default_val = data.get('use_system_default')
        if use_default_val is not None:
            if isinstance(use_default_val, str):
                template.use_system_default = use_default_val.lower() in ('true', '1', 'yes')
            else:
                template.use_system_default = bool(use_default_val)

        # Update styling fields
        text_fields = [
            'template_name', 'primary_color', 'accent_color', 'title_font', 'body_font',
            'agency_sup', 'agency_main', 'agency_sub',
            'certificate_title', 'certificate_subtitle', 'statement_text',
            'signatory_title', 'signatory_sub_title', 'signatory_name', 'signatory_nip',
            'instructor_title', 'second_page_title', 'second_page_subtitle'
        ]
        for f in text_fields:
            if f in data and data[f] is not None:
                setattr(template, f, data[f])

        # Page count (1 or 2 pages)
        if 'page_count' in data and data['page_count'] is not None:
            try:
                template.page_count = int(data['page_count'])
            except (ValueError, TypeError):
                template.page_count = 1

        # Curriculum table data for Page 2
        if 'curriculum_table_data' in data:
            raw_table = data.get('curriculum_table_data')
            if isinstance(raw_table, str):
                try:
                    import json
                    template.curriculum_table_data = json.loads(raw_table)
                except Exception:
                    pass
            elif isinstance(raw_table, list):
                template.curriculum_table_data = raw_table

        # Boolean toggles
        bool_fields = [
            'show_gold_seal', 'show_watermark', 'show_bpsdm_logo', 'show_qr_code',
            'show_instructor_signature', 'show_predicate', 'show_stamp', 'show_logo_left', 'is_active'
        ]
        for f in bool_fields:
            if f in data:
                val = data[f]
                if isinstance(val, str):
                    setattr(template, f, val.lower() in ('true', '1', 'yes'))
                else:
                    setattr(template, f, bool(val))

        # Handle PPTX template upload
        pptx_feedback = None
        if 'pptx_template' in request.FILES:
            uploaded_pptx = request.FILES['pptx_template']
            template.pptx_template = uploaded_pptx
            try:
                from api.certificate_template_generator import inspect_pptx_placeholders
                pptx_feedback = inspect_pptx_placeholders(uploaded_pptx)
            except Exception as e:
                logger.warning(f"Could not inspect PPTX placeholders: {e}")

        # Handle custom background upload
        if 'custom_background' in request.FILES:
            template.custom_background = request.FILES['custom_background']
        elif data.get('remove_custom_background') in (True, 'true', '1'):
            if template.custom_background:
                template.custom_background.delete(save=False)
            template.custom_background = None

        # Handle instructor signature upload
        if 'instructor_signature_image' in request.FILES:
            template.instructor_signature_image = request.FILES['instructor_signature_image']
        elif data.get('remove_instructor_signature') in (True, 'true', '1'):
            if template.instructor_signature_image:
                template.instructor_signature_image.delete(save=False)
            template.instructor_signature_image = None

        # Handle official signatory signature upload
        if 'signatory_signature_image' in request.FILES:
            template.signatory_signature_image = request.FILES['signatory_signature_image']
        elif data.get('remove_signatory_signature') in (True, 'true', '1'):
            if template.signatory_signature_image:
                template.signatory_signature_image.delete(save=False)
            template.signatory_signature_image = None

        # Handle stamp image upload
        if 'stamp_image' in request.FILES:
            template.stamp_image = request.FILES['stamp_image']
        elif data.get('remove_stamp_image') in (True, 'true', '1'):
            if template.stamp_image:
                template.stamp_image.delete(save=False)
            template.stamp_image = None

        # Handle custom left logo upload
        if 'logo_left' in request.FILES:
            template.logo_left = request.FILES['logo_left']
        elif data.get('remove_logo_left') in (True, 'true', '1'):
            if template.logo_left:
                template.logo_left.delete(save=False)
            template.logo_left = None

        # Handle custom right logo upload
        if 'logo_right' in request.FILES:
            template.logo_right = request.FILES['logo_right']
        elif data.get('remove_logo_right') in (True, 'true', '1'):
            if template.logo_right:
                template.logo_right.delete(save=False)
            template.logo_right = None

        template.save()

        # Sync immediately to published/parent version ONLY when edited directly by Admin
        is_admin_user = (
            getattr(request.user, 'is_admin', False)
            or getattr(request.user, 'is_staff', False)
            or getattr(request.user, 'is_superuser', False)
        )
        is_admin_direct = str(data.get('is_admin_direct', '')).lower() in ('true', '1', 'yes')
        if is_admin_user and is_admin_direct:
            if not course.is_published_version:
                for pub in course.published_copies.filter(is_published_version=True):
                    course.sync_certificate_template_to(pub)
            elif course.parent_course:
                course.sync_certificate_template_to(course.parent_course)

        effective = api_models.CertificateTemplateConfig.get_template_for_course(course)
        return Response({
            'message': 'Konfigurasi template sertifikat kursus berhasil disimpan.',
            'use_system_default': template.use_system_default,
            'template': api_serializer.CertificateTemplateConfigSerializer(template, context={'request': request}).data,
            'effective_template': api_serializer.CertificateTemplateConfigSerializer(effective, context={'request': request}).data,
            'pptx_feedback': pptx_feedback
        }, status=status.HTTP_200_OK)


@method_decorator(csrf_exempt, name='dispatch')
class TeacherCourseCertificateTemplateResetAPIView(APIView):
    """Reset template sertifikat kursus agar kembali menggunakan default sistem LMSetjen DPD RI."""
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def post(self, request, course_id):
        try:
            course = api_models.Course.objects.get(course_id=course_id)
        except api_models.Course.DoesNotExist:
            return Response({'error': 'Kursus tidak ditemukan'}, status=status.HTTP_404_NOT_FOUND)

        is_admin = getattr(request.user, 'is_admin', False) or getattr(request.user, 'is_staff', False)
        if course.teacher.user != request.user and not is_admin:
            return Response({'error': 'Akses ditolak.'}, status=status.HTTP_403_FORBIDDEN)

        template = getattr(course, 'certificate_template', None)
        if template:
            template.use_system_default = True
            template.save()

        is_admin_direct = str(request.data.get('is_admin_direct', '')).lower() in ('true', '1', 'yes')
        if is_admin and is_admin_direct:
            if not course.is_published_version:
                for pub in course.published_copies.filter(is_published_version=True):
                    course.sync_certificate_template_to(pub)
            elif course.parent_course:
                course.sync_certificate_template_to(course.parent_course)

        default_config = api_models.CertificateTemplateConfig.get_active_config()
        return Response({
            'message': 'Template sertifikat kursus berhasil di-reset ke Default Sistem LMSetjen DPD RI.',
            'use_system_default': True,
            'effective_template': api_serializer.CertificateTemplateConfigSerializer(default_config, context={'request': request}).data
        }, status=status.HTTP_200_OK)


@method_decorator(csrf_exempt, name='dispatch')
class TeacherCourseCertificateTemplateDownloadPPTXAPIView(APIView):
    """Download master PowerPoint (.pptx) template yang disesuaikan untuk kursus ini."""
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def get(self, request, course_id):
        try:
            course = api_models.Course.objects.get(course_id=course_id)
        except api_models.Course.DoesNotExist:
            return Response({'error': 'Kursus tidak ditemukan'}, status=status.HTTP_404_NOT_FOUND)

        try:
            from api.certificate_template_generator import create_default_certificate_pptx
            effective_config = api_models.CertificateTemplateConfig.get_template_for_course(course)
            pptx_stream = create_default_certificate_pptx(config=effective_config, course=course)

            clean_title = "".join(c for c in course.title if c.isalnum() or c in (' ', '_', '-')).strip().replace(' ', '_')[:30]
            filename = f"Master_Template_Sertifikat_{clean_title}_{course.course_id}.pptx"

            response = HttpResponse(
                pptx_stream.getvalue(),
                content_type="application/vnd.openxmlformats-officedocument.presentationml.presentation"
            )
            response['Content-Disposition'] = f'attachment; filename="{filename}"'
            response['Access-Control-Expose-Headers'] = 'Content-Disposition'
            return response
        except Exception as e:
            logger.error(f"[TeacherCourseCertificatePPTX] Error generating PPTX: {e}")
            return Response({'error': f'Gagal menghasilkan master PPTX: {str(e)}'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class TeacherCourseSendNudgeAPIView(APIView):
    """
    Kirim pengingat belajar (in-app notification) ke daftar peserta/pegawai yang belum tuntas
    atau belum mendaftar pada kursus, dengan perlindungan anti-spam cooldown 24 jam.
    Dapat diakses oleh Instruktur pengampu kursus maupun Admin/Staff.
    """
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    COOLDOWN_HOURS = 24
    MAX_RECIPIENTS_PER_CALL = 500

    def post(self, request, course_id):
        from datetime import timedelta

        course = None
        if str(course_id).isdigit():
            course = api_models.Course.objects.filter(
                Q(course_id=str(course_id)) | Q(id=int(course_id))
            ).first()
        if not course:
            course = api_models.Course.objects.filter(course_id=str(course_id)).first()
        if not course:
            course = api_models.Course.objects.filter(slug=str(course_id)).first()
        if not course:
            return Response({"error": "Kursus tidak ditemukan"}, status=status.HTTP_404_NOT_FOUND)

        user = request.user
        is_staff = getattr(user, 'is_staff', False) or getattr(user, 'is_admin', False)
        teacher = api_models.Teacher.objects.filter(user=user).first()
        related_course_ids = course.get_related_course_ids() if hasattr(course, 'get_related_course_ids') else {course.id}

        if not is_staff and (not teacher or (course.teacher != teacher and not api_models.Course.objects.filter(id__in=related_course_ids, teacher=teacher).exists())):
            return Response({"error": "Akses ditolak. Anda bukan instruktur untuk kursus ini."}, status=status.HTTP_403_FORBIDDEN)

        raw_user_ids = request.data.get("user_ids") or []
        if not isinstance(raw_user_ids, list) or len(raw_user_ids) == 0:
            return Response({"error": "Pilih minimal satu peserta/pegawai untuk dikirimi pengingat."}, status=status.HTTP_400_BAD_REQUEST)

        clean_ids = []
        seen_ids = set()
        for uid in raw_user_ids[:self.MAX_RECIPIENTS_PER_CALL]:
            try:
                val = int(uid)
                if val not in seen_ids:
                    seen_ids.add(val)
                    clean_ids.append(val)
            except (TypeError, ValueError):
                continue

        if not clean_ids:
            return Response({"error": "Daftar ID peserta tidak valid."}, status=status.HTTP_400_BAD_REQUEST)

        custom_message = str(request.data.get("custom_message") or "").strip()
        cutoff = timezone.now() - timedelta(hours=self.COOLDOWN_HOURS)
        recent_nudged_ids = set(
            api_models.Notification.objects.filter(
                course=course,
                type="Learning Reminder",
                date__gte=cutoff,
                user_id__in=clean_ids,
            ).values_list("user_id", flat=True)
        )

        eligible_ids = [uid for uid in clean_ids if uid not in recent_nudged_ids]
        target_users = list(User.objects.filter(id__in=eligible_ids, is_active=True))

        sender_role = "Admin SDM" if is_staff else "Instruktur"
        sender_name = getattr(user, 'full_name', None) or user.get_full_name() or user.username
        default_msg = (
            f"Pengingat dari {sender_role} ({sender_name}): Anda diharapkan segera mendaftar dan/atau "
            f"menyelesaikan pelatihan '{course.title}' hingga memperoleh sertifikat."
        )
        final_message = f"{default_msg} Catatan: {custom_message}" if custom_message else default_msg
        notif_title = f"Pengingat Pelatihan: {course.title}"

        if target_users:
            api_models.Notification.objects.bulk_create([
                api_models.Notification(
                    user=u,
                    teacher=None,
                    course=course,
                    type="Learning Reminder",
                    title=notif_title,
                    message=final_message,
                    seen=False,
                )
                for u in target_users
            ])

            try:
                api_models.ActivityLog.objects.create(
                    user=user,
                    activity_type='learning_nudge_sent',
                    role_at_time='admin' if is_staff else 'instructor',
                    course=course,
                    title=f"Kirim Pengingat Belajar: {course.title}",
                    description=f"Mengirim pengingat belajar ke {len(target_users)} peserta/pegawai ({len(recent_nudged_ids)} dilewati karena cooldown {self.COOLDOWN_HOURS} jam).",
                    success=True,
                    metadata={
                        'course_id': str(course.id),
                        'sent_count': len(target_users),
                        'skipped_cooldown_count': len(recent_nudged_ids),
                    }
                )
            except Exception:
                pass

        return Response({
            "success": True,
            "sent_count": len(target_users),
            "skipped_cooldown_count": len(recent_nudged_ids),
            "cooldown_hours": self.COOLDOWN_HOURS,
            "message": (
                f"Pengingat berhasil dikirim ke {len(target_users)} peserta."
                + (f" ({len(recent_nudged_ids)} peserta dilewati karena baru diingatkan < {self.COOLDOWN_HOURS} jam)." if recent_nudged_ids else "")
            ),
        }, status=status.HTTP_200_OK)
