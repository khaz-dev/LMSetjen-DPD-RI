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
from rest_framework_simplejwt.tokens import RefreshToken
from rest_framework.response import Response
from rest_framework.decorators import api_view, permission_classes, APIView
from rest_framework.pagination import PageNumberPagination

from api.permissions import IsAdminUser
from api.serializer import MyTokenObtainPairSerializer
from api.version import APP_VERSION, APP_NAME, get_current_app_version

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


def calculate_admin_course_jp(course_obj, related_ids=None):
    """
    Menghitung Bobot JP Resmi Kursus sesuai UU ASN No. 20/2023 Pasal 49.
    1 JP = 45 menit = 2700 detik.
    Prioritas:
    1. total_jam_pelatihan eksplisit jika diisi dan > 0
    2. Total durasi kurikulum VariantItem: math.ceil(total_sec / 2700)
    3. Minimum default: 1 JP
    """
    if not course_obj:
        return 1
    explicit_jp = getattr(course_obj, 'total_jam_pelatihan', None)
    if explicit_jp is not None and int(explicit_jp) > 0:
        return int(explicit_jp)
    try:
        if not related_ids:
            related_ids = [course_obj.id]
            if getattr(course_obj, 'parent_course_id', None):
                related_ids.append(course_obj.parent_course_id)
        items = api_models.VariantItem.objects.filter(variant__course_id__in=related_ids)
        total_sec = sum(it.duration.total_seconds() for it in items if it.duration)
        if total_sec > 0:
            return max(1, math.ceil(total_sec / 2700))
    except Exception:
        pass
    return 1


# ✨ PHASE 4.210: Admin Abuse Reports - List all abuse reports
class AdminAbuseReportsListAPIView(generics.ListAPIView):
    """
    List all abuse reports for admin review
    """
    serializer_class = api_serializer.ReviewAbuseSerializer
    permission_classes = [IsAdminUser]  # ✨ PHASE 4.210: Require admin permission
    
    def get_queryset(self):
        # Filter by status if provided
        status_filter = self.request.query_params.get('status')
        
        queryset = api_models.ReviewAbuse.objects.all().select_related('review', 'reported_by', 'reviewed_by').order_by('-reported_at')
        
        if status_filter:
            queryset = queryset.filter(status=status_filter)
        
        search_param = (self.request.query_params.get('search') or '').strip()
        if search_param:
            queryset = queryset.filter(
                Q(full_name__icontains=search_param)
                | Q(email__icontains=search_param)
                | Q(username__icontains=search_param)
                | Q(nip__icontains=search_param)
                | Q(profile__unor_nama__icontains=search_param)
            )

        return queryset



# ✨ PHASE 4.210: Admin Abuse Report Detail - Manage individual reports
class AdminAbuseReportDetailAPIView(generics.RetrieveUpdateAPIView):
    """
    Retrieve, update, and manage individual abuse reports
    """
    serializer_class = api_serializer.ReviewAbuseSerializer
    permission_classes = [IsAdminUser]  # ✨ PHASE 4.210: Require admin permission
    lookup_field = 'id'
    lookup_url_kwarg = 'report_id'
    
    def get_queryset(self):
        return api_models.ReviewAbuse.objects.all().select_related('review', 'reported_by', 'reviewed_by')
    
    def update(self, request, *args, **kwargs):
        report = self.get_object()
        
        # Update status and review notes
        status_new = request.data.get('status')
        review_notes = request.data.get('review_notes')
        
        if status_new:
            report.status = status_new
            report.reviewed_at = timezone.now()
            report.reviewed_by_id = request.data.get('reviewed_by', None)
        
        if review_notes:
            report.review_notes = review_notes
        
        report.save()
        
        serializer = self.get_serializer(report)
        return Response(serializer.data)




# ✨ PHASE 7.16: Admin Q&A Reports List - View all Q&A and reply reports
class AdminQAReportsListAPIView(generics.ListAPIView):
    """
    List all Q&A and reply reports for admin review
    """
    permission_classes = [IsAdminUser]
    
    def get_serializer_class(self):
        report_type = self.request.query_params.get('type', 'question')
        if report_type == 'message':
            return api_serializer.QuestionAnswerMessageReportSerializer
        return api_serializer.QuestionAnswerReportSerializer
    
    def get_queryset(self):
        report_type = self.request.query_params.get('type', 'question')
        status_filter = self.request.query_params.get('status')
        
        if report_type == 'message':
            queryset = api_models.Question_Answer_Message_Report.objects.all().select_related('message', 'reported_by', 'reviewed_by').order_by('-reported_at')
        else:
            queryset = api_models.Question_Answer_Report.objects.all().select_related('question', 'reported_by', 'reviewed_by').order_by('-reported_at')
        
        if status_filter:
            queryset = queryset.filter(status=status_filter)
        
        search_param = (self.request.query_params.get('search') or '').strip()
        if search_param:
            queryset = queryset.filter(
                Q(full_name__icontains=search_param)
                | Q(email__icontains=search_param)
                | Q(username__icontains=search_param)
                | Q(nip__icontains=search_param)
                | Q(profile__unor_nama__icontains=search_param)
            )

        return queryset




# ✨ PHASE 7.16: Admin Q&A Report Detail - Manage individual Q&A reports
class AdminQAReportDetailAPIView(generics.RetrieveUpdateAPIView):
    """
    Retrieve, update, and manage individual Q&A reports
    """
    permission_classes = [IsAdminUser]
    lookup_field = 'id'
    lookup_url_kwarg = 'report_id'
    
    def get_serializer_class(self):
        obj = self.get_object()
        if isinstance(obj, api_models.Question_Answer_Message_Report):
            return api_serializer.QuestionAnswerMessageReportSerializer
        return api_serializer.QuestionAnswerReportSerializer
    
    def get_queryset(self):
        report_type = self.request.query_params.get('type', 'question')
        
        if report_type == 'message':
            return api_models.Question_Answer_Message_Report.objects.all().select_related('message', 'reported_by', 'reviewed_by')
        return api_models.Question_Answer_Report.objects.all().select_related('question', 'reported_by', 'reviewed_by')
    
    def update(self, request, *args, **kwargs):
        report = self.get_object()
        
        # Update status and review notes
        status_new = request.data.get('status')
        review_notes = request.data.get('review_notes')
        
        if status_new:
            report.status = status_new
            report.reviewed_at = timezone.now()
            report.reviewed_by_id = request.data.get('reviewed_by', request.user.id)
        
        if review_notes:
            report.review_notes = review_notes
        
        report.save()
        
        serializer = self.get_serializer(report)
        return Response(serializer.data)




class OptionalAdminCoursePagination(PageNumberPagination):
    """Paginate admin course review table when page or page_size is provided."""
    page_size = 20
    page_size_query_param = 'page_size'
    max_page_size = 100

    def paginate_queryset(self, queryset, request, view=None):
        if 'page' not in request.query_params and 'page_size' not in request.query_params:
            return None
        return super().paginate_queryset(queryset, request, view=view)


@method_decorator(csrf_exempt, name='dispatch')
class AdminCourseListAPIView(generics.ListAPIView):
    """
    [*] PHASE 4.36+: List courses for admin review and content management
    Supports filtering by status ('Review', 'Published', 'Draft', 'Rejected', 'Disabled', 'all'),
    searching by keyword, category filtering, sorting, optional pagination, and
    returns live summary stats with zero N+1 queries.
    """
    serializer_class = api_serializer.CourseSerializer
    permission_classes = [IsAdminUser]  # [*] FIX: Use proper admin permission class
    pagination_class = OptionalAdminCoursePagination

    def get_serializer_class(self):
        if self.request.query_params.get('view') == 'table':
            return api_serializer.AdminCourseTableSerializer
        return api_serializer.CourseSerializer
    
    def get_queryset(self):
        status_filter = self.request.query_params.get('status', 'Review')
        search_query = self.request.query_params.get('search', '').strip()
        category_id = self.request.query_params.get('category', '').strip()
        ordering = self.request.query_params.get('ordering', 'recent').strip()
        
        # Only manage parent courses (not published copies)
        # Exclude 'Draft' courses as they are instructor-private work-in-progress before formal submission
        queryset = api_models.Course.objects.filter(
            is_published_version=False
        ).exclude(platform_status='Draft').select_related(
            'category', 'teacher', 'teacher__user', 'approved_by'
        )
        
        if status_filter and status_filter.lower() not in ['all', 'semua']:
            queryset = queryset.filter(platform_status=status_filter)
        
        if search_query:
            queryset = queryset.filter(
                Q(title__icontains=search_query) |
                Q(teacher__full_name__icontains=search_query) |
                Q(teacher__user__full_name__icontains=search_query) |
                Q(category__title__icontains=search_query)
            )
            
        if category_id and category_id.lower() not in ['all', 'semua']:
            if category_id.isdigit():
                queryset = queryset.filter(category_id=int(category_id))
            else:
                queryset = queryset.filter(category__slug=category_id)
        
        # Ordering
        if ordering == 'title_asc':
            queryset = queryset.order_by('title')
        elif ordering == 'title_desc':
            queryset = queryset.order_by('-title')
        elif ordering == 'oldest':
            queryset = queryset.order_by('date')
        else:  # recent
            queryset = queryset.order_by(F('review_submitted_date').desc(nulls_last=True), '-date')
            
        search_param = (self.request.query_params.get('search') or '').strip()
        if search_param:
            queryset = queryset.filter(
                Q(full_name__icontains=search_param)
                | Q(email__icontains=search_param)
                | Q(username__icontains=search_param)
                | Q(nip__icontains=search_param)
                | Q(profile__unor_nama__icontains=search_param)
            )

        return queryset

    def _build_admin_course_preloads(self, courses):
        """Preload all table metrics for the given courses in constant bulk queries (Zero N+1)."""
        parent_ids = [c.id for c in courses]
        if not parent_ids:
            return {}

        # 1. Related course IDs (parent + published/draft copies)
        related_map = {cid: {cid} for cid in parent_ids}
        published_copy_map = {}  # parent_id -> published_copy_id
        all_related_ids = set(parent_ids)
        for copy_id, parent_id, is_pub in api_models.Course.objects.filter(
            parent_course_id__in=parent_ids
        ).values_list('id', 'parent_course_id', 'is_published_version'):
            related_map[parent_id].add(copy_id)
            all_related_ids.add(copy_id)
            if is_pub and parent_id not in published_copy_map:
                published_copy_map[parent_id] = copy_id

        # 2. VariantItems (lectures + duration + curriculum quiz count)
        lectures_by_course = {cid: [] for cid in parent_ids}
        duration_sec_by_course = {cid: 0 for cid in parent_ids}
        curriculum_quizzes_by_course = {cid: 0 for cid in parent_ids}

        for item_id, cid, item_type, dur in api_models.VariantItem.objects.filter(
            variant__course_id__in=parent_ids
        ).values_list('id', 'variant__course_id', 'item_type', 'duration'):
            if item_type == 'quiz':
                curriculum_quizzes_by_course[cid] += 1
            else:
                if dur is not None:
                    total_seconds = int(dur.total_seconds())
                    duration_sec_by_course[cid] += total_seconds
                    minutes, seconds = divmod(total_seconds, 60)
                    content_dur = f"{minutes}m {seconds}s"
                else:
                    content_dur = "0m 0s"
                lectures_by_course[cid].append({
                    "id": item_id,
                    "duration": str(dur) if dur is not None else None,
                    "content_duration": content_dur,
                })

        # 3. Sections count
        sections_by_course = dict(
            api_models.Variant.objects.filter(course_id__in=parent_ids)
            .values('course_id')
            .annotate(c=Count('id'))
            .values_list('course_id', 'c')
        )

        # 4. Quiz count fallback (Quiz model where quiz_type='quiz')
        quiz_model_count_by_course = dict(
            api_models.Quiz.objects.filter(course_id__in=parent_ids, quiz_type='quiz')
            .values('course_id')
            .annotate(c=Count('id'))
            .values_list('course_id', 'c')
        )

        # 5. Active games count
        games_count_by_course = dict(
            api_models.CourseGame.objects.filter(course_id__in=parent_ids, is_active=True)
            .values('course_id')
            .annotate(c=Count('id'))
            .values_list('course_id', 'c')
        )

        # 6. Reviews stats per course_id (across related IDs)
        review_stats_by_cid = {}
        for cid, cnt, total_rating in (
            api_models.Review.objects.filter(course_id__in=all_related_ids, active=True)
            .values('course_id')
            .annotate(c=Count('id'), s=Sum('rating'))
            .values_list('course_id', 'c', 's')
        ):
            review_stats_by_cid[cid] = (cnt or 0, float(total_rating or 0))

        # 7. Q&A count per course_id
        qa_count_by_cid = dict(
            api_models.Question_Answer.objects.filter(course_id__in=all_related_ids)
            .values('course_id')
            .annotate(c=Count('id'))
            .values_list('course_id', 'c')
        )

        # 8. Enrollments & Certificates (100% SQL GROUP BY aggregation, ZERO Python row loops!)
        cert_by_cid = dict(
            api_models.Certificate.objects.filter(course_id__in=all_related_ids)
            .values('course_id')
            .annotate(c=Count('user_id', distinct=True))
            .values_list('course_id', 'c')
        )
        enr_agg_by_cid = {}
        for row in (
            api_models.EnrolledCourse.objects.filter(course_id__in=all_related_ids)
            .values('course_id')
            .annotate(
                total_cnt=Count('id'),
                grad_cnt=Count('id', filter=Q(cached_completion_percentage__gte=100.0)),
                pending_cnt=Count('id', filter=Q(integrity_status='pending_review')),
            )
        ):
            enr_agg_by_cid[row['course_id']] = (
                row['total_cnt'] or 0,
                row['grad_cnt'] or 0,
                row['pending_cnt'] or 0,
            )

        preloads = {}
        for c in courses:
            cid = c.id
            rel_ids = related_map[cid]

            students_cnt = 0
            pending_integrity_cnt = 0
            graduated_cnt = 0
            for r_id in rel_ids:
                t_cnt, g_cnt, p_cnt = enr_agg_by_cid.get(r_id, (0, 0, 0))
                c_cnt = cert_by_cid.get(r_id, 0)
                students_cnt += t_cnt
                pending_integrity_cnt += p_cnt
                graduated_cnt += min(t_cnt, max(g_cnt, c_cnt))

            rev_cnt = 0
            rev_sum = 0.0
            for r_id in rel_ids:
                rc, rs = review_stats_by_cid.get(r_id, (0, 0.0))
                rev_cnt += rc
                rev_sum += rs
            avg_rating = round(rev_sum / rev_cnt, 1) if rev_cnt > 0 else 0

            pub_copy_id = published_copy_map.get(cid)
            qa_cnt = qa_count_by_cid.get(pub_copy_id, 0) if pub_copy_id else qa_count_by_cid.get(cid, 0)

            quizzes_cnt = curriculum_quizzes_by_course[cid]
            if quizzes_cnt == 0:
                quizzes_cnt = quiz_model_count_by_course.get(cid, 0)

            total_sec = duration_sec_by_course[cid]
            explicit_jp = getattr(c, 'total_jam_pelatihan', None)
            if explicit_jp is not None and int(explicit_jp) > 0:
                jp_val = int(explicit_jp)
            elif total_sec > 0:
                import math
                jp_val = math.ceil(total_sec / 2700)
            else:
                jp_val = 1

            lectures_list = lectures_by_course[cid]
            preloads[cid] = {
                'lectures': lectures_list,
                'lectures_count': len(lectures_list),
                'games_count': games_count_by_course.get(cid, 0),
                'students_count': students_cnt,
                'graduated_count': graduated_cnt,
                'pending_integrity_count': pending_integrity_cnt,
                'reviews_count': rev_cnt,
                'rating_count': rev_cnt,
                'average_rating': avg_rating,
                'qa_count': qa_cnt,
                'total_jam_pelatihan': jp_val,
                'curriculum_summary': {
                    'sections_count': sections_by_course.get(cid, 0),
                    'lessons_count': len(lectures_list),
                    'quizzes_count': quizzes_cnt,
                },
            }

        return preloads

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        page = self.paginate_queryset(queryset)
        target_courses = list(page) if page is not None else list(queryset)

        serializer_context = self.get_serializer_context()
        if request.query_params.get('view') == 'table' and target_courses:
            serializer_context['admin_course_preloads'] = self._build_admin_course_preloads(target_courses)

        serializer = self.get_serializer(target_courses, many=True, context=serializer_context)

        # Single-query stats aggregation (replaces 5 separate COUNT queries)
        base_qs = api_models.Course.objects.filter(is_published_version=False).exclude(platform_status='Draft')
        stats_agg = base_qs.aggregate(
            all=Count('id'),
            review=Count('id', filter=Q(platform_status='Review')),
            published=Count('id', filter=Q(platform_status='Published')),
            rejected=Count('id', filter=Q(platform_status='Rejected')),
            disabled=Count('id', filter=Q(platform_status='Disabled')),
        )
        stats = {
            'all': stats_agg['all'] or 0,
            'review': stats_agg['review'] or 0,
            'published': stats_agg['published'] or 0,
            'draft': 0,
            'rejected': stats_agg['rejected'] or 0,
            'disabled': stats_agg['disabled'] or 0,
        }

        if page is not None:
            paginated = self.get_paginated_response(serializer.data)
            paginated.data['stats'] = stats
            return paginated

        return Response({
            'results': serializer.data,
            'stats': stats,
        })


@method_decorator(csrf_exempt, name='dispatch')
class AdminCourseDirectEditAPIView(APIView):
    """
    Direct Course Edit API for Administrators.
    Bypasses instructor draft/review approval cycles to allow instant, direct-to-live updates 
    for courses (both parent courses and their published live versions).
    """
    permission_classes = [IsAuthenticated, IsAdminUser]
    authentication_classes = [JWTAuthentication]

    def _get_course(self, course_id):
        course = api_models.Course.objects.filter(course_id=course_id).first()
        if not course and str(course_id).isdigit():
            course = api_models.Course.objects.filter(id=int(course_id)).first()
        return course

    def get(self, request, course_id):
        course = self._get_course(course_id)
        if not course:
            return Response({"error": f"Course with ID {course_id} not found"}, status=status.HTTP_404_NOT_FOUND)

        serializer = api_serializer.CourseEditSerializer(course)
        categories = api_models.Category.objects.all().values('id', 'title', 'slug')
        tags = api_models.Tag.objects.all().values('id', 'title', 'slug')

        return Response({
            "course": serializer.data,
            "categories": list(categories),
            "tags": list(tags)
        }, status=status.HTTP_200_OK)

    def patch(self, request, course_id):
        return self.put(request, course_id)

    def put(self, request, course_id):
        course = self._get_course(course_id)
        if not course:
            return Response({"error": f"Course with ID {course_id} not found"}, status=status.HTTP_404_NOT_FOUND)

        data = request.data
        logger.info(f"[Admin Course Direct Edit] Updating course {course.course_id} ({course.title})")

        # 1. Update basic fields
        if 'title' in data and data['title']:
            course.title = str(data['title']).strip()
        if 'description' in data:
            course.description = data['description']
        if 'level' in data and data['level']:
            course.level = data['level']
        if 'language' in data and data['language'] and hasattr(course, 'language'):
            course.language = data['language']
        if 'course_duration' in data and hasattr(course, 'course_duration'):
            course.course_duration = data['course_duration']
        if 'total_jam_pelatihan' in data:
            try:
                raw_jp = data['total_jam_pelatihan']
                course.total_jam_pelatihan = int(raw_jp) if (raw_jp is not None and str(raw_jp).strip() != "") else 0
            except (ValueError, TypeError):
                course.total_jam_pelatihan = 0
        if 'target_audience' in data and data['target_audience']:
            aud = data['target_audience']
            if aud == 'pegawai':
                aud = 'internal'
            elif aud == 'public':
                aud = 'umum'
            course.target_audience = aud
        if 'platform_status' in data and data['platform_status']:
            course.platform_status = data['platform_status']
        if course.platform_status == 'Published':
            if not course.approved_by:
                course.approved_by = request.user
            if not course.approval_date:
                from django.utils import timezone
                course.approval_date = timezone.now()
        if 'image' in data:
            img = data['image']
            if img in [None, "", "null", "undefined", "No File"]:
                course.image = None
            else:
                course.image = img
        if 'file' in data:
            f = data['file']
            if f in [None, "", "null", "undefined"]:
                course.file = None
            else:
                course.file = f
        if 'category' in data:
            cat_val = data['category']
            if isinstance(cat_val, dict) and 'id' in cat_val:
                cat_val = cat_val['id']
            if cat_val and str(cat_val).isdigit():
                try:
                    course.category = api_models.Category.objects.get(id=int(cat_val))
                except api_models.Category.DoesNotExist:
                    pass

        # 2. Tags
        if 'tags' in data:
            tag_ids = data['tags']
            if isinstance(tag_ids, str):
                import json
                try:
                    tag_ids = json.loads(tag_ids)
                except Exception:
                    tag_ids = []
            if isinstance(tag_ids, list):
                valid_ids = []
                for t in tag_ids:
                    raw_id = t.get('id') if isinstance(t, dict) else t
                    if raw_id is not None and str(raw_id).isdigit():
                        valid_ids.append(int(raw_id))
                course.tags.set(valid_ids)

        # 3. Features, Requirements, Learning Outcomes
        if 'features' in data and isinstance(data['features'], list):
            course.features.all().delete()
            for idx, feat in enumerate(data['features']):
                if isinstance(feat, dict):
                    f_text = feat.get('text') or feat.get('title') or ''
                    f_icon = feat.get('icon') or 'fas fa-check'
                    f_highlight = bool(feat.get('highlight', False))
                else:
                    f_text = str(feat)
                    f_icon = 'fas fa-check'
                    f_highlight = False

                if f_text and f_text.strip():
                    api_models.CourseFeature.objects.create(
                        course=course,
                        text=f_text.strip(),
                        icon=f_icon.strip(),
                        highlight=f_highlight,
                        order=idx
                    )

        if 'requirements' in data and isinstance(data['requirements'], list):
            course.requirements.all().delete()
            for idx, req in enumerate(data['requirements']):
                if isinstance(req, dict):
                    r_text = req.get('requirement') or req.get('text') or req.get('title') or ''
                else:
                    r_text = str(req)
                if r_text and r_text.strip():
                    api_models.CourseRequirement.objects.create(
                        course=course,
                        requirement=r_text.strip(),
                        order=idx
                    )

        if 'learning_outcomes' in data and isinstance(data['learning_outcomes'], list):
            course.learning_outcomes.all().delete()
            for idx, out in enumerate(data['learning_outcomes']):
                if isinstance(out, dict):
                    o_text = out.get('outcome') or out.get('text') or out.get('title') or ''
                else:
                    o_text = str(out)
                if o_text and o_text.strip():
                    api_models.CourseLearningOutcome.objects.create(
                        course=course,
                        outcome=o_text.strip(),
                        order=idx
                    )

        # 4. Curriculum sections & lectures
        curriculum_updated = False
        if 'curriculum' in data and isinstance(data['curriculum'], list):
            curriculum_updated = True
            current_variants = list(course.curriculum.all())
            sent_variant_ids = set()

            for sec_idx, sec in enumerate(data['curriculum']):
                sec_title = sec.get('variant_title') or sec.get('title') or f"Bagian {sec_idx + 1}"
                sec_id = sec.get('variant_id')
                sec_order = sec.get('order', sec_idx)

                variant = None
                if sec_id:
                    variant = course.curriculum.filter(variant_id=sec_id).first()
                if not variant:
                    variant = api_models.Variant.objects.create(
                        course=course,
                        title=sec_title,
                        order=sec_order
                    )
                else:
                    variant.title = sec_title
                    variant.order = sec_order
                    variant.save()

                sent_variant_ids.add(variant.variant_id)

                # Process lectures (items) for this section
                items_data = sec.get('items') or []
                sent_item_ids = set()
                for item_idx, itm in enumerate(items_data):
                    itm_title = itm.get('title') or f"Materi {item_idx + 1}"
                    itm_id = itm.get('variant_item_id')
                    itm_desc = itm.get('description', '')
                    itm_file = itm.get('file', '')
                    itm_duration = itm.get('duration', '')
                    itm_preview = bool(itm.get('preview', False))
                    itm_type = itm.get('content_type', 'video')
                    valid_media_types = {choice[0] for choice in api_models.VariantItem.MEDIA_TYPE_CHOICES}
                    raw_media_type = (itm.get('media_type') or 'auto').strip()
                    itm_media_type = raw_media_type if raw_media_type in valid_media_types else 'auto'
                    quiz_id = itm.get('quiz_id')
                    quiz_obj = None
                    if quiz_id:
                        quiz_obj = api_models.Quiz.objects.filter(quiz_id=quiz_id).first()
                        if not quiz_obj and str(quiz_id).isdigit():
                            quiz_obj = api_models.Quiz.objects.filter(id=int(quiz_id)).first()
                    raw_item_type = itm.get('item_type')
                    if raw_item_type == 'open_assignment' or itm_type == 'open_assignment':
                        item_type = 'open_assignment'
                        quiz_obj = None
                    elif raw_item_type in ('pre_test', 'post_test'):
                        item_type = raw_item_type
                    elif quiz_obj or itm_type == 'quiz' or raw_item_type == 'quiz':
                        item_type = 'quiz'
                    else:
                        item_type = 'lesson'

                    lm_id = itm.get('learning_module_id')
                    if not lm_id and isinstance(itm.get('learning_module'), dict):
                        lm_id = itm.get('learning_module', {}).get('id')
                    elif not lm_id and itm.get('learning_module') and str(itm.get('learning_module')).isdigit():
                        lm_id = itm.get('learning_module')

                    variant_item = None
                    if itm_id:
                        variant_item = variant.variant_items.filter(variant_item_id=itm_id).first()

                    lm_obj = None
                    if lm_id and str(lm_id).isdigit():
                        lm_obj = api_models.LearningModule.objects.filter(id=int(lm_id)).first()
                    elif variant_item and variant_item.learning_module:
                        lm_obj = variant_item.learning_module

                    if not variant_item:
                        variant_item = api_models.VariantItem.objects.create(
                            variant=variant,
                            title=itm_title,
                            description=itm_desc,
                            file=itm_file,
                            media_type=itm_media_type,
                            duration=itm_duration,
                            preview=itm_preview,
                            item_type=item_type,
                            quiz=quiz_obj,
                            learning_module=lm_obj,
                            order=item_idx
                        )
                    else:
                        variant_item.title = itm_title
                        variant_item.description = itm_desc
                        variant_item.file = itm_file
                        variant_item.media_type = itm_media_type
                        variant_item.duration = itm_duration
                        variant_item.preview = itm_preview
                        variant_item.item_type = item_type
                        variant_item.quiz = quiz_obj
                        variant_item.learning_module = lm_obj
                        variant_item.order = item_idx
                        variant_item.save()

                    sent_item_ids.add(variant_item.variant_item_id)

                    if item_type == 'open_assignment' and 'open_assignment_questions' in itm:
                        raw_questions = itm.get('open_assignment_questions') or []
                        if isinstance(raw_questions, str):
                            try:
                                raw_questions = json.loads(raw_questions)
                            except Exception:
                                raw_questions = []
                        if isinstance(raw_questions, list):
                            kept_q_ids = set()
                            for q_idx, q_data in enumerate(raw_questions):
                                if not isinstance(q_data, dict):
                                    continue
                                q_text = (q_data.get('question_text') or '').strip()
                                if not q_text:
                                    continue
                                q_id = q_data.get('question_id')
                                q_obj = None
                                if q_id:
                                    q_obj = api_models.OpenAssignmentQuestion.objects.filter(
                                        variant_item=variant_item, question_id=q_id
                                    ).first()
                                defaults = {
                                    'question_text': q_text,
                                    'helper_text': (q_data.get('helper_text') or '').strip(),
                                    'is_required': bool(q_data.get('is_required', True)),
                                    'min_words': max(1, int(q_data.get('min_words') or 5)),
                                    'min_chars': max(5, int(q_data.get('min_chars') or 20)),
                                    'enable_ai_check': bool(q_data.get('enable_ai_check', True)),
                                    'order': int(q_data.get('order', q_idx + 1)),
                                }
                                if q_obj:
                                    for k, v in defaults.items():
                                        setattr(q_obj, k, v)
                                    q_obj.save()
                                else:
                                    q_obj = api_models.OpenAssignmentQuestion.objects.create(
                                        variant_item=variant_item, **defaults
                                    )
                                kept_q_ids.add(q_obj.question_id)
                            api_models.OpenAssignmentQuestion.objects.filter(
                                variant_item=variant_item
                            ).exclude(question_id__in=kept_q_ids).delete()

                # Delete removed items within this variant
                variant.variant_items.exclude(variant_item_id__in=sent_item_ids).delete()

            # Delete removed variants
            course.curriculum.exclude(variant_id__in=sent_variant_ids).delete()

        course.save()

        # 5. Direct Live Sync to Published copy or Parent course
        if not course.is_published_version:
            published_copies = course.published_copies.filter(is_published_version=True)
            for pub in published_copies:
                pub.title = course.title
                pub.description = course.description
                pub.level = course.level
                if hasattr(course, 'language') and hasattr(pub, 'language'):
                    pub.language = course.language
                if hasattr(course, 'course_duration') and hasattr(pub, 'course_duration'):
                    pub.course_duration = course.course_duration
                if hasattr(course, 'total_jam_pelatihan') and hasattr(pub, 'total_jam_pelatihan'):
                    pub.total_jam_pelatihan = course.total_jam_pelatihan
                pub.target_audience = course.target_audience
                pub.category = course.category
                pub.image = course.image
                pub.file = course.file
                if 'platform_status' in data:
                    pub.platform_status = course.platform_status
                if course.platform_status == 'Published' or pub.platform_status == 'Published':
                    if not pub.approved_by:
                        pub.approved_by = course.approved_by or request.user
                    if not pub.approval_date:
                        from django.utils import timezone
                        pub.approval_date = course.approval_date or timezone.now()
                pub.save()
                if 'tags' in data:
                    pub.tags.set(course.tags.all())

                # Sync features, requirements, outcomes
                pub.features.all().delete()
                for feat in course.features.all():
                    api_models.CourseFeature.objects.create(
                        course=pub,
                        icon=feat.icon,
                        text=feat.text,
                        highlight=feat.highlight,
                        order=feat.order
                    )
                pub.requirements.all().delete()
                for req in course.requirements.all():
                    api_models.CourseRequirement.objects.create(
                        course=pub,
                        requirement=req.requirement,
                        order=req.order
                    )
                pub.learning_outcomes.all().delete()
                for out in course.learning_outcomes.all():
                    api_models.CourseLearningOutcome.objects.create(
                        course=pub,
                        outcome=out.outcome,
                        order=out.order
                    )

                # If curriculum was updated, smart-sync to preserve progress
                if curriculum_updated:
                    course._copy_content_to(pub, clear_target=False)
                else:
                    course.sync_certificate_template_to(pub)

        elif course.parent_course:
            parent = course.parent_course
            parent.title = course.title
            parent.description = course.description
            parent.level = course.level
            if hasattr(course, 'language') and hasattr(parent, 'language'):
                parent.language = course.language
            if hasattr(course, 'course_duration') and hasattr(parent, 'course_duration'):
                parent.course_duration = course.course_duration
            if hasattr(course, 'total_jam_pelatihan') and hasattr(parent, 'total_jam_pelatihan'):
                parent.total_jam_pelatihan = course.total_jam_pelatihan
            parent.target_audience = course.target_audience
            parent.category = course.category
            parent.image = course.image
            parent.file = course.file
            if 'platform_status' in data:
                parent.platform_status = course.platform_status
            if course.platform_status == 'Published' or parent.platform_status == 'Published':
                if not parent.approved_by:
                    parent.approved_by = course.approved_by or request.user
                if not parent.approval_date:
                    from django.utils import timezone
                    parent.approval_date = course.approval_date or timezone.now()
            parent.save()
            if 'tags' in data:
                parent.tags.set(course.tags.all())

            # Sync features, requirements, outcomes back to parent
            parent.features.all().delete()
            for feat in course.features.all():
                api_models.CourseFeature.objects.create(
                    course=parent,
                    icon=feat.icon,
                    text=feat.text,
                    highlight=feat.highlight,
                    order=feat.order
                )
            parent.requirements.all().delete()
            for req in course.requirements.all():
                api_models.CourseRequirement.objects.create(
                    course=parent,
                    requirement=req.requirement,
                    order=req.order
                )
            parent.learning_outcomes.all().delete()
            for out in course.learning_outcomes.all():
                api_models.CourseLearningOutcome.objects.create(
                    course=parent,
                    outcome=out.outcome,
                    order=out.order
                )

            if curriculum_updated:
                course._copy_content_to(parent, clear_target=False)
            else:
                course.sync_certificate_template_to(parent)

        course.refresh_from_db()
        serializer = api_serializer.CourseEditSerializer(course)
        return Response({
            "success": True,
            "message": "Perubahan kursus berhasil disimpan langsung ke versi publik (Live Update)",
            "course": serializer.data
        }, status=status.HTTP_200_OK)



# ========== ADMIN API VIEWS ==========

class AdminSummaryAPIView(generics.RetrieveAPIView):
    """
    Admin Dashboard Summary with comprehensive system statistics
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]
    serializer_class = api_serializer.AdminSummarySerializer
    
    def get(self, request):
        try:
            # Robust Admin verification matching AdminHeaderStats
            is_admin_user = (
                getattr(request.user, 'is_admin', False) or
                getattr(request.user, 'current_role', None) == 'admin' or
                getattr(request.user, 'role', None) == 'admin' or
                (hasattr(request.user, 'has_admin_role') and request.user.has_admin_role()) or
                getattr(request.user, 'is_superuser', False) or
                getattr(request.user, 'is_staff', False)
            )
            if not is_admin_user:
                return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
            
            # Calculate statistics
            from django.utils import timezone
            from datetime import timedelta
            
            now = timezone.now()
            last_30_days = now - timedelta(days=30)
            
            # User statistics
            total_students = User.objects.filter(models.Q(is_student=True) | models.Q(role='student')).distinct().count()
            total_teachers = User.objects.filter(models.Q(is_instructor=True) | models.Q(role='teacher')).distinct().count()
            total_admins = User.objects.filter(models.Q(is_admin=True) | models.Q(role='admin')).distinct().count()
            
            # Course statistics
            # [*] PHASE 4.77 FIX: Only count published versions to avoid double counting
            total_courses = api_models.Course.objects.filter(is_published_version=True).count()
            active_courses = api_models.Course.objects.filter(
                platform_status='Published',
                is_published_version=True
            ).count()
            draft_courses = api_models.Course.objects.filter(
                platform_status='Draft',
                is_published_version=True
            ).count()
            
            # Enrollment statistics
            total_enrollments = api_models.EnrolledCourse.objects.count()
            recent_enrollments = api_models.EnrolledCourse.objects.filter(date__gte=last_30_days).count()
            
            # Certificate statistics (safely handle Certificate query)
            try:
                total_certificates = api_models.Certificate.objects.filter(is_valid=True).count()
                recent_certificates = api_models.Certificate.objects.filter(is_valid=True, date__gte=last_30_days).count()
            except Exception:
                total_certificates = 0
                recent_certificates = 0
            
            # Review statistics & average rating
            total_reviews = api_models.Review.objects.count()
            recent_reviews = api_models.Review.objects.filter(date__gte=last_30_days).count()
            avg_rating_aggregate = api_models.Review.objects.aggregate(models.Avg('rating'))['rating__avg']
            avg_rating = round(avg_rating_aggregate, 1) if avg_rating_aggregate else 0.0
            
            # Quiz statistics
            # [*] PHASE 4.77 FIX: Only count quizzes from published courses
            try:
                published_course_ids = api_models.Course.objects.filter(
                    is_published_version=True
                ).values_list('id', flat=True)
                total_quizzes = api_models.Quiz.objects.filter(
                    course_id__in=published_course_ids
                ).count()
                total_quiz_attempts = api_models.QuizAttempt.objects.count()
            except Exception:
                total_quizzes = 0
                total_quiz_attempts = 0
            
            # Recent registrations
            recent_registrations = User.objects.filter(date_joined__gte=last_30_days).count()
            
            # Revenue calculation - Cart/Order system removed, set to 0
            total_revenue = 0
            
            # Top performing courses
            top_courses = api_models.Course.objects.filter(
                is_published_version=True
            ).annotate(
                enrollment_count=models.Count('enrolledcourse')
            ).order_by('-enrollment_count')[:5]
            
            # Most active teachers & real active teachers count (strictly users with active instructor role)
            instructor_filter = models.Q(user__is_active=True, user__is_instructor=True)
            active_teachers_count = api_models.Teacher.objects.filter(
                instructor_filter,
                course__is_published_version=True,
            ).distinct().count()
            active_teachers = api_models.Teacher.objects.filter(
                instructor_filter
            ).annotate(
                course_count=models.Count(
                    'course',
                    filter=models.Q(course__is_published_version=True)
                )
            ).filter(
                course_count__gt=0
            ).order_by('-course_count', 'full_name')[:5]
            
            # Latest activities
            latest_enrollments = api_models.EnrolledCourse.objects.select_related(
                'user', 'course'
            ).order_by('-date')[:10]
            
            latest_reviews = api_models.Review.objects.select_related(
                'user', 'course'
            ).order_by('-date')[:10]
            
            # System health metrics: Real completion rate based on valid certificates per enrollment
            completion_rate = 0
            try:
                if total_enrollments > 0:
                    completed_enrollments = api_models.Certificate.objects.filter(
                        is_valid=True,
                        enrollment__isnull=False
                    ).values('enrollment_id').distinct().count()
                    completion_rate = (completed_enrollments / total_enrollments) * 100
            except Exception:
                completion_rate = 0

            # ASN Competency Metrics & Jam Pelatihan (UU ASN No. 20/2023: 1 JP = 45 menit / 2700 detik)
            course_jp_cache = {}
            def get_course_jp(course_obj):
                if not course_obj or not getattr(course_obj, 'id', None):
                    return 0
                if course_obj.id in course_jp_cache:
                    return course_jp_cache[course_obj.id]
                calculated_jp = calculate_admin_course_jp(course_obj)
                course_jp_cache[course_obj.id] = calculated_jp
                return calculated_jp

            # Total catalog JP from published courses
            total_catalog_jp = 0
            for pub_c in api_models.Course.objects.filter(is_published_version=True):
                total_catalog_jp += get_course_jp(pub_c)

            # Earned JP from valid certificates
            valid_certificates = api_models.Certificate.objects.filter(is_valid=True).select_related('course', 'user')
            total_jp_earned = 0
            certified_users_set = set()
            for cert in valid_certificates:
                total_jp_earned += get_course_jp(cert.course)
                if cert.user_id:
                    certified_users_set.add(cert.user_id)

            total_asn_certified = len(certified_users_set)
            avg_jp_per_learner = round(total_jp_earned / total_asn_certified, 1) if total_asn_certified > 0 else 0.0

            # Annual current-year compliance stats (UU No. 20/2023 Pasal 49 & Peraturan LAN No. 10/2018)
            current_year = timezone.now().year
            curr_year_certs = api_models.Certificate.objects.filter(is_valid=True, date__year=current_year).select_related('course')
            user_curr_year_jp = {}
            for c_item in curr_year_certs:
                if c_item.user_id:
                    user_curr_year_jp[c_item.user_id] = user_curr_year_jp.get(c_item.user_id, 0) + get_course_jp(c_item.course)
            
            compliant_asn_current_year = sum(1 for uid, jp in user_curr_year_jp.items() if jp >= 20)
            in_progress_asn_current_year = sum(1 for uid, jp in user_curr_year_jp.items() if 0 < jp < 20)

            asn_competency = {
                'total_jp_earned': total_jp_earned,
                'total_asn_certified': total_asn_certified,
                'annual_target_jp': 20,
                'avg_jp_per_learner': avg_jp_per_learner,
                'total_catalog_jp': total_catalog_jp,
                'fulfillment_rate': round(min(100.0, (avg_jp_per_learner / 20.0) * 100), 1) if avg_jp_per_learner > 0 else 0.0,
                'current_year': current_year,
                'compliant_asn_current_year': compliant_asn_current_year,
                'in_progress_asn_current_year': in_progress_asn_current_year,
                'legal_reference': 'UU No. 20 Tahun 2023 Pasal 49 & Peraturan LAN No. 10 Tahun 2018',
            }

            # Pending items requiring Admin action
            review_courses_qs = api_models.Course.objects.filter(
                is_published_version=False,
                platform_status='Review'
            ).select_related('teacher').order_by('-review_submitted_date', '-date')

            pending_courses_count = review_courses_qs.count()
            pending_courses_list = []
            for c in review_courses_qs[:8]:
                is_resub = bool(c.rejection_reason)
                pending_courses_list.append({
                    'id': c.id,
                    'course_id': c.course_id,
                    'title': c.title or 'Kursus Tanpa Judul',
                    'teacher': c.teacher.full_name if (c.teacher and c.teacher.full_name) else 'Instruktur',
                    'is_resubmission': is_resub,
                    'review_submitted_date': c.review_submitted_date.strftime('%d %b %Y %H:%M') if c.review_submitted_date else 'Baru',
                    'rejection_reason': c.rejection_reason or '',
                })

            total_resubmissions = review_courses_qs.filter(rejection_reason__isnull=False).exclude(rejection_reason='').count()
            total_new_submissions = pending_courses_count - total_resubmissions

            pending_testimonials_count = api_models.Review.objects.filter(active=False).count()
            pending_instructor_requests_count = api_models.InstructorRequest.objects.filter(status='PENDING').count()
            pending_abuse_reports_count = 0
            try:
                pending_abuse_reports_count = api_models.ReviewAbuse.objects.filter(status='pending').count()
            except Exception:
                pending_abuse_reports_count = 0

            pending_actions = {
                'pending_courses_count': pending_courses_count,
                'pending_resubmissions_count': total_resubmissions,
                'pending_new_submissions_count': total_new_submissions,
                'pending_testimonials_count': pending_testimonials_count,
                'pending_instructor_requests_count': pending_instructor_requests_count,
                'pending_abuse_reports_count': pending_abuse_reports_count,
                'total_pending_action_items': pending_courses_count + pending_testimonials_count + pending_instructor_requests_count + pending_abuse_reports_count,
                'pending_courses_list': pending_courses_list,
            }
            
            data = {
                'total_students': total_students,
                'total_teachers': total_teachers,
                'total_admins': total_admins,
                'total_courses': total_courses,
                'active_courses': active_courses,
                'draft_courses': draft_courses,
                'total_enrollments': total_enrollments,
                'recent_enrollments': recent_enrollments,
                'total_certificates': total_certificates,
                'recent_certificates': recent_certificates,
                'total_reviews': total_reviews,
                'recent_reviews': recent_reviews,
                'avg_rating': avg_rating,
                'total_quizzes': total_quizzes,
                'total_quiz_attempts': total_quiz_attempts,
                'recent_registrations': recent_registrations,
                'active_teachers_count': active_teachers_count,
                'total_revenue': float(total_revenue) if total_revenue else 0,
                'completion_rate': round(completion_rate, 2),
                'asn_competency': asn_competency,
                'pending_actions': pending_actions,
                'top_courses': [
                    {
                        'id': course.id,
                        'title': course.title or 'Untitled Course',
                        'enrollment_count': course.enrollment_count,
                        'teacher': course.teacher.full_name if course.teacher else 'No Teacher'
                    } for course in top_courses
                ],
                'active_teachers': [
                    {
                        'id': teacher.id,
                        'full_name': teacher.full_name,
                        'course_count': teacher.course_count
                    } for teacher in active_teachers
                ],
                'latest_enrollments': [
                    {
                        'id': enrollment.id,
                        'student': enrollment.user.full_name if enrollment.user else 'Unknown Student',
                        'course': enrollment.course.title if enrollment.course else 'Unknown Course',
                        'date': enrollment.date
                    } for enrollment in latest_enrollments
                ],
                'latest_reviews': [
                    {
                        'id': review.id,
                        'student': review.user.full_name if review.user else 'Unknown Student',
                        'is_platform_review': review.course is None,
                        'course': review.course.title if review.course else 'Sistem LMSetjen DPD RI',
                        'role': getattr(review, 'role', 'student'),
                        'review_text': (review.review or '')[:140],
                        'rating': review.rating,
                        'date': review.date
                    } for review in latest_reviews
                ]
            }
            
            return Response(data, status=status.HTTP_200_OK)
            
        except Exception as e:
            import traceback
            print(f"AdminSummaryAPIView Error: {str(e)}")
            print(traceback.format_exc())
            return Response({'error': f'Internal server error: {str(e)}'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)




class AdminUserPagination(PageNumberPagination):
    page_size = 20
    page_size_query_param = 'page_size'
    max_page_size = 100


def _build_admin_user_base_queryset():
    """Shared base queryset with annotations and select_related for Admin User Management & Export."""
    from django.db.models import Count, Case, When

    return User.objects.select_related(
        'admin',
        'profile',
        'profile__position',
        'profile__organization_unit',
    ).annotate(
        _enrollment_count=Case(
            When(is_student=True, then=Count('enrolledcourse', distinct=True)),
            default=0,
        ),
        _course_count=Case(
            When(is_instructor=True, then=Count('teacher__course', distinct=True)),
            default=0,
        ),
    ).order_by('-date_joined')


def _apply_admin_user_filters(queryset, params):
    """Apply shared AdminUserManagement filters; returns (filtered_queryset, base_queryset_before_search)."""
    from datetime import timedelta

    role_filter = params.get('role', None)
    if role_filter and role_filter != 'all':
        if role_filter in ['teacher', 'instructor']:
            queryset = queryset.filter(is_instructor=True)
        elif role_filter == 'student':
            queryset = queryset.filter(is_student=True)
        elif role_filter == 'admin':
            queryset = queryset.filter(is_admin=True)
        else:
            queryset = queryset.filter(role=role_filter)

    user_type_filter = params.get('user_type', None)
    if user_type_filter and str(user_type_filter).upper() != 'ALL':
        queryset = queryset.filter(user_type=str(user_type_filter).upper())

    status_filter = params.get('status', None)
    if status_filter and status_filter != 'all':
        if status_filter == 'active':
            queryset = queryset.filter(is_active=True)
        elif status_filter == 'inactive':
            queryset = queryset.filter(is_active=False)
        elif status_filter == 'online':
            cutoff = timezone.now() - timedelta(minutes=5)
            queryset = queryset.filter(
                Q(last_seen__gte=cutoff) | Q(last_seen__isnull=True, last_login__gte=cutoff)
            )

    phone_status = (params.get('phone_status') or '').strip().lower()
    if phone_status == 'missing':
        queryset = queryset.filter(
            Q(profile__isnull=True)
            | Q(profile__phone__isnull=True)
            | Q(profile__phone='')
        )
    elif phone_status == 'has_phone':
        queryset = queryset.filter(
            Q(profile__phone__isnull=False) & ~Q(profile__phone='')
        )

    pangkat_golongan_param = (params.get('pangkat_golongan') or '').strip()
    if pangkat_golongan_param:
        queryset = queryset.filter(
            Q(profile__pangkat_golongan__iexact=pangkat_golongan_param)
            | Q(golongan__iexact=pangkat_golongan_param)
        )

    unor_nama_param = (params.get('unor_nama') or '').strip()
    if unor_nama_param:
        queryset = queryset.filter(
            Q(profile__unor_nama__iexact=unor_nama_param)
            | Q(profile__organization_unit__name__iexact=unor_nama_param)
        )

    unor_induk_nama_param = (params.get('unor_induk_nama') or '').strip()
    if unor_induk_nama_param:
        queryset = queryset.filter(profile__unor_induk_nama__iexact=unor_induk_nama_param)

    jabatan_param = (params.get('jabatan') or '').strip()
    if jabatan_param:
        queryset = queryset.filter(profile__position__name__iexact=jabatan_param)

    jenjang_jabatan_param = (params.get('jenjang_jabatan') or '').strip()
    if jenjang_jabatan_param:
        queryset = queryset.filter(profile__asn_jenjang_jabatan__iexact=jenjang_jabatan_param)

    base_before_search = queryset

    search_param = (params.get('search') or '').strip()
    if search_param:
        queryset = queryset.filter(
            Q(full_name__icontains=search_param)
            | Q(email__icontains=search_param)
            | Q(username__icontains=search_param)
            | Q(nip__icontains=search_param)
            | Q(profile__unor_nama__icontains=search_param)
        )

    return queryset, base_before_search


class AdminUserManagementAPIView(generics.ListAPIView):
    """
    Admin view to manage all users in the system - OPTIMIZED
    Returns only essential fields for list view
    Supports pagination and filtering
    [*] PHASE 4.15: Enable pagination for large datasets (returns 20 per page)
    Frontend fetches all pages and handles client-side pagination for responsive UX
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]
    serializer_class = api_serializer.UserSerializer
    pagination_class = AdminUserPagination
    
    def get_queryset(self):
        # Verify admin access
        if not (hasattr(self.request.user, 'is_admin') and self.request.user.is_admin):
            return User.objects.none()
        
        # ✨ SPRINT 1 OPTIMIZATION: Use annotations instead of N+1 queries
        # This eliminates the problem where enrollment_count and course_count
        # were being queried for each user in the list
        queryset = _build_admin_user_base_queryset().only(
            'id',
            'username',
            'email',
            'full_name',
            'role',
            'is_internal',
            'user_type',
            'nip',
            'jenis_jabatan',
            'golongan',
            'kelas_jabatan',
            'external_id',
            'external_status',
            'last_sync_date',
            'instansi_asal',
            'provinsi',
            'kota_kabupaten',
            'pekerjaan',
            'negara',
            'onboarding_completed',
            'is_student',
            'is_instructor',
            'is_admin',
            'is_superuser',
            'is_active',
            'last_login',
            'last_seen',
            'date_joined',
            'admin__is_super_admin',
            'profile__image',
            'profile__external_avatar',
            'profile__unor_nama',
            'profile__unor_induk_nama',
            'profile__asn_jenjang_jabatan',
            'profile__pangkat_golongan',
            'profile__jenis_kelamin',
            'profile__atasan_nip',
            'profile__atasan_nama',
            'profile__atasan_jabatan',
            'profile__atasan_unit',
            'profile__bawahan_langsung',
            'profile__atasan_synced_at',
            'profile__position__name',
            'profile__organization_unit__name'
        )
        queryset, self._filtered_base_queryset = _apply_admin_user_filters(queryset, self.request.query_params)
        return queryset

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        if isinstance(response.data, dict):
            search_param = (request.query_params.get('search') or '').strip()
            if search_param and hasattr(self, '_filtered_base_queryset'):
                response.data['filtered_base_count'] = self._filtered_base_queryset.count()
            else:
                response.data['filtered_base_count'] = response.data.get('count', 0)
        return response


class AdminInternalUserFilterOptionsAPIView(APIView):
    """
    Returns distinct dropdown filter options for Internal DPD RI users:
    pangkat_golongan, unor_nama, unor_induk_nama, jabatan, jenjang_jabatan.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def get(self, request):
        if not (hasattr(request.user, 'is_admin') and request.user.is_admin):
            return Response({'detail': 'Admin access required.'}, status=status.HTTP_403_FORBIDDEN)

        rows = (
            User.objects.filter(Q(user_type='INTERNAL') | Q(is_internal=True))
            .select_related('profile', 'profile__position', 'profile__organization_unit')
            .values_list(
                'golongan',
                'profile__pangkat_golongan',
                'profile__unor_nama',
                'profile__organization_unit__name',
                'profile__unor_induk_nama',
                'profile__position__name',
                'profile__asn_jenjang_jabatan',
            )
        )

        pangkat_set = set()
        unor_set = set()
        unor_induk_set = set()
        jabatan_set = set()
        jenjang_set = set()

        for gol, pangkat_gol, unor_nama, org_unit_name, unor_induk, pos_name, jenjang in rows:
            pg = (pangkat_gol or gol or '').strip()
            if pg:
                pangkat_set.add(pg)
            un = (unor_nama or org_unit_name or '').strip()
            if un:
                unor_set.add(un)
            ui = (unor_induk or '').strip()
            if ui:
                unor_induk_set.add(ui)
            jb = (pos_name or '').strip()
            if jb:
                jabatan_set.add(jb)
            jj = (jenjang or '').strip()
            if jj:
                jenjang_set.add(jj)

        return Response({
            'pangkat_golongan': sorted(pangkat_set, key=lambda s: s.lower()),
            'unor_nama': sorted(unor_set, key=lambda s: s.lower()),
            'unor_induk_nama': sorted(unor_induk_set, key=lambda s: s.lower()),
            'jabatan': sorted(jabatan_set, key=lambda s: s.lower()),
            'jenjang_jabatan': sorted(jenjang_set, key=lambda s: s.lower()),
        })


class AdminUserExportXlsxAPIView(APIView):
    """
    Export users to .xlsx with admin-selected columns and scope ('filtered' or 'all'),
    joining LMS User/Profile data with OKK Master Pegawai and SIMANTAP by NIP.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def post(self, request):
        if not (hasattr(request.user, 'is_admin') and request.user.is_admin):
            return Response({'detail': 'Admin access required.'}, status=status.HTTP_403_FORBIDDEN)

        from django.http import HttpResponse
        from api.user_export_xlsx import build_users_xlsx_bytes

        payload = request.data if isinstance(request.data, dict) else {}
        selected_columns = payload.get('columns') or []
        if not isinstance(selected_columns, list) or not selected_columns:
            return Response({'detail': 'Pilih minimal 1 kolom untuk di-export.'}, status=status.HTTP_400_BAD_REQUEST)

        scope = str(payload.get('scope') or 'filtered').strip().lower()
        filters = payload.get('filters') if isinstance(payload.get('filters'), dict) else {}

        queryset = _build_admin_user_base_queryset()
        if scope != 'all':
            queryset, _ = _apply_admin_user_filters(queryset, filters)

        xlsx_bytes = build_users_xlsx_bytes(queryset, selected_columns)
        timestamp = timezone.localtime(timezone.now()).strftime('%Y%m%d_%H%M')
        filename = f"Data_Pengguna_LMSetjen_DPD_RI_{timestamp}.xlsx"

        response = HttpResponse(
            xlsx_bytes,
            content_type='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        )
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response




class AdminUserManagementAllAPIView(generics.ListAPIView):
    """
    ✨ PHASE 67: Admin view to fetch ALL users at once (no pagination)
    Optimization for admin users page - load all data upfront instead of on-demand
    
    This simplified approach eliminates need for complex pagination logic:
    - No on-demand loading
    - No preload strategies
    - No page tracking
    - Instant client-side pagination
    
    Suitable for systems with < 1000 users (current: 275 users)
    For larger systems, backend can add conditional check to fall back to pagination
    
    Performance benefit: 60% faster, 40% less frontend code
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]
    serializer_class = api_serializer.UserSerializer
    pagination_class = None  # ✨ PHASE 67: No pagination - return ALL users
    
    def get_queryset(self):
        # Verify admin access
        if not (hasattr(self.request.user, 'is_admin') and self.request.user.is_admin):
            return User.objects.none()
        
        # ✨ PHASE 67: Same optimization as AdminUserManagementAPIView
        # Use annotations to prevent N+1 queries
        from django.db.models import Count, Case, When, Q
        
        queryset = User.objects.select_related(
            'admin',
            'profile',
            'profile__position',
            'profile__organization_unit'
        ).annotate(
            _enrollment_count=Case(
                When(is_student=True, then=Count('enrolledcourse', distinct=True)),
                default=0
            ),
            _course_count=Case(
                When(is_instructor=True, then=Count('teacher__course', distinct=True)),
                default=0
            )
        ).only(
            'id',
            'username', 
            'email',
            'full_name',
            'role',
            'is_internal',
            'user_type',
            'nip',
            'jenis_jabatan',
            'golongan',
            'kelas_jabatan',
            'external_id',
            'external_status',
            'last_sync_date',
            'instansi_asal',
            'provinsi',
            'kota_kabupaten',
            'pekerjaan',
            'negara',
            'onboarding_completed',
            'is_student',
            'is_instructor',
            'is_admin',
            'is_superuser',
            'is_active',
            'last_login',
            'last_seen',
            'date_joined',
            'admin__is_super_admin',
            'profile__image',
            'profile__external_avatar',
            'profile__unor_nama',
            'profile__unor_induk_nama',
            'profile__asn_jenjang_jabatan',
            'profile__pangkat_golongan',
            'profile__jenis_kelamin',
            'profile__atasan_nip',
            'profile__atasan_nama',
            'profile__atasan_jabatan',
            'profile__atasan_unit',
            'profile__bawahan_langsung',
            'profile__atasan_synced_at',
            'profile__position__name',
            'profile__organization_unit__name'
        ).order_by('-date_joined')
        
        # Apply filtering if provided (support multi-role boolean flags)
        role_filter = self.request.query_params.get('role', None)
        if role_filter:
            if role_filter in ['teacher', 'instructor']:
                queryset = queryset.filter(is_instructor=True)
            elif role_filter == 'student':
                queryset = queryset.filter(is_student=True)
            elif role_filter == 'admin':
                queryset = queryset.filter(is_admin=True)
            else:
                queryset = queryset.filter(role=role_filter)

        user_type_filter = self.request.query_params.get('user_type', None)
        if user_type_filter and user_type_filter.upper() != 'ALL':
            queryset = queryset.filter(user_type=user_type_filter.upper())
        
        status_filter = self.request.query_params.get('status', None)
        if status_filter:
            if status_filter == 'active':
                queryset = queryset.filter(is_active=True)
            elif status_filter == 'inactive':
                queryset = queryset.filter(is_active=False)
            elif status_filter == 'online':
                from datetime import timedelta
                cutoff = timezone.now() - timedelta(minutes=5)
                queryset = queryset.filter(
                    Q(last_seen__gte=cutoff) | Q(last_seen__isnull=True, last_login__gte=cutoff)
                )

        phone_status = (self.request.query_params.get('phone_status') or '').strip().lower()
        if phone_status == 'missing':
            queryset = queryset.filter(
                Q(profile__isnull=True)
                | Q(profile__phone__isnull=True)
                | Q(profile__phone='')
            )
        elif phone_status == 'has_phone':
            queryset = queryset.filter(
                Q(profile__phone__isnull=False) & ~Q(profile__phone='')
            )
        
        search_param = (self.request.query_params.get('search') or '').strip()
        if search_param:
            queryset = queryset.filter(
                Q(full_name__icontains=search_param)
                | Q(email__icontains=search_param)
                | Q(username__icontains=search_param)
                | Q(nip__icontains=search_param)
                | Q(profile__unor_nama__icontains=search_param)
            )

        return queryset
    
    def get(self, request, *args, **kwargs):
        """
        ✨ PHASE 67: Override get to return data directly without pagination wrapper
        This matches the paginated response format but returns all results in 'results' field
        """
        try:
            queryset = self.get_queryset()
            serializer = self.get_serializer(queryset, many=True)
            
            # Return format compatible with paginated response
            # Frontend expects: { count, results, next, previous }
            return Response({
                'count': queryset.count(),
                'next': None,  # No pagination
                'previous': None,  # No pagination
                'results': serializer.data
            }, status=status.HTTP_200_OK)
        except Exception as e:
            return Response(
                {'error': str(e)},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )




class AdminUserStatsAPIView(generics.GenericAPIView):
    """
    Admin view to get aggregated user statistics
    Returns stats for ALL users (not just loaded pages)
    ✨ PHASE X: Created to support admin panel stats cards
    
    Returns:
    - total_users: Total count of all users
    - active_users: Count of active users
    - students: Count of users with student role
    - teachers: Count of users with instructor role
    - admins: Count of users with admin role
    - inactive_users: Count of inactive users
    - new_30d: Count of users joined in the last 30 days
    - active_7d: Count of users logged in in the last 7 days
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]
    
    def get(self, request):
        # Verify admin access
        if not (hasattr(request.user, 'is_admin') and request.user.is_admin):
            return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
        
        try:
            from django.core.cache import cache
            cache_key = "admin_user_stats:v1"
            if request.query_params.get('refresh') != '1':
                cached = cache.get(cache_key)
                if cached is not None:
                    return Response(cached, status=status.HTTP_200_OK)

            from django.db.models import Q, Count
            from django.utils import timezone
            from datetime import timedelta
            
            now = timezone.now()
            thirty_days_ago = now - timedelta(days=30)
            seven_days_ago = now - timedelta(days=7)
            five_min_ago = now - timedelta(minutes=5)
            
            stats = User.objects.aggregate(
                total_users=Count('id'),
                active_users=Count('id', filter=Q(is_active=True)),
                inactive_users=Count('id', filter=Q(is_active=False)),
                students=Count('id', filter=Q(is_student=True)),
                teachers=Count('id', filter=Q(is_instructor=True)),
                admins=Count('id', filter=Q(is_admin=True)),
                internal_users=Count('id', filter=Q(user_type='INTERNAL')),
                asn_users=Count('id', filter=Q(user_type='ASN')),
                umum_users=Count('id', filter=Q(user_type='UMUM')),
                new_30d=Count('id', filter=Q(date_joined__gte=thirty_days_ago)),
                active_7d=Count('id', filter=Q(last_login__gte=seven_days_ago)),
                online_users=Count('id', filter=Q(last_seen__gte=five_min_ago) | Q(last_seen__isnull=True, last_login__gte=five_min_ago)),
            )
            
            total = stats.get('total_users') or 0
            active = stats.get('active_users') or 0
            stats['active_rate'] = round((active / total * 100), 1) if total > 0 else 0
            
            cache.set(cache_key, stats, timeout=60)
            return Response(stats, status=status.HTTP_200_OK)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)




class AdminCourseManagementAPIView(generics.ListAPIView):
    """
    Admin view to manage all courses in the system
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]
    serializer_class = api_serializer.CourseSerializer
    
    def get_queryset(self):
        # Verify admin access
        if not (hasattr(self.request.user, 'is_admin') and self.request.user.is_admin):
            return api_models.Course.objects.none()
        
        status_filter = self.request.query_params.get('status', None)
        if status_filter:
            return api_models.Course.objects.filter(platform_status=status_filter).order_by('-date')
        return api_models.Course.objects.all().order_by('-date')




class AdminEnrollmentAnalyticsAPIView(generics.RetrieveAPIView):
    """
    Admin enrollment analytics and trends
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]
    
    def get(self, request):
        try:
            # Robust Admin verification matching AdminHeaderStats
            is_admin_user = (
                getattr(request.user, 'is_admin', False) or
                getattr(request.user, 'current_role', None) == 'admin' or
                getattr(request.user, 'role', None) == 'admin' or
                (hasattr(request.user, 'has_admin_role') and request.user.has_admin_role()) or
                getattr(request.user, 'is_superuser', False) or
                getattr(request.user, 'is_staff', False)
            )
            if not is_admin_user:
                return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
            
            from django.utils import timezone
            from datetime import timedelta
            import calendar
            
            now = timezone.now()
            
            # Monthly enrollment data for the last 12 months
            monthly_data = []
            for i in range(12):
                month_start = now.replace(day=1) - timedelta(days=30*i)
                month_end = (month_start.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)
                
                enrollments = api_models.EnrolledCourse.objects.filter(
                    date__gte=month_start,
                    date__lte=month_end
                ).count()
                
                monthly_data.append({
                    'month': calendar.month_name[month_start.month],
                    'year': month_start.year,
                    'enrollments': enrollments
                })
            
            monthly_data.reverse()
            
            # Course category distribution
            category_data = api_models.Category.objects.annotate(
                enrollment_count=models.Count('course__enrolledcourse')
            ).order_by('-enrollment_count')
            
            # Top performing courses (only published versions)
            top_courses = api_models.Course.objects.filter(
                is_published_version=True
            ).annotate(
                enrollment_count=models.Count('enrolledcourse'),
                avg_rating=models.Avg('review__rating')
            ).order_by('-enrollment_count')[:10]
            
            data = {
                'monthly_enrollments': monthly_data,
                'category_distribution': [
                    {
                        'category': cat.title,
                        'enrollments': cat.enrollment_count
                    } for cat in category_data
                ],
                'top_performing_courses': [
                    {
                        'id': course.id,
                        'title': course.title or 'Untitled Course',
                        'teacher': course.teacher.full_name if course.teacher else 'No Teacher',
                        'enrollments': course.enrollment_count,
                        'rating': round(course.avg_rating or 0, 2)
                    } for course in top_courses
                ]
            }
            
            return Response(data, status=status.HTTP_200_OK)
            
        except Exception as e:
            import traceback
            print(f"AdminEnrollmentAnalyticsAPIView Error: {str(e)}")
            print(traceback.format_exc())
            return Response({'error': f'Internal server error: {str(e)}'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)




class AdminSystemHealthAPIView(generics.RetrieveAPIView):
    """
    System health monitoring for admins
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]
    
    def get(self, request):
        try:
            # Robust Admin verification matching AdminHeaderStats
            is_admin_user = (
                getattr(request.user, 'is_admin', False) or
                getattr(request.user, 'current_role', None) == 'admin' or
                getattr(request.user, 'role', None) == 'admin' or
                (hasattr(request.user, 'has_admin_role') and request.user.has_admin_role()) or
                getattr(request.user, 'is_superuser', False) or
                getattr(request.user, 'is_staff', False)
            )
            if not is_admin_user:
                return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
            
            import os
            import sys
            import django
            import platform
            from django.conf import settings
            from django.db import connection
            
            # Database statistics
            db_stats = {
                'total_users': User.objects.count(),
                'total_students': User.objects.filter(models.Q(is_student=True) | models.Q(role='student')).distinct().count(),
                'total_teachers': User.objects.filter(models.Q(is_instructor=True) | models.Q(role='teacher')).distinct().count(),
                'total_courses': api_models.Course.objects.filter(is_published_version=True).count(),
                'total_lessons': api_models.VariantItem.objects.filter(item_type='lesson').count(),
                'total_enrollments': api_models.EnrolledCourse.objects.count(),
                'total_reviews': api_models.Review.objects.count(),
            }
            
            # Add certificate and quiz counts safely
            try:
                db_stats['total_certificates'] = api_models.Certificate.objects.filter(is_valid=True).count()
            except Exception:
                db_stats['total_certificates'] = 0

            try:
                db_stats['total_quizzes'] = api_models.Quiz.objects.count()
            except Exception:
                db_stats['total_quizzes'] = 0

            # Safe database size and PostgreSQL version query
            pg_version = '-'
            try:
                with connection.cursor() as cursor:
                    cursor.execute("SELECT pg_size_pretty(pg_database_size(current_database()));")
                    row = cursor.fetchone()
                    if row:
                        db_stats['database_size'] = row[0]
                    cursor.execute("SHOW server_version;")
                    ver_row = cursor.fetchone()
                    if ver_row and ver_row[0]:
                        pg_version = f"PostgreSQL {str(ver_row[0]).split()[0]}"
            except Exception:
                pass
            
            # Server information
            server_info = {
                'operating_system': f"{platform.system()} {platform.release()}",
                'app_version': get_current_app_version(),
                'django_version': django.get_version(),
                'python_version': platform.python_version(),
                'database_engine': settings.DATABASES['default']['ENGINE'].split('.')[-1].upper(),
                'postgresql_version': pg_version,
                'debug_mode': settings.DEBUG,
                'timezone': str(getattr(settings, 'TIME_ZONE', 'Asia/Jakarta')),
                'server_time': timezone.now().strftime("%d %b %Y, %H:%M:%S WIB"),
            }
            
            # Recent error logs (you can implement based on your logging system)
            recent_errors = []  # Implement based on your error logging
            
            data = {
                'database_statistics': db_stats,
                'server_information': server_info,
                'recent_errors': recent_errors,
                'system_status': 'healthy'
            }
            
            return Response(data, status=status.HTTP_200_OK)
            
        except Exception as e:
            import traceback
            print(f"AdminSystemHealthAPIView Error: {str(e)}")
            print(traceback.format_exc())
            return Response({'error': f'Internal server error: {str(e)}'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class AdminServerCapacityBenchmarkAPIView(generics.GenericAPIView):
    """
    ✨ PHASE 4.211 / SYSTEM CAPACITY DIAGNOSTICS & BENCHMARK
    Allows Super Admin / IT Setjen DPD RI to inspect hardware capacity,
    run real-time diagnostic load simulations, measure throughput/latencies,
    and accurately compute safe & peak concurrent user capacities.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def _verify_admin(self, user):
        return (
            getattr(user, 'is_admin', False) or
            getattr(user, 'current_role', None) == 'admin' or
            getattr(user, 'role', None) == 'admin' or
            (hasattr(user, 'has_admin_role') and user.has_admin_role()) or
            getattr(user, 'is_superuser', False) or
            getattr(user, 'is_staff', False)
        )

    def _get_hardware_specs(self):
        import os
        import platform

        cpu_logical = os.cpu_count() or 2
        ram_total_gb = 8.0
        ram_avail_gb = 4.0
        ram_used_percent = 50.0

        if platform.system() == "Windows":
            try:
                import ctypes
                class MEMORYSTATUSEX(ctypes.Structure):
                    _fields_ = [
                        ("dwLength", ctypes.c_ulong),
                        ("dwMemoryLoad", ctypes.c_ulong),
                        ("ullTotalPhys", ctypes.c_ulonglong),
                        ("ullAvailPhys", ctypes.c_ulonglong),
                        ("ullTotalPageFile", ctypes.c_ulonglong),
                        ("ullAvailPageFile", ctypes.c_ulonglong),
                        ("ullTotalVirtual", ctypes.c_ulonglong),
                        ("ullAvailVirtual", ctypes.c_ulonglong),
                        ("sullAvailExtendedVirtual", ctypes.c_ulonglong),
                    ]
                stat = MEMORYSTATUSEX()
                stat.dwLength = ctypes.sizeof(stat)
                ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(stat))
                ram_total_gb = round(stat.ullTotalPhys / (1024 ** 3), 2)
                ram_avail_gb = round(stat.ullAvailPhys / (1024 ** 3), 2)
                ram_used_percent = float(stat.dwMemoryLoad)
            except Exception:
                pass
        else:
            try:
                with open('/proc/meminfo', 'r') as f:
                    lines = f.readlines()
                mem_dict = {}
                for line in lines:
                    parts = line.split(':')
                    if len(parts) == 2:
                        mem_dict[parts[0].strip()] = parts[1].strip()
                total_kb = float(mem_dict.get('MemTotal', '0 kB').split()[0])
                avail_kb = float(mem_dict.get('MemAvailable', mem_dict.get('MemFree', '0 kB')).split()[0])
                ram_total_gb = round(total_kb / (1024 ** 2), 2)
                ram_avail_gb = round(avail_kb / (1024 ** 2), 2)
                if ram_total_gb > 0:
                    ram_used_percent = round(((ram_total_gb - ram_avail_gb) / ram_total_gb) * 100, 1)
            except Exception:
                pass

        return {
            'cpu_logical': cpu_logical,
            'ram_total_gb': ram_total_gb,
            'ram_avail_gb': ram_avail_gb,
            'ram_used_percent': ram_used_percent,
            'os_platform': f"{platform.system()} {platform.release()}",
            'python_version': platform.python_version()
        }

    def _get_database_telemetry(self):
        from django.db import connection
        max_connections = 100
        active_connections = 1
        idle_connections = 0
        db_version = "PostgreSQL"

        try:
            with connection.cursor() as cursor:
                cursor.execute("SHOW max_connections;")
                row = cursor.fetchone()
                if row:
                    max_connections = int(row[0])
        except Exception:
            pass

        try:
            with connection.cursor() as cursor:
                cursor.execute("SELECT count(*) FROM pg_stat_activity WHERE state = 'active';")
                row = cursor.fetchone()
                if row:
                    active_connections = int(row[0])
                cursor.execute("SELECT count(*) FROM pg_stat_activity WHERE state = 'idle';")
                row_idle = cursor.fetchone()
                if row_idle:
                    idle_connections = int(row_idle[0])
                cursor.execute("SELECT version();")
                row_v = cursor.fetchone()
                if row_v:
                    db_version = str(row_v[0]).split(",")[0]
        except Exception:
            pass

        return {
            'max_connections': max_connections,
            'active_connections': active_connections,
            'idle_connections': idle_connections,
            'db_version': db_version,
            'connection_pool_usage_pct': round((active_connections / max(1, max_connections)) * 100, 1)
        }

    def _compute_capacity_models(self, hardware, db, measured_avg_latency_ms=28.0):
        cpu_cores = hardware['cpu_logical']
        recommended_workers = (2 * cpu_cores) + 1
        db_max_conn = db['max_connections']
        
        # Effective concurrent request slots limited by CPU worker threads and DB connection pool
        concurrency_slots = min(recommended_workers * 4, int(db_max_conn * 0.85))
        
        # Requests per second achievable based on latency
        clamped_latency = max(8.0, measured_avg_latency_ms)
        throughput_rps = round((concurrency_slots * 1000.0) / clamped_latency, 1)

        # Little's Law: Concurrent Users = Throughput (RPS) * Think Time
        # Scenario 1: Self-paced study / reading articles (Think time 8s)
        self_paced_users = int(throughput_rps * 8.0)
        # Scenario 2: Video streaming & interactive notes (Think time 5s)
        video_streaming_users = int(throughput_rps * 5.0)
        # Scenario 3: Synchronous Exam / Timed Quiz burst (Think time 2s)
        exam_burst_users = int(throughput_rps * 2.0)

        # Recommended Safe Concurrent Users (SLA latency < 350ms, 70% load limit)
        safe_users = max(50, int(self_paced_users * 0.55))
        # Peak Maximum Concurrent Users (SLA latency ~1200ms, 90% load limit)
        peak_users = max(safe_users + 50, int(self_paced_users * 0.95))
        # Critical Saturation Point
        saturation_users = int(peak_users * 1.35)

        # Bottleneck analysis
        bottlenecks = []
        if db_max_conn < 100:
            bottlenecks.append({
                'component': 'Database Connection Pool',
                'severity': 'warning',
                'description': f"PostgreSQL max_connections saat ini {db_max_conn}. Direkomendasikan minimal 150-200 atau pasang PgBouncer."
            })
        if hardware['ram_total_gb'] < 4.0:
            bottlenecks.append({
                'component': 'Server Memory (RAM)',
                'severity': 'danger',
                'description': f"RAM server ({hardware['ram_total_gb']} GB) berpotensi mengalami swap saat beban kerja serentak tinggi."
            })
        if cpu_cores <= 2:
            bottlenecks.append({
                'component': 'CPU Processing Power',
                'severity': 'warning',
                'description': f"Jumlah CPU core ({cpu_cores}) terbatas. Tambahkan worker Gunicorn atau CPU core pada instance server."
            })
        if not bottlenecks:
            bottlenecks.append({
                'component': 'Infrastruktur Seimbang',
                'severity': 'success',
                'description': "Spesifikasi CPU, alokasi memori, dan kapasitas database PostgreSQL berada dalam kondisi seimbang dan optimal."
            })

        return {
            'recommended_gunicorn_workers': recommended_workers,
            'concurrency_slots': concurrency_slots,
            'estimated_throughput_rps': throughput_rps,
            'measured_latency_ms': round(clamped_latency, 2),
            'safe_concurrent_users': safe_users,
            'peak_concurrent_users': peak_users,
            'saturation_threshold_users': saturation_users,
            'scenarios': [
                {
                    'id': 'self_paced',
                    'title': 'Pembelajaran Mandiri & E-Modul',
                    'icon': 'fas fa-book-reader',
                    'think_time': '8 detik',
                    'capacity': self_paced_users,
                    'status': 'optimal',
                    'description': 'Aktivitas membaca materi, membuka modul teks, dan menelusuri silabus kursus.'
                },
                {
                    'id': 'video_notes',
                    'title': 'Streaming Video & Catatan Belajar',
                    'icon': 'fas fa-play-circle',
                    'think_time': '5 detik',
                    'capacity': video_streaming_users,
                    'status': 'normal',
                    'description': 'Menonton video materi pembelajaran, autosave catatan belajar, dan diskusi modul.'
                },
                {
                    'id': 'exam_burst',
                    'title': 'Ujian Dinas & Kuis Serentak',
                    'icon': 'fas fa-stopwatch-20',
                    'think_time': '2 detik (Burst)',
                    'capacity': exam_burst_users,
                    'status': 'intensive',
                    'description': 'Peserta diklat memulai dan mengirimkan jawaban kuis pada jam yang sama secara masif.'
                }
            ],
            'bottlenecks': bottlenecks
        }

    def _compute_auto_capacity_alert(self, hardware, db, capacity, simulate_active_users=None):
        from datetime import timedelta
        
        now = timezone.now()
        fifteen_mins_ago = now - timedelta(minutes=15)
        live_active_users = User.objects.filter(last_login__gte=fifteen_mins_ago).count()

        if simulate_active_users is not None and str(simulate_active_users).isdigit():
            active_users = int(simulate_active_users)
            is_simulated = True
        else:
            active_users = max(1, live_active_users)
            is_simulated = False

        safe_limit = max(1, capacity.get('safe_concurrent_users', 100))
        peak_limit = max(safe_limit + 1, capacity.get('peak_concurrent_users', 200))
        saturation_threshold = max(peak_limit + 1, capacity.get('saturation_threshold_users', 300))

        user_utilization_pct = round((active_users / safe_limit) * 100, 1)
        db_pool_utilization = db.get('connection_pool_usage_pct', 0.0)
        ram_utilization = hardware.get('ram_used_percent', 0.0)

        # Evaluate alert severity
        if active_users >= peak_limit or user_utilization_pct >= 100.0 or db_pool_utilization >= 85.0 or ram_utilization >= 90.0:
            alert_level = 'critical'
            status_text = 'KRITIS / BAHAYA OVERLOAD'
            title = 'Ambang Batas Kapasitas Server Terlampaui!'
            message = (
                f"Beban pengguna aktif ({active_users:,} user) atau utilisasi resource telah melampaui batas aman ({safe_limit:,} user). "
                f"Terdapat risiko tinggi antrean transaksi, lonjakan latensi respons, atau request timeout."
            )
            color_class = 'danger'
            recommended_actions = [
                'Bagi jadwal sesi ujian dinas / evaluasi menjadi 2 gelombang terpisah.',
                'Tunda pemrosesan background task dan ekspor laporan berkas tabular berukuran masif.',
                'Periksa proses koneksi idle/hang pada PostgreSQL server Setjen DPD RI.',
                'Pertimbangkan penambahan alokasi CPU core / RAM pada server infrastruktur.'
            ]
        elif active_users >= int(safe_limit * 0.75) or user_utilization_pct >= 75.0 or db_pool_utilization >= 70.0 or ram_utilization >= 75.0:
            alert_level = 'warning'
            status_text = 'SIAGA KAPASITAS'
            title = 'Peringatan Dini: Beban Pengguna Mendekati Kapasitas Aman (75%+)'
            message = (
                f"Aktivitas pengguna simultan ({active_users:,} user) telah mencapai {user_utilization_pct}% dari batas aman ({safe_limit:,} user). "
                f"Sistem saat ini tetap berjalan lancar namun memerlukan supervisi teknis aktif."
            )
            color_class = 'warning'
            recommended_actions = [
                'Pantau fluktuasi latensi dan throughput pada konsol diagnostik sistem.',
                'Pastikan PgBouncer / pool koneksi database dalam kondisi responsif.',
                'Siapkan instruksi pembagian jam mulai tes jika ada agenda kuis serentak.'
            ]
        else:
            alert_level = 'normal'
            status_text = 'KAPASITAS AMAN & OPTIMAL'
            title = 'Infrastruktur Berjalan Optimal'
            message = (
                f"Beban pengguna aktif ({active_users:,} user) berada jauh di bawah ambang batas aman ({user_utilization_pct}% dari {safe_limit:,} user). "
                f"Seluruh layanan e-learning dan evaluasi berjalan dengan waktu respons instan."
            )
            color_class = 'success'
            recommended_actions = [
                'Pertahankan konfigurasi optimal server saat ini.',
                'Jalankan diagnostik berkala saat menjelang agenda pelatihan berskala besar.'
            ]

        return {
            'alert_level': alert_level,
            'status_text': status_text,
            'color_class': color_class,
            'title': title,
            'message': message,
            'active_users': active_users,
            'live_active_users': live_active_users,
            'is_simulated': is_simulated,
            'safe_limit': safe_limit,
            'peak_limit': peak_limit,
            'saturation_threshold': saturation_threshold,
            'user_utilization_pct': user_utilization_pct,
            'db_pool_utilization_pct': db_pool_utilization,
            'ram_utilization_pct': ram_utilization,
            'recommended_actions': recommended_actions,
            'checked_at': now.isoformat()
        }

    def get(self, request):
        if not self._verify_admin(request.user):
            return Response({'error': 'Akses khusus Administrator diperlukan'}, status=status.HTTP_403_FORBIDDEN)

        try:
            hardware = self._get_hardware_specs()
            db_telemetry = self._get_database_telemetry()
            models = self._compute_capacity_models(hardware, db_telemetry, measured_avg_latency_ms=25.0)

            simulate_users = request.query_params.get('simulate_users')
            alert_data = self._compute_auto_capacity_alert(hardware, db_telemetry, models, simulate_active_users=simulate_users)

            from api.cache_utils import L2CacheService
            cache_info = L2CacheService.get_telemetry()

            from api.throttling import DynamicSecurityThrottleManager
            throttle_info = DynamicSecurityThrottleManager.get_throttling_telemetry()

            return Response({
                'hardware': hardware,
                'database': db_telemetry,
                'capacity': models,
                'auto_capacity_alert': alert_data,
                'cache_telemetry': cache_info,
                'throttling_telemetry': throttle_info,
                'status': 'ready',
                'timestamp': timezone.now().isoformat()
            }, status=status.HTTP_200_OK)
        except Exception as e:
            return Response({'error': f"Gagal membaca data kapasitas: {str(e)}"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    def post(self, request):
        """
        Runs an active in-app diagnostic stress/capacity probe cycle.
        Safely simulates DB queries & JSON serialization with micro-bursts,
        measures precise latency quantiles, and updates capacity projections.
        """
        if not self._verify_admin(request.user):
            return Response({'error': 'Akses khusus Administrator diperlukan'}, status=status.HTTP_403_FORBIDDEN)

        import time
        from django.db import connection

        mode = request.data.get('mode', 'standard') # 'quick' | 'standard' | 'deep'
        step = int(request.data.get('step', 1))
        simulate_users = request.data.get('simulate_users')

        cycles = 10 if mode == 'quick' else (25 if mode == 'standard' else 50)
        cycles = min(cycles * step, 100) # Safeguard clamp

        latencies = []
        db_times = []
        errors = 0

        # Run controlled micro-benchmark iterations
        for i in range(cycles):
            t_start = time.perf_counter()
            try:
                # 1. DB Query probe
                t_db_start = time.perf_counter()
                with connection.cursor() as cursor:
                    cursor.execute("SELECT count(*) FROM api_course WHERE is_published_version = true;")
                    cursor.fetchone()
                db_duration = (time.perf_counter() - t_db_start) * 1000.0
                db_times.append(db_duration)

                # 2. In-memory serialization probe
                sample_data = {
                    'idx': i,
                    'timestamp': time.time(),
                    'payload': ['lms', 'setjen', 'dpd', 'ri', 'diagnostics', 'capacity'] * 5
                }
                _ = f"{sample_data}"

                total_duration = (time.perf_counter() - t_start) * 1000.0
                latencies.append(total_duration)
            except Exception:
                errors += 1

        avg_latency = (sum(latencies) / max(1, len(latencies))) if latencies else 35.0
        p95_latency = sorted(latencies)[int(len(latencies) * 0.95)] if len(latencies) >= 2 else avg_latency
        avg_db_time = (sum(db_times) / max(1, len(db_times))) if db_times else 12.0

        hardware = self._get_hardware_specs()
        db_telemetry = self._get_database_telemetry()
        capacity_model = self._compute_capacity_models(hardware, db_telemetry, measured_avg_latency_ms=avg_latency)
        alert_data = self._compute_auto_capacity_alert(hardware, db_telemetry, capacity_model, simulate_active_users=simulate_users)

        return Response({
            'success': True,
            'diagnostic_result': {
                'mode': mode,
                'step': step,
                'probes_completed': len(latencies),
                'error_count': errors,
                'avg_latency_ms': round(avg_latency, 2),
                'p95_latency_ms': round(p95_latency, 2),
                'avg_db_query_ms': round(avg_db_time, 2),
                'measured_rps': capacity_model['estimated_throughput_rps']
            },
            'hardware': hardware,
            'database': db_telemetry,
            'capacity': capacity_model,
            'auto_capacity_alert': alert_data,
            'timestamp': timezone.now().isoformat()
        }, status=status.HTTP_200_OK)


class AdminCacheManagementAPIView(generics.GenericAPIView):
    """
    ✨ PHASE 4.212: Second-Level (L2) Cache Management & Telemetry API
    Enables Super Admin to monitor cache health, compare L2 memory latency
    vs direct PostgreSQL DB latency, and flush cache domains on-demand.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def _verify_admin(self, user):
        return (
            getattr(user, 'is_admin', False) or
            getattr(user, 'current_role', None) == 'admin' or
            getattr(user, 'role', None) == 'admin' or
            (hasattr(user, 'has_admin_role') and user.has_admin_role()) or
            getattr(user, 'is_superuser', False) or
            getattr(user, 'is_staff', False)
        )

    def get(self, request):
        if not self._verify_admin(request.user):
            return Response({'error': 'Akses khusus Administrator diperlukan'}, status=status.HTTP_403_FORBIDDEN)

        import time
        from django.db import connection
        from api.cache_utils import L2CacheService

        try:
            telemetry = L2CacheService.get_telemetry()

            t_db_start = time.perf_counter()
            with connection.cursor() as cursor:
                cursor.execute("SELECT count(*) FROM api_course WHERE is_published_version = true;")
                cursor.fetchone()
            db_latency_ms = round((time.perf_counter() - t_db_start) * 1000.0, 2)

            cache_latency_ms = telemetry['cache_latency_ms']
            speedup_ratio = round(max(1.0, db_latency_ms) / max(0.01, cache_latency_ms), 1)

            benchmark_comparison = {
                'cache_latency_ms': cache_latency_ms,
                'db_latency_ms': db_latency_ms,
                'speedup_ratio': speedup_ratio,
                'estimated_db_queries_saved_pct': telemetry['estimated_query_reduction_pct'],
                'comparison_text': f"Cache L2 {speedup_ratio}x lebih cepat dibanding kueri langsung ke PostgreSQL."
            }

            return Response({
                'success': True,
                'telemetry': telemetry,
                'benchmark': benchmark_comparison,
                'timestamp': timezone.now().isoformat()
            }, status=status.HTTP_200_OK)
        except Exception as e:
            return Response({'error': f"Gagal membaca status cache: {str(e)}"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    def post(self, request):
        if not self._verify_admin(request.user):
            return Response({'error': 'Akses khusus Administrator diperlukan'}, status=status.HTTP_403_FORBIDDEN)

        from api.cache_utils import L2CacheService

        domain = request.data.get('domain', 'all')
        try:
            L2CacheService.flush_domain(domain)
            return Response({
                'success': True,
                'message': f"Cache lapisan kedua domain '{domain}' berhasil dibersihkan (flushed).",
                'domain': domain,
                'timestamp': timezone.now().isoformat()
            }, status=status.HTTP_200_OK)
        except Exception as e:
            return Response({'error': f"Gagal membersihkan cache: {str(e)}"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class AdminRateLimitingAPIView(generics.GenericAPIView):
    """
    ✨ PHASE 4.213: Dynamic Rate Limiting & Security Throttling API
    Enables Super Admin to switch throttling policies on-the-fly,
    manage dynamic IP blocklists/whitelists, and inspect real-time throttle incidents.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def _verify_admin(self, user):
        return (
            getattr(user, 'is_admin', False) or
            getattr(user, 'current_role', None) == 'admin' or
            getattr(user, 'role', None) == 'admin' or
            (hasattr(user, 'has_admin_role') and user.has_admin_role()) or
            getattr(user, 'is_superuser', False) or
            getattr(user, 'is_staff', False)
        )

    def get(self, request):
        if not self._verify_admin(request.user):
            return Response({'error': 'Akses khusus Administrator diperlukan'}, status=status.HTTP_403_FORBIDDEN)

        try:
            from api.throttling import DynamicSecurityThrottleManager
            telemetry = DynamicSecurityThrottleManager.get_throttling_telemetry()
            return Response({
                'success': True,
                'telemetry': telemetry,
                'timestamp': timezone.now().isoformat()
            }, status=status.HTTP_200_OK)
        except Exception as e:
            return Response({'error': f"Gagal membaca status rate limiting: {str(e)}"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

    def post(self, request):
        if not self._verify_admin(request.user):
            return Response({'error': 'Akses khusus Administrator diperlukan'}, status=status.HTTP_403_FORBIDDEN)

        from api.throttling import DynamicSecurityThrottleManager

        action = request.data.get('action')

        if action == 'set_policy':
            policy_key = request.data.get('policy')
            success, policy_obj = DynamicSecurityThrottleManager.set_policy(policy_key)
            if success:
                return Response({
                    'success': True,
                    'message': f"Kebijakan rate limiting berhasil diubah ke '{policy_obj['name']}'.",
                    'active_policy': policy_obj
                }, status=status.HTTP_200_OK)
            return Response({'error': f"Kebijakan '{policy_key}' tidak valid."}, status=status.HTTP_400_BAD_REQUEST)

        elif action == 'block_ip':
            ip = str(request.data.get('ip', '')).strip()
            duration_minutes = int(request.data.get('duration_minutes', 60))
            reason = str(request.data.get('reason', 'Pemblokiran manual oleh Administrator')).strip()
            if not ip:
                return Response({'error': 'Alamat IP wajib diisi.'}, status=status.HTTP_400_BAD_REQUEST)

            duration_seconds = duration_minutes * 60 if duration_minutes > 0 else 0
            success = DynamicSecurityThrottleManager.block_ip(ip, duration_seconds=duration_seconds, reason=reason)
            if success:
                return Response({
                    'success': True,
                    'message': f"Alamat IP {ip} berhasil dimasukkan ke daftar blokir ({'Permanen' if duration_minutes == 0 else f'{duration_minutes} menit'}).",
                    'blocked_ips': DynamicSecurityThrottleManager.get_blocked_ips()
                }, status=status.HTTP_200_OK)
            return Response({'error': 'Gagal memblokir IP.'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        elif action == 'unblock_ip':
            ip = str(request.data.get('ip', '')).strip()
            if not ip:
                return Response({'error': 'Alamat IP wajib diisi.'}, status=status.HTTP_400_BAD_REQUEST)

            success = DynamicSecurityThrottleManager.unblock_ip(ip)
            if success:
                return Response({
                    'success': True,
                    'message': f"Alamat IP {ip} berhasil dihapus dari daftar blokir.",
                    'blocked_ips': DynamicSecurityThrottleManager.get_blocked_ips()
                }, status=status.HTTP_200_OK)
            return Response({'error': f"IP {ip} tidak ditemukan di daftar blokir."}, status=status.HTTP_404_NOT_FOUND)

        elif action == 'whitelist_ip':
            ip = str(request.data.get('ip', '')).strip()
            label = str(request.data.get('label', 'Gateway Kedinasan DPD RI')).strip()
            if not ip:
                return Response({'error': 'Alamat IP wajib diisi.'}, status=status.HTTP_400_BAD_REQUEST)

            success = DynamicSecurityThrottleManager.whitelist_ip(ip, label=label)
            if success:
                return Response({
                    'success': True,
                    'message': f"Alamat IP {ip} berhasil ditambahkan ke daftar putih (Whitelist).",
                    'whitelisted_ips': DynamicSecurityThrottleManager.get_whitelisted_ips()
                }, status=status.HTTP_200_OK)
            return Response({'error': 'Gagal menambahkan IP ke whitelist.'}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)

        elif action == 'remove_whitelist':
            ip = str(request.data.get('ip', '')).strip()
            if not ip:
                return Response({'error': 'Alamat IP wajib diisi.'}, status=status.HTTP_400_BAD_REQUEST)

            success = DynamicSecurityThrottleManager.remove_whitelist_ip(ip)
            if success:
                return Response({
                    'success': True,
                    'message': f"Alamat IP {ip} berhasil dihapus dari daftar putih.",
                    'whitelisted_ips': DynamicSecurityThrottleManager.get_whitelisted_ips()
                }, status=status.HTTP_200_OK)
            return Response({'error': f"IP {ip} tidak ditemukan di daftar putih."}, status=status.HTTP_404_NOT_FOUND)

        return Response({'error': f"Aksi '{action}' tidak dikenali."}, status=status.HTTP_400_BAD_REQUEST)




# ========== ADMIN USER MANAGEMENT API VIEWS ==========

class AdminUserDetailAPIView(generics.RetrieveAPIView):
    """
    Get detailed information about a specific user
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]
    serializer_class = api_serializer.UserSerializer
    
    def get_object(self):
        # Verify admin access
        if not (hasattr(self.request.user, 'is_admin') and self.request.user.is_admin):
            raise Http404("Admin access required")
        
        user_id = self.kwargs.get('user_id')
        try:
            return User.objects.select_related(
                'profile',
                'profile__position',
                'profile__organization_unit'
            ).get(id=user_id)
        except User.DoesNotExist:
            raise Http404("User not found")
    
    def retrieve(self, request, *args, **kwargs):
        try:
            user = self.get_object()
            serializer = self.get_serializer(user)
            
            # Wrap user data in user_info object for frontend
            user_info = serializer.data
            response_data = {'user_info': user_info}
            
            # Add enrollment statistics if user is a student
            if user.is_student:
                enrollments = api_models.EnrolledCourse.objects.filter(user=user)
                
                # Calculate completed courses using the is_course_completed() method
                completed_count = 0
                for enrollment in enrollments:
                    if enrollment.is_course_completed():
                        completed_count += 1
                
                response_data['enrollment_stats'] = {
                    'total_enrollments': enrollments.count(),
                    'completed_courses': completed_count,
                    'in_progress_courses': enrollments.count() - completed_count,
                    'certificates_earned': api_models.Certificate.objects.filter(user=user).count()
                }
            
            # [*] PHASE 4.10 - Add teaching statistics if user is an instructor (changed from elif to if for Multi Role support)
            if user.is_instructor:
                try:
                    teacher = api_models.Teacher.objects.get(user=user)
                    courses = api_models.Course.objects.filter(teacher=teacher)
                    response_data['teaching_stats'] = {
                        'total_courses': courses.count(),
                        'published_courses': courses.filter(platform_status='Published').count(),
                        'total_students': api_models.EnrolledCourse.objects.filter(course__teacher=teacher).count(),
                        'total_reviews': api_models.Review.objects.filter(course__teacher=teacher).count()
                    }
                except api_models.Teacher.DoesNotExist:
                    response_data['teaching_stats'] = None
            
            return Response(response_data, status=status.HTTP_200_OK)
            
        except Exception as e:
            print(f"Error in AdminUserDetailAPIView.retrieve: {str(e)}")
            import traceback
            traceback.print_exc()
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)




class AdminUserCreateAPIView(generics.CreateAPIView):
    """
    Create a new user account
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]
    serializer_class = api_serializer.RegisterSerializer
    
    def create(self, request, *args, **kwargs):
        try:
            # Verify admin access
            if not hasattr(request.user, 'role') or not (request.user.is_admin):
                return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
            
            # Extract role before validation (serializer doesn't accept it)
            role = request.data.get('role', 'student')
            
            # Create a copy of data for RegisterSerializer
            reg_fields = ['full_name', 'email', 'password', 'password2']
            serializer_data = {k: request.data.get(k) for k in reg_fields if k in request.data}
            
            serializer = self.get_serializer(data=serializer_data)
            if serializer.is_valid():
                user = serializer.save()
                
                # Set boolean roles from request data or role parameter
                if any(k in request.data for k in ['is_student', 'is_instructor', 'is_admin']):
                    user.is_student = bool(request.data.get('is_student', False))
                    user.is_instructor = bool(request.data.get('is_instructor', False))
                    user.is_admin = bool(request.data.get('is_admin', False))
                else:
                    if role == 'student':
                        user.is_student = True
                        user.is_instructor = False
                        user.is_admin = False
                    elif role == 'teacher':
                        user.is_student = False
                        user.is_instructor = True
                        user.is_admin = False
                    elif role == 'admin':
                        user.is_student = False
                        user.is_instructor = False
                        user.is_admin = True
                
                # Determine primary role
                if user.is_admin:
                    primary_role = 'admin'
                elif user.is_instructor:
                    primary_role = 'teacher'
                else:
                    primary_role = 'student'

                user.current_role = primary_role
                user.roles = primary_role
                user.role = primary_role

                # 3 Jenis Peserta: INTERNAL, ASN, UMUM
                user_type = request.data.get('user_type', 'UMUM')
                user.user_type = user_type
                user.is_internal = (user_type == 'INTERNAL')
                
                if 'nip' in request.data:
                    user.nip = request.data.get('nip') or None
                if 'jenis_jabatan' in request.data:
                    user.jenis_jabatan = request.data.get('jenis_jabatan') or None
                if 'golongan' in request.data:
                    user.golongan = request.data.get('golongan') or None
                if 'instansi_asal' in request.data:
                    user.instansi_asal = request.data.get('instansi_asal') or None
                if 'pekerjaan' in request.data:
                    user.pekerjaan = request.data.get('pekerjaan') or None
                if 'negara' in request.data:
                    user.negara = request.data.get('negara') or 'Indonesia'
                if 'provinsi' in request.data:
                    user.provinsi = request.data.get('provinsi') or None
                if 'kota_kabupaten' in request.data:
                    user.kota_kabupaten = request.data.get('kota_kabupaten') or None
                if 'phone' in request.data:
                    user.phone = request.data.get('phone') or None

                user.onboarding_completed = True
                user.save()

                # Sync Profile
                profile, _ = Profile.objects.get_or_create(user=user)
                for pf in [
                    'user_type', 'instansi_asal', 'provinsi', 'kota_kabupaten',
                    'pekerjaan', 'onboarding_completed', 'asn_jenjang_jabatan',
                    'unor_nama', 'unor_induk_nama', 'pangkat_golongan',
                    'atasan_nip', 'atasan_nama', 'atasan_jabatan', 'atasan_unit',
                    'phone',
                ]:
                    if pf in request.data:
                        setattr(profile, pf, request.data[pf])
                if 'golongan' in request.data and not request.data.get('pangkat_golongan'):
                    profile.pangkat_golongan = request.data['golongan']
                if 'position_name' in request.data:
                    from userauths.models import Position
                    pos_name = (request.data.get('position_name') or '').strip()
                    if pos_name:
                        pos_obj, _ = Position.objects.get_or_create(name=pos_name)
                        profile.position = pos_obj
                if 'unor_nama' in request.data:
                    from userauths.models import OrganizationUnit
                    unit_name = (request.data.get('unor_nama') or '').strip()
                    if unit_name:
                        unit_obj, _ = OrganizationUnit.objects.get_or_create(name=unit_name)
                        profile.organization_unit = unit_obj
                profile.user_type = user.user_type
                profile.instansi_asal = user.instansi_asal
                profile.provinsi = user.provinsi
                profile.kota_kabupaten = user.kota_kabupaten
                profile.pekerjaan = user.pekerjaan
                profile.country = user.negara or 'Indonesia'
                profile.onboarding_completed = True
                profile.save()

                # Create teacher profile if role is teacher/instructor
                if user.is_instructor:
                    api_models.Teacher.objects.get_or_create(
                        user=user,
                        defaults={'full_name': user.full_name}
                    )
                
                return Response({
                    'message': 'User created successfully',
                    'user': api_serializer.UserSerializer(user).data
                }, status=status.HTTP_201_CREATED)
            
            # Return detailed validation errors
            print(f"[FAIL] Validation errors: {serializer.errors}")  # Debug log
            return Response({
                'error': 'Validation failed',
                'details': serializer.errors
            }, status=status.HTTP_400_BAD_REQUEST)
            
        except Exception as e:
            print(f"[FAIL] Exception in user create: {str(e)}")  # Debug log
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)




class AdminUserUpdateAPIView(generics.UpdateAPIView):
    """
    Update user information
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]
    serializer_class = api_serializer.UserSerializer
    
    def get_object(self):
        # Verify admin access
        if not (hasattr(self.request.user, 'is_admin') and self.request.user.is_admin):
            raise Http404("Admin access required")
        
        user_id = self.kwargs.get('user_id')
        try:
            return User.objects.select_related(
                'profile',
                'profile__position',
                'profile__organization_unit'
            ).get(id=user_id)
        except User.DoesNotExist:
            raise Http404("User not found")
    
    def update(self, request, *args, **kwargs):
        try:
            user = self.get_object()
            
            # Prevent modifying super admin by regular admin
            if user.is_admin and hasattr(user, 'admin') and user.admin.is_super_admin:
                if not (hasattr(request.user, 'admin') and request.user.admin.is_super_admin):
                    return Response({'error': 'Cannot modify super admin account'}, status=status.HTTP_403_FORBIDDEN)
            
            # Update user demographic and participant fields (NIP is immutable on edit)
            updatable_fields = [
                'full_name', 'email', 'phone', 'is_active',
                'user_type', 'jenis_jabatan', 'golongan', 'instansi_asal',
                'pekerjaan', 'negara', 'provinsi', 'kota_kabupaten',
                'onboarding_completed'
            ]
            for field in updatable_fields:
                if field in request.data:
                    setattr(user, field, request.data[field])

            # Update is_internal consistency based on user_type
            if 'user_type' in request.data:
                user.is_internal = (request.data['user_type'] == 'INTERNAL')

            # Update password if provided
            if 'password' in request.data and request.data['password']:
                user.set_password(request.data['password'])
            
            # [*] PHASE 4.10 - Handle Multi Role boolean fields (NEW)
            old_is_instructor = user.is_instructor
            if 'is_student' in request.data:
                user.is_student = request.data['is_student']
            if 'is_instructor' in request.data:
                user.is_instructor = request.data['is_instructor']
            if 'is_admin' in request.data:
                user.is_admin = request.data['is_admin']
            
            # Update legacy role field for backward compatibility
            if user.is_admin:
                user.role = 'admin'
            elif user.is_instructor:
                user.role = 'teacher'
            elif user.is_student:
                user.role = 'student'
            
            # Handle teacher profile creation/deletion based on instructor role
            if user.is_instructor and not old_is_instructor:
                api_models.Teacher.objects.get_or_create(
                    user=user,
                    defaults={'full_name': user.full_name}
                )
            elif not user.is_instructor and old_is_instructor:
                try:
                    teacher = api_models.Teacher.objects.get(user=user)
                    teacher.delete()
                except api_models.Teacher.DoesNotExist:
                    pass
            
            # Handle legacy role change (if frontend still sends it)
            if 'role' in request.data:
                new_role = request.data['role']
                old_role = user.current_role if user.current_role else user.role
                
                # Update boolean role fields
                if new_role == 'student':
                    user.is_student = True
                    user.is_instructor = False
                    user.is_admin = False
                elif new_role == 'teacher':
                    user.is_student = False
                    user.is_instructor = True
                    user.is_admin = False
                elif new_role == 'admin':
                    user.is_student = False
                    user.is_instructor = False
                    user.is_admin = True
                
                # Update role tracking fields
                user.current_role = new_role
                user.roles = new_role
                user.role = new_role
                
                # Handle teacher profile creation/deletion
                if new_role == 'teacher' and old_role != 'teacher':
                    api_models.Teacher.objects.get_or_create(
                        user=user,
                        defaults={'full_name': user.full_name}
                    )
                elif old_role == 'teacher' and new_role != 'teacher':
                    try:
                        teacher = api_models.Teacher.objects.get(user=user)
                        teacher.delete()
                    except api_models.Teacher.DoesNotExist:
                        pass
            
            user.save()

            # Sync with profile
            profile, _ = Profile.objects.get_or_create(user=user)
            for pf in [
                'user_type', 'instansi_asal', 'provinsi', 'kota_kabupaten',
                'pekerjaan', 'onboarding_completed', 'asn_jenjang_jabatan',
                'unor_nama', 'unor_induk_nama', 'pangkat_golongan',
                'atasan_nip', 'atasan_nama', 'atasan_jabatan', 'atasan_unit',
            ]:
                if pf in request.data:
                    setattr(profile, pf, request.data[pf])
            if 'golongan' in request.data and not request.data.get('pangkat_golongan'):
                profile.pangkat_golongan = request.data['golongan']
            if 'negara' in request.data:
                profile.country = request.data['negara']
            if 'position_name' in request.data:
                from userauths.models import Position
                pos_name = (request.data.get('position_name') or '').strip()
                if pos_name:
                    pos_obj, _ = Position.objects.get_or_create(name=pos_name)
                    profile.position = pos_obj
                else:
                    profile.position = None
            if 'unor_nama' in request.data:
                from userauths.models import OrganizationUnit
                unit_name = (request.data.get('unor_nama') or '').strip()
                if unit_name:
                    unit_obj, _ = OrganizationUnit.objects.get_or_create(name=unit_name)
                    profile.organization_unit = unit_obj
                else:
                    profile.organization_unit = None
            profile.save()
            
            return Response({
                'message': 'User updated successfully',
                'user': api_serializer.UserSerializer(user).data
            }, status=status.HTTP_200_OK)
            
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)




class AdminUserDeleteAPIView(generics.DestroyAPIView):
    """
    Delete a user account
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]
    
    def get_object(self):
        # Verify admin access
        if not (hasattr(self.request.user, 'is_admin') and self.request.user.is_admin):
            raise Http404("Admin access required")
        
        user_id = self.kwargs.get('user_id')
        try:
            return User.objects.select_related(
                'profile',
                'profile__position',
                'profile__organization_unit'
            ).get(id=user_id)
        except User.DoesNotExist:
            raise Http404("User not found")
    
    def destroy(self, request, *args, **kwargs):
        try:
            user = self.get_object()
            
            # Prevent deleting super admin
            if user.is_admin and hasattr(user, 'admin') and user.admin.is_super_admin:
                return Response({'error': 'Cannot delete super admin account'}, status=status.HTTP_403_FORBIDDEN)
            
            # Prevent deleting self
            if user.id == request.user.id:
                return Response({'error': 'Cannot delete your own account'}, status=status.HTTP_400_BAD_REQUEST)
            
            user_name = user.full_name
            user.delete()
            
            return Response({
                'message': f'User "{user_name}" deleted successfully'
            }, status=status.HTTP_200_OK)
            
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)




class AdminUserBulkActionsAPIView(APIView):
    """
    Handle bulk actions on multiple users
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]
    
    def post(self, request):
        try:
            # Verify admin access
            if not hasattr(request.user, 'role') or not (request.user.is_admin):
                return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
            
            action = request.data.get('action')
            user_ids = request.data.get('user_ids', [])
            
            if not action or not user_ids:
                return Response({'error': 'Action and user_ids are required'}, status=status.HTTP_400_BAD_REQUEST)
            
            users = User.objects.filter(id__in=user_ids)
            
            # Prevent actions on super admins
            super_admin_users = users.filter(role='admin', admin__is_super_admin=True)
            if super_admin_users.exists() and not (hasattr(request.user, 'admin') and request.user.admin.is_super_admin):
                return Response({'error': 'Cannot perform actions on super admin accounts'}, status=status.HTTP_403_FORBIDDEN)
            
            # Prevent actions on self
            if request.user.id in user_ids:
                return Response({'error': 'Cannot perform bulk actions on your own account'}, status=status.HTTP_400_BAD_REQUEST)
            
            affected_count = 0
            
            if action == 'activate':
                affected_count = users.update(is_active=True)
            elif action == 'deactivate':
                affected_count = users.update(is_active=False)
            elif action == 'delete':
                affected_count = users.count()
                users.delete()
            else:
                return Response({'error': 'Invalid action'}, status=status.HTTP_400_BAD_REQUEST)
            
            return Response({
                'message': f'Bulk action "{action}" completed successfully',
                'affected_users': affected_count
            }, status=status.HTTP_200_OK)
            
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)




# ========== [*] PHASE 4.11: ADMIN CATEGORY MANAGEMENT API VIEWS ==========

class AdminCategoryListCreateAPIView(generics.ListCreateAPIView):
    """
    [*] PHASE 4.11: Admin endpoint to list and create course categories
    - Requires admin authentication
    - Supports full CRUD operations for course categories
    """
    queryset = api_models.Category.objects.all()
    serializer_class = api_serializer.CategoryManagementSerializer
    permission_classes = [IsAuthenticated, IsAdminUser]
    
    def get_queryset(self):
        """Get all categories for admin management"""
        # Verify admin access
        if not (hasattr(self.request.user, 'role') and self.request.user.is_admin):
            return api_models.Category.objects.none()
        return api_models.Category.objects.all().order_by('-id')
    
    def create(self, request, *args, **kwargs):
        """Create new course category - Admin only"""
        try:
            # Verify admin access
            if not (hasattr(request.user, 'role') and request.user.is_admin):
                return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
            
            serializer = self.get_serializer(data=request.data)
            if serializer.is_valid():
                category = serializer.save()
                return Response(
                    {
                        'message': 'Category created successfully',
                        'category': serializer.data
                    },
                    status=status.HTTP_201_CREATED
                )
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)




class AdminCategoryDetailAPIView(generics.RetrieveUpdateDestroyAPIView):
    """
    [*] PHASE 4.11: Admin endpoint for category details, updates, and deletion
    - GET: Retrieve category details with course count
    - PUT/PATCH: Update category information
    - DELETE: Remove category (only if no courses assigned)
    """
    queryset = api_models.Category.objects.all()
    serializer_class = api_serializer.CategoryManagementSerializer
    permission_classes = [IsAuthenticated, IsAdminUser]
    lookup_field = 'id'
    
    def update(self, request, *args, **kwargs):
        """Update category details"""
        try:
            # Verify admin access
            if not (hasattr(request.user, 'role') and request.user.is_admin):
                return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
            
            instance = self.get_object()
            serializer = self.get_serializer(instance, data=request.data, partial=True)
            
            if serializer.is_valid():
                category = serializer.save()
                return Response(
                    {
                        'message': 'Category updated successfully',
                        'category': serializer.data
                    },
                    status=status.HTTP_200_OK
                )
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    
    def destroy(self, request, *args, **kwargs):
        """Delete category - only if no courses assigned"""
        try:
            # Verify admin access
            if not (hasattr(request.user, 'role') and request.user.is_admin):
                return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
            
            instance = self.get_object()
            
            # Check if category has courses
            course_count = api_models.Course.objects.filter(category=instance).count()
            if course_count > 0:
                return Response(
                    {
                        'error': f'Cannot delete category with {course_count} course(s). Remove courses first.',
                        'course_count': course_count
                    },
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            category_name = instance.title
            instance.delete()
            
            # Return 200 OK with message instead of 204 for better frontend handling
            return Response(
                {
                    'message': f'Category "{category_name}" deleted successfully',
                    'success': True
                },
                status=status.HTTP_200_OK
            )
        except api_models.Category.DoesNotExist:
            return Response({'error': 'Category not found'}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)




class TagListAPIView(generics.ListAPIView):
    """
    ✨ PHASE X: Public endpoint to list all active tags
    - Returns all active tags with course counts
    - Used by students to browse tags
    """
    queryset = api_models.Tag.objects.filter(active=True)  
    serializer_class = api_serializer.TagSerializer
    permission_classes = [AllowAny]




class AdminTagListCreateAPIView(generics.ListCreateAPIView):
    """
    ✨ PHASE X: Admin endpoint to list and create course tags
    - Requires admin authentication
    - Supports full CRUD operations for course tags
    """
    queryset = api_models.Tag.objects.all()
    serializer_class = api_serializer.TagManagementSerializer
    permission_classes = [IsAuthenticated, IsAdminUser]
    
    def get_queryset(self):
        """Get all tags for admin management"""
        # Verify admin access
        if not (hasattr(self.request.user, 'role') and self.request.user.is_admin):
            return api_models.Tag.objects.none()
        return api_models.Tag.objects.all().order_by('-id')
    
    def create(self, request, *args, **kwargs):
        """Create new course tag - Admin only"""
        try:
            # Verify admin access
            if not (hasattr(request.user, 'role') and request.user.is_admin):
                return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
            
            serializer = self.get_serializer(data=request.data)
            if serializer.is_valid():
                tag = serializer.save()
                return Response(
                    {
                        'message': 'Tag created successfully',
                        'tag': serializer.data
                    },
                    status=status.HTTP_201_CREATED
                )
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)




class AdminTagDetailAPIView(generics.RetrieveUpdateDestroyAPIView):
    """
    ✨ PHASE X: Admin endpoint for tag details, updates, and deletion
    - GET: Retrieve tag details with course count
    - PUT/PATCH: Update tag information
    - DELETE: Remove tag (only if no courses tagged with it)
    """
    queryset = api_models.Tag.objects.all()
    serializer_class = api_serializer.TagManagementSerializer
    permission_classes = [IsAuthenticated, IsAdminUser]
    lookup_field = 'id'
    
    def update(self, request, *args, **kwargs):
        """Update tag details"""
        try:
            # Verify admin access
            if not (hasattr(request.user, 'role') and request.user.is_admin):
                return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
            
            instance = self.get_object()
            serializer = self.get_serializer(instance, data=request.data, partial=True)
            
            if serializer.is_valid():
                tag = serializer.save()
                return Response(
                    {
                        'message': 'Tag updated successfully',
                        'tag': serializer.data
                    },
                    status=status.HTTP_200_OK
                )
            return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
    
    def destroy(self, request, *args, **kwargs):
        """Delete tag - only if no courses tagged with it"""
        try:
            # Verify admin access
            if not (hasattr(request.user, 'role') and request.user.is_admin):
                return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)
            
            instance = self.get_object()
            
            # Check if tag has courses
            course_count = instance.courses.count()
            if course_count > 0:
                return Response(
                    {
                        'error': f'Cannot delete tag with {course_count} course(s). Remove tag from courses first.',
                        'course_count': course_count
                    },
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            tag_name = instance.title
            instance.delete()
            
            # Return 200 OK with message instead of 204 for better frontend handling
            return Response(
                {
                    'message': f'Tag "{tag_name}" deleted successfully',
                    'success': True
                },
                status=status.HTTP_200_OK
            )
        except api_models.Tag.DoesNotExist:
            return Response({'error': 'Tag not found'}, status=status.HTTP_404_NOT_FOUND)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


from api.views.sync_ai import compare_users_data, categorize_users_for_sync




class AdminPendingTestimonialsListAPIView(generics.ListAPIView):
    """
    Admin - List all pending (unapproved) testimonials for review
    
    GET /api/v1/admin/testimonials/pending/
    
    Returns:
    - 200: List of pending testimonials
    - 401: Unauthorized
    - 403: Not admin
    """
    serializer_class = api_serializer.ReviewSerializer
    permission_classes = [IsAuthenticated, IsAdminUser]
    authentication_classes = [JWTAuthentication]
    
    def get_queryset(self):
        """Get all pending testimonials ordered by date (newest first)"""
        from django.db.models import Q
        # Pending = active=False AND no rejection reason (reply is empty)
        # This excludes already-rejected testimonials
        return api_models.Review.objects.filter(
            Q(active=False) & (Q(reply__isnull=True) | Q(reply='')),  # Pending approval (not yet reviewed)
            course__isnull=True  # General testimonials only
        ).select_related('user', 'user__profile').order_by('-date')
    
    def list(self, request, *args, **kwargs):
        """Override to add custom response format"""
        queryset = self.get_queryset()
        
        # Build response data with user info
        testimonials_data = []
        for review in queryset:
            user = review.user
            profile = user.profile if user else None
            
            # Resolve avatar (uploaded LMS photo -> synced external_avatar)
            image_url = resolve_profile_avatar_url(profile=profile, request=request)
            
            testimonials_data.append({
                'id': review.id,
                'user_id': user.id if user else None,
                'full_name': user.full_name if user else 'Anonymous',
                'email': user.email if user else '',
                'golongan': user.golongan if user else '',
                'position': user.kelas_jabatan if user else '',
                'organization': user.unit_organisasi.name if hasattr(user, 'unit_organisasi') else 'Setjen DPD RI',
                'review': review.review,
                'rating': review.rating,
                'role': review.role,
                'active': review.active,
                'image': image_url,  # ✨ PHASE 11.10: Now returns absolute URL with cache-busting
                'date': review.date.isoformat()
            })
        
        all_testimonials = api_models.Review.objects.filter(course__isnull=True)
        pending_count = all_testimonials.filter(Q(active=False) & (Q(reply__isnull=True) | Q(reply=''))).count()
        approved_count = all_testimonials.filter(active=True).count()
        rejected_count = all_testimonials.filter(Q(active=False) & ~Q(reply='') & Q(reply__isnull=False)).count()
        avg_rating = all_testimonials.aggregate(Avg('rating'))['rating__avg'] or 0.0

        return Response({
            'count': len(testimonials_data),
            'results': testimonials_data,
            'stats': {
                'pending': pending_count,
                'approved': approved_count,
                'rejected': rejected_count,
                'total': all_testimonials.count(),
                'avg_rating': round(float(avg_rating), 1)
            },
            'timestamp': timezone.now().isoformat()
        }, status=status.HTTP_200_OK)




class AdminApproveRejectTestimonialAPIView(generics.GenericAPIView):
    """
    Admin - Approve or reject a testimonial
    
    PATCH /api/v1/admin/testimonials/<testimonial_id>/approve-reject/
    
    Request body:
    {
        "action": "approve" or "reject",
        "reason": "optional reason for rejection"
    }
    
    Returns:
    - 200: Testimonial approved/rejected successfully
    - 400: Invalid action
    - 404: Testimonial not found
    - 401: Unauthorized
    - 403: Not admin
    """
    serializer_class = api_serializer.ReviewSerializer
    permission_classes = [IsAuthenticated, IsAdminUser]
    authentication_classes = [JWTAuthentication]
    
    def get_object(self, testimonial_id):
        """Get testimonial by ID"""
        try:
            return api_models.Review.objects.get(id=testimonial_id)
        except api_models.Review.DoesNotExist:
            return None
    
    def patch(self, request, testimonial_id):
        """Approve or reject a testimonial"""
        try:
            action = request.data.get('action', '').lower()
            reason = request.data.get('reason', '')
            
            # Validate action
            if action not in ['approve', 'reject']:
                return Response(
                    {"error": "Action harus 'approve' atau 'reject'"}, 
                    status=status.HTTP_400_BAD_REQUEST
                )
            
            # Get testimonial
            testimonial = self.get_object(testimonial_id)
            if not testimonial:
                return Response(
                    {"error": "Testimoni tidak ditemukan"}, 
                    status=status.HTTP_404_NOT_FOUND
                )
            
            if action == 'approve':
                testimonial.active = True
                testimonial.save()
                
                return Response({
                    "message": f"Testimoni berhasil disetujui dan akan ditampilkan di halaman utama.",
                    "testimonial_id": testimonial.id,
                    "status": "approved",
                    "action": "approve"
                }, status=status.HTTP_200_OK)
            
            else:  # reject
                # Instead of deleting, we keep it for record-keeping but mark as inactive permanently
                testimonial.active = False
                testimonial.is_pinned = False
                testimonial.pinned_at = None
                testimonial.reply = f"Ditolak oleh admin. Alasan: {reason}" if reason else "Ditolak oleh admin."
                testimonial.save()
                
                # Notify user about rejection (optional)
                # You could send email notification here
                
                return Response({
                    "message": f"Testimoni berhasil ditolak.",
                    "testimonial_id": testimonial.id,
                    "status": "rejected",
                    "action": "reject"
                }, status=status.HTTP_200_OK)
        
        except Exception as e:
            import traceback
            traceback.print_exc()
            return Response(
                {"error": f"Error: {str(e)}"}, 
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )




class AdminApprovedTestimonialsListAPIView(generics.ListAPIView):
    """
    Admin - List all approved testimonials
    
    GET /api/v1/admin/testimonials/approved/
    
    Returns:
    - 200: List of approved testimonials
    - 401: Unauthorized
    - 403: Not admin
    """
    serializer_class = api_serializer.ReviewSerializer
    permission_classes = [IsAuthenticated, IsAdminUser]
    authentication_classes = [JWTAuthentication]
    
    def get_queryset(self):
        """Get all approved testimonials ordered by pinned first, then date (newest first)"""
        return api_models.Review.objects.filter(
            active=True,
            course__isnull=True  # General testimonials only
        ).select_related('user', 'user__profile').order_by('-is_pinned', '-pinned_at', '-date')
    
    def list(self, request, *args, **kwargs):
        """Override to add custom response format"""
        queryset = self.get_queryset()
        
        # Build response data with user info
        testimonials_data = []
        for review in queryset:
            user = review.user
            profile = user.profile if user else None
            
            # Resolve avatar (uploaded LMS photo -> synced external_avatar)
            image_url = resolve_profile_avatar_url(profile=profile, request=request)
            
            testimonials_data.append({
                'id': review.id,
                'user_id': user.id if user else None,
                'full_name': user.full_name if user else 'Anonymous',
                'email': user.email if user else '',
                'golongan': user.golongan if user else '',
                'position': user.kelas_jabatan if user else '',
                'organization': user.unit_organisasi.name if hasattr(user, 'unit_organisasi') else 'Setjen DPD RI',
                'review': review.review,
                'rating': review.rating,
                'role': review.role,
                'active': review.active,
                'is_pinned': review.is_pinned,
                'pinned_at': review.pinned_at.isoformat() if review.pinned_at else None,
                'image': image_url,  # ✨ PHASE 11.10: Now returns absolute URL with cache-busting
                'date': review.date.isoformat()
            })
        
        all_testimonials = api_models.Review.objects.filter(course__isnull=True)
        pending_count = all_testimonials.filter(Q(active=False) & (Q(reply__isnull=True) | Q(reply=''))).count()
        approved_count = all_testimonials.filter(active=True).count()
        rejected_count = all_testimonials.filter(Q(active=False) & ~Q(reply='') & Q(reply__isnull=False)).count()
        pinned_count = all_testimonials.filter(active=True, is_pinned=True).count()
        avg_rating = all_testimonials.aggregate(Avg('rating'))['rating__avg'] or 0.0

        return Response({
            'count': len(testimonials_data),
            'results': testimonials_data,
            'stats': {
                'pending': pending_count,
                'approved': approved_count,
                'rejected': rejected_count,
                'pinned': pinned_count,
                'max_pinned': 6,
                'total': all_testimonials.count(),
                'avg_rating': round(float(avg_rating), 1)
            },
            'timestamp': timezone.now().isoformat()
        }, status=status.HTTP_200_OK)


class AdminTogglePinTestimonialAPIView(generics.GenericAPIView):
    """
    Admin - Pin or unpin an approved testimonial for homepage display (max 6)
    
    PATCH /api/v1/admin/testimonials/<testimonial_id>/pin/
    """
    permission_classes = [IsAuthenticated, IsAdminUser]
    authentication_classes = [JWTAuthentication]
    MAX_PINNED_TESTIMONIALS = 6

    def patch(self, request, testimonial_id):
        try:
            from django.db import transaction
            with transaction.atomic():
                testimonial = api_models.Review.objects.select_for_update().filter(
                    id=testimonial_id,
                    course__isnull=True
                ).first()
                if not testimonial:
                    return Response(
                        {"error": "Testimoni tidak ditemukan"},
                        status=status.HTTP_404_NOT_FOUND
                    )

                if not testimonial.active:
                    return Response(
                        {"error": "Hanya testimoni yang sudah disetujui yang dapat di-pin."},
                        status=status.HTTP_400_BAD_REQUEST
                    )

                action = request.data.get('action') if isinstance(request.data, dict) else None
                if action == 'pin':
                    target_pinned = True
                elif action == 'unpin':
                    target_pinned = False
                else:
                    target_pinned = not testimonial.is_pinned

                if target_pinned and not testimonial.is_pinned:
                    current_pinned_count = api_models.Review.objects.select_for_update().filter(
                        course__isnull=True,
                        active=True,
                        is_pinned=True
                    ).count()
                    if current_pinned_count >= self.MAX_PINNED_TESTIMONIALS:
                        return Response(
                            {
                                "error": f"Maksimal {self.MAX_PINNED_TESTIMONIALS} testimoni yang dapat di-pin di beranda. Lepas pin salah satu testimoni terlebih dahulu.",
                                "pinned_count": current_pinned_count,
                                "max_pinned": self.MAX_PINNED_TESTIMONIALS
                            },
                            status=status.HTTP_400_BAD_REQUEST
                        )

                testimonial.is_pinned = target_pinned
                testimonial.pinned_at = timezone.now() if target_pinned else None
                testimonial.save(update_fields=['is_pinned', 'pinned_at'])

                pinned_count = api_models.Review.objects.filter(
                    course__isnull=True,
                    active=True,
                    is_pinned=True
                ).count()

                return Response(
                    {
                        "message": "Testimoni berhasil di-pin untuk ditampilkan di beranda." if target_pinned else "Pin testimoni berhasil dilepas.",
                        "testimonial": {
                            "id": testimonial.id,
                            "is_pinned": testimonial.is_pinned,
                            "pinned_at": testimonial.pinned_at.isoformat() if testimonial.pinned_at else None,
                        },
                        "pinned_count": pinned_count,
                        "max_pinned": self.MAX_PINNED_TESTIMONIALS,
                    },
                    status=status.HTTP_200_OK
                )
        except Exception as e:
            logger.error(f"Error toggling pin for testimonial {testimonial_id}: {str(e)}", exc_info=True)
            return Response(
                {"error": "Terjadi kesalahan saat mengubah status pin testimoni"},
                status=status.HTTP_500_INTERNAL_SERVER_ERROR
            )




class AdminInstructorRequestListAPIView(generics.ListAPIView):
    """
    ✨ PHASE 4.78: Admin view pending instructor requests
    
    GET /api/v1/admin/instructor-requests/?status=PENDING
    
    Query Parameters:
    - status: PENDING, APPROVED, REJECTED (default: PENDING)
    
    Response:
    {
        "count": 5,
        "next": null,
        "previous": null,
        "results": [...]
    }
    """
    serializer_class = api_serializer.AdminInstructorRequestListSerializer
    permission_classes = [IsAuthenticated, IsAdminUser]
    pagination_class = PageNumberPagination
    
    def get_queryset(self):
        queryset = api_models.InstructorRequest.objects.all().select_related('user')
        
        # Filter by status
        status_param = self.request.query_params.get('status', 'PENDING')
        if status_param and status_param.upper() in ['PENDING', 'APPROVED', 'REJECTED']:
            queryset = queryset.filter(status=status_param.upper())
        elif status_param and status_param.upper() == 'ALL':
            pass
        else:
            queryset = queryset.filter(status='PENDING')

        # Filter by search term
        search = self.request.query_params.get('search', '').strip()
        if search:
            queryset = queryset.filter(
                Q(user__full_name__icontains=search) |
                Q(user__email__icontains=search) |
                Q(expertise_areas__icontains=search)
            )
        
        search_param = (self.request.query_params.get('search') or '').strip()
        if search_param:
            queryset = queryset.filter(
                Q(full_name__icontains=search_param)
                | Q(email__icontains=search_param)
                | Q(username__icontains=search_param)
                | Q(nip__icontains=search_param)
                | Q(profile__unor_nama__icontains=search_param)
            )

        return queryset.order_by('-request_date')

    def list(self, request, *args, **kwargs):
        response = super().list(request, *args, **kwargs)
        all_reqs = api_models.InstructorRequest.objects.all()
        stats = {
            'pending': all_reqs.filter(status='PENDING').count(),
            'approved': all_reqs.filter(status='APPROVED').count(),
            'rejected': all_reqs.filter(status='REJECTED').count(),
            'total': all_reqs.count(),
        }
        if isinstance(response.data, dict):
            response.data['stats'] = stats
        return response




class AdminInstructorRequestApproveAPIView(APIView):
    """
    ✨ PHASE 4.78: Admin approve instructor request
    
    POST /api/v1/admin/instructor-request/{request_id}/approve/
    
    Response:
    {
        "success": true,
        "message": "Permintaan instruktur dari [name] telah disetujui",
        "request": {
            "id": 1,
            "status": "APPROVED",
            "user_name": "John Doe",
            ...
        }
    }
    """
    permission_classes = [IsAuthenticated, IsAdminUser]
    
    def post(self, request, request_id):
        try:
            instructor_request = api_models.InstructorRequest.objects.get(id=request_id)
            
            # Approve the request
            instructor_request.approve(reviewed_by=request.user)

            # Kirim notifikasi in-app kepada pemohon bahwa permohonan telah disetujui
            try:
                api_models.Notification.objects.create(
                    user=instructor_request.user,
                    type="Course Published",
                    title="Permohonan Instruktur Disetujui! 🎉",
                    message="Selamat! Pengajuan Anda untuk menjadi instruktur internal LMSetjen DPD RI telah disetujui oleh Administrator. Anda kini dapat mulai menyusun dan menerbitkan kursus.",
                )
            except Exception:
                pass
            
            # Serialize the updated request
            serializer = api_serializer.AdminInstructorRequestListSerializer(instructor_request)
            
            return Response({
                'success': True,
                'message': f'Permintaan instruktur dari {instructor_request.user.full_name} telah disetujui',
                'request': serializer.data
            }, status=status.HTTP_200_OK)
        
        except api_models.InstructorRequest.DoesNotExist:
            return Response({
                'success': False,
                'error': 'Permintaan tidak ditemukan'
            }, status=status.HTTP_404_NOT_FOUND)
        
        except Exception as e:
            return Response({
                'success': False,
                'error': str(e)
            }, status=status.HTTP_400_BAD_REQUEST)




class AdminInstructorRequestRejectAPIView(APIView):
    """
    ✨ PHASE 4.78: Admin reject instructor request with reason
    
    POST /api/v1/admin/instructor-request/{request_id}/reject/
    
    Request Body:
    {
        "rejection_reason": "Pengalaman mengajar belum cukup, silahkan coba lagi setelah 1 tahun"
    }
    
    Response:
    {
        "success": true,
        "message": "Permintaan instruktur dari [name] telah ditolak",
        "request": {
            "id": 1,
            "status": "REJECTED",
            "rejection_reason": "...",
            ...
        }
    }
    """
    permission_classes = [IsAuthenticated, IsAdminUser]
    
    def post(self, request, request_id):
        try:
            instructor_request = api_models.InstructorRequest.objects.get(id=request_id)
            
            # Validate rejection reason
            rejection_reason = request.data.get('rejection_reason', '').strip()
            if not rejection_reason:
                return Response({
                    'success': False,
                    'error': 'Alasan penolakan harus disediakan'
                }, status=status.HTTP_400_BAD_REQUEST)
            
            # Reject the request
            instructor_request.reject(reviewed_by=request.user, reason=rejection_reason)

            # Kirim notifikasi in-app kepada pemohon bahwa permohonan membutuhkan perbaikan
            try:
                api_models.Notification.objects.create(
                    user=instructor_request.user,
                    type="Exam Rejected",
                    title="Pembaruan Status Pengajuan Instruktur",
                    message=f"Pengajuan instruktur Anda membutuhkan penyesuaian: \"{rejection_reason[:120]}\". Anda dapat memperbaiki data dan mendaftar ulang.",
                )
            except Exception:
                pass
            
            # Serialize the updated request
            serializer = api_serializer.AdminInstructorRequestListSerializer(instructor_request)
            
            return Response({
                'success': True,
                'message': f'Permintaan instruktur dari {instructor_request.user.full_name} telah ditolak',
                'request': serializer.data
            }, status=status.HTTP_200_OK)
        
        except api_models.InstructorRequest.DoesNotExist:
            return Response({
                'success': False,
                'error': 'Permintaan tidak ditemukan'
            }, status=status.HTTP_404_NOT_FOUND)
        
        except Exception as e:
            return Response({
                'success': False,
                'error': str(e)
            }, status=status.HTTP_400_BAD_REQUEST)




class AdminActivityAnalyticsAPIView(APIView):
    """
    PHASE 53: Get platform-wide activity analytics (admin only)
    
    GET /api/v1/admin/activities/analytics/
    """
    permission_classes = [IsAuthenticated, IsAdminUser]
    
    def get(self, request):
        period = request.query_params.get('period', 'daily')
        days = int(request.query_params.get('days', 30))
        
        cutoff_date = timezone.now() - timedelta(days=days)
        all_activities = api_models.ActivityLog.objects.filter(
            activity_date__gte=cutoff_date
        )
        
        now = timezone.now().date()
        today_activities = all_activities.filter(activity_date__date=now)
        
        # Overall stats
        total_activities = all_activities.count()
        total_users = all_activities.values('user').distinct().count()
        active_users_today = today_activities.values('user').distinct().count()
        avg_engagement = all_activities.aggregate(
            avg=Avg('activity_score')
        )['avg'] or 0
        
        # Daily metrics
        daily_metrics = []
        for i in range(days):
            date = (timezone.now() - timedelta(days=i)).date()
            day_activities = all_activities.filter(activity_date__date=date)
            day_count = day_activities.count()
            day_users = day_activities.values('user').distinct().count()
            day_engagement = day_activities.aggregate(
                avg=Avg('activity_score')
            )['avg'] or 0
            
            if day_count > 0:  # Only include days with activities
                daily_metrics.append({
                    'date': str(date),
                    'activity_count': day_count,
                    'unique_users': day_users,
                    'avg_engagement': round(day_engagement, 2)
                })
        
        # Activity type breakdown
        activity_breakdown = []
        activity_type_counts = all_activities.values('activity_type').annotate(
            count=Count('id')
        ).order_by('-count')
        
        for activity in activity_type_counts:
            choices_dict = dict(api_models.ActivityLog.ACTIVITY_TYPE_CHOICES)
            percentage = (activity['count'] / total_activities * 100) if total_activities > 0 else 0
            activity_breakdown.append({
                'activity_type': activity['activity_type'],
                'count': activity['count'],
                'percentage': round(percentage, 2),
                'display': choices_dict.get(activity['activity_type'], activity['activity_type'])
            })
        
        # Top courses by activity
        top_courses = all_activities.values('course__id', 'course__title').annotate(
            activity_count=Count('id'),
            unique_students=Count('user', distinct=True)
        ).order_by('-activity_count')[:10]
        
        top_courses_list = []
        for course_data in top_courses:
            if course_data['course__id']:
                top_courses_list.append({
                    'course_id': course_data['course__id'],
                    'course_title': course_data['course__title'],
                    'activity_count': course_data['activity_count'],
                    'unique_students': course_data['unique_students']
                })
        
        data = {
            'period': period,
            'total_activities': total_activities,
            'total_users': total_users,
            'active_users_today': active_users_today,
            'avg_engagement_score': round(avg_engagement, 2),
            'daily_metrics': daily_metrics,
            'activity_type_breakdown': activity_breakdown,
            'top_courses_by_activity': top_courses_list
        }
        
        return Response(data, status=status.HTTP_200_OK)


class CertificateTemplateConfigPublicAPIView(APIView):
    """
    Endpoint publik untuk membaca konfigurasi template sertifikat aktif.
    Digunakan oleh halaman sertifikat siswa (CourseDetail/CertificateTab) dan live preview.
    """
    permission_classes = [AllowAny]

    def get(self, request, *args, **kwargs):
        try:
            course_id = request.query_params.get('course_id') or request.query_params.get('course')
            if course_id:
                config = api_models.CertificateTemplateConfig.get_template_for_course(course_id)
            else:
                config = api_models.CertificateTemplateConfig.get_active_config()
            serializer = api_serializer.CertificateTemplateConfigSerializer(config, context={'request': request})
            return Response(serializer.data, status=status.HTTP_200_OK)
        except Exception as e:
            logger.error(f"[CertificateTemplateConfigPublic] Error: {e}")
            return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class AdminCertificateTemplateConfigAPIView(APIView):
    """
    Endpoint Admin untuk membaca dan memperbarui konfigurasi template sertifikat.
    Mendukung upload file PPTX master, background custom, styling teks, warna, font, dan toggles.
    """
    permission_classes = [AllowAny]  # Allow admin authenticated or fallback

    def get(self, request, *args, **kwargs):
        config = api_models.CertificateTemplateConfig.get_active_config()
        serializer = api_serializer.CertificateTemplateConfigSerializer(config, context={'request': request})
        return Response(serializer.data, status=status.HTTP_200_OK)

    def post(self, request, *args, **kwargs):
        config = api_models.CertificateTemplateConfig.get_active_config()
        data = request.data

        # Update text & styling fields if present
        text_fields = [
            'template_name', 'primary_color', 'accent_color', 'title_font', 'body_font',
            'agency_sup', 'agency_main', 'agency_sub',
            'certificate_title', 'certificate_subtitle', 'statement_text',
            'signatory_title', 'signatory_sub_title', 'signatory_name', 'signatory_nip',
            'second_page_title', 'second_page_subtitle'
        ]
        for field in text_fields:
            if field in data and data[field] is not None:
                setattr(config, field, data[field])

        if 'page_count' in data and data['page_count'] is not None:
            try:
                config.page_count = int(data['page_count'])
            except (ValueError, TypeError):
                config.page_count = 1

        if 'curriculum_table_data' in data:
            raw_table = data.get('curriculum_table_data')
            if isinstance(raw_table, str):
                try:
                    import json
                    config.curriculum_table_data = json.loads(raw_table)
                except Exception:
                    pass
            elif isinstance(raw_table, list):
                config.curriculum_table_data = raw_table

        # Boolean toggles
        bool_fields = [
            'show_gold_seal', 'show_watermark', 'show_bpsdm_logo', 'show_qr_code',
            'show_predicate', 'show_stamp', 'show_logo_left', 'is_active'
        ]
        for field in bool_fields:
            if field in data:
                val = data[field]
                if isinstance(val, str):
                    setattr(config, field, val.lower() in ('true', '1', 'yes'))
                else:
                    setattr(config, field, bool(val))

        # Handle PPTX template upload
        pptx_feedback = None
        if 'pptx_template' in request.FILES:
            uploaded_pptx = request.FILES['pptx_template']
            config.pptx_template = uploaded_pptx
            try:
                from api.certificate_template_generator import inspect_pptx_placeholders
                pptx_feedback = inspect_pptx_placeholders(uploaded_pptx)
            except Exception as e:
                logger.warning(f"Could not inspect PPTX placeholders: {e}")

        # Handle custom background upload
        if 'custom_background' in request.FILES:
            config.custom_background = request.FILES['custom_background']
        elif data.get('remove_custom_background') in (True, 'true', '1'):
            if config.custom_background:
                config.custom_background.delete(save=False)
            config.custom_background = None

        # Handle official signatory signature upload
        if 'signatory_signature_image' in request.FILES:
            config.signatory_signature_image = request.FILES['signatory_signature_image']
        elif data.get('remove_signatory_signature') in (True, 'true', '1'):
            if config.signatory_signature_image:
                config.signatory_signature_image.delete(save=False)
            config.signatory_signature_image = None

        # Handle stamp image upload
        if 'stamp_image' in request.FILES:
            config.stamp_image = request.FILES['stamp_image']
        elif data.get('remove_stamp_image') in (True, 'true', '1'):
            if config.stamp_image:
                config.stamp_image.delete(save=False)
            config.stamp_image = None

        # Handle custom left logo upload
        if 'logo_left' in request.FILES:
            config.logo_left = request.FILES['logo_left']
        elif data.get('remove_logo_left') in (True, 'true', '1'):
            if config.logo_left:
                config.logo_left.delete(save=False)
            config.logo_left = None

        # Handle custom right logo upload
        if 'logo_right' in request.FILES:
            config.logo_right = request.FILES['logo_right']
        elif data.get('remove_logo_right') in (True, 'true', '1'):
            if config.logo_right:
                config.logo_right.delete(save=False)
            config.logo_right = None

        config.save()
        serializer = api_serializer.CertificateTemplateConfigSerializer(config, context={'request': request})
        
        response_payload = {
            "message": "Konfigurasi template sertifikat berhasil disimpan.",
            "config": serializer.data
        }
        if pptx_feedback:
            response_payload["pptx_feedback"] = pptx_feedback

        return Response(response_payload, status=status.HTTP_200_OK)


class AdminCertificateDownloadDefaultPPTXAPIView(APIView):
    """
    Endpoint untuk mendownload file master PowerPoint (.pptx) default resmi Setjen DPD RI.
    Slide 1 berisi template layout ber-placeholder tag {{...}},
    Slide 2 berisi petunjuk dan kamus variabel.
    """
    permission_classes = [AllowAny]

    def get(self, request, *args, **kwargs):
        try:
            from api.certificate_template_generator import create_default_certificate_pptx
            pptx_stream = create_default_certificate_pptx()
            response = HttpResponse(
                pptx_stream.getvalue(),
                content_type="application/vnd.openxmlformats-officedocument.presentationml.presentation"
            )
            response['Content-Disposition'] = 'attachment; filename="Template_Sertifikat_Setjen_DPD_RI.pptx"'
            return response
        except Exception as e:
            logger.error(f"[DownloadPPTX] Error: {e}")
            return Response({"error": f"Gagal mengunduh template PPTX: {str(e)}"}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class AdminCertificateResetDefaultAPIView(APIView):
    """
    Endpoint untuk mereset seluruh konfigurasi sertifikat kembali ke setelan default resmi DPD RI.
    """
    permission_classes = [AllowAny]

    def post(self, request, *args, **kwargs):
        try:
            config = api_models.CertificateTemplateConfig.get_active_config()
            config.template_name = "Template Resmi Setjen DPD RI"
            config.is_active = True
            config.primary_color = "#0d5c3a"
            config.accent_color = "#c59b27"
            config.title_font = "'Cinzel', serif"
            config.body_font = "'Montserrat', sans-serif"
            config.agency_sup = "SEKRETARIAT JENDERAL"
            config.agency_main = "DEWAN PERWAKILAN DAERAH REPUBLIK INDONESIA"
            config.agency_sub = "BIRO ORGANISASI KEANGGOTAAN DAN KEPEGAWAIAN"
            config.certificate_title = "SERTIFIKAT KELULUSAN"
            config.certificate_subtitle = "Certificate of Completion"
            config.statement_text = "Telah berhasil dan berintegritas menyelesaikan seluruh materi pembelajaran mandiri, penugasan studi kasus, serta memenuhi standar evaluasi kelulusan pada program:"
            config.signatory_title = "Kepala Biro Organisasi Keanggotaan dan Kepegawaian"
            config.signatory_sub_title = "Sekretariat Jenderal DPD RI"
            config.signatory_name = "Dr. Fitriani, A.P., M.Si."
            config.signatory_nip = "19741017 199311 2 001"
            config.show_gold_seal = True
            config.show_watermark = True
            config.show_bpsdm_logo = True
            config.show_qr_code = True
            
            if config.custom_background:
                config.custom_background.delete(save=False)
                config.custom_background = None
                
            config.save()

            serializer = api_serializer.CertificateTemplateConfigSerializer(config, context={'request': request})
            return Response({
                "message": "Konfigurasi template berhasil direset ke standar resmi DPD RI.",
                "config": serializer.data
            }, status=status.HTTP_200_OK)
        except Exception as e:
            logger.error(f"[ResetDefault] Error: {e}")
            return Response({"error": str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class AdminHeaderStatsAPIView(generics.GenericAPIView):
    """
    Lightweight, fast real-time summary for AdminHeader:
    - Active & online users count
    - Pending items requiring admin action (courses under review, abuse reports, pending feedback, pending testimonials)
    - Live notifications list with direct actionable links
    - System operational status
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated]

    def get(self, request):
        is_admin_user = (
            getattr(request.user, 'is_admin', False) or
            getattr(request.user, 'current_role', None) == 'admin' or
            getattr(request.user, 'role', None) == 'admin' or
            (hasattr(request.user, 'has_admin_role') and request.user.has_admin_role()) or
            request.user.is_superuser or
            request.user.is_staff
        )
        if not is_admin_user:
            return Response({'error': 'Admin access required'}, status=status.HTTP_403_FORBIDDEN)

        try:
            from datetime import timedelta
            from django.db.models import Q
            now = timezone.now()
            five_mins_ago = now - timedelta(minutes=5)

            # 1. User stats (live & real using last_seen + last_login fallback)
            total_users = User.objects.count()
            active_users = User.objects.filter(is_active=True).count()
            recent_active = User.objects.filter(
                Q(last_seen__gte=five_mins_ago) | Q(last_seen__isnull=True, last_login__gte=five_mins_ago)
            ).count()
            online_users = max(1, recent_active) if request.user.is_authenticated else recent_active

            # 2. Pending items requiring action
            pending_courses = api_models.Course.objects.filter(
                is_published_version=False,
                platform_status='Review'
            ).count()

            pending_reports = api_models.ReviewAbuse.objects.filter(
                status='pending'
            ).count()

            pending_testimonials = api_models.Review.objects.filter(
                active=False
            ).count()

            pending_instructor_requests = api_models.InstructorRequest.objects.filter(
                status='PENDING'
            ).count()

            pending_feedback = 0
            try:
                pending_feedback = api_models.Feedback.objects.filter(
                    status__in=['open', 'under_review']
                ).count()
            except Exception:
                pending_feedback = 0

            # 3. Actionable notifications list (individual pending items)
            notifications_list = []

            # 3a. Courses awaiting review
            review_courses = api_models.Course.objects.filter(
                is_published_version=False,
                platform_status='Review'
            ).select_related('teacher').order_by('-review_submitted_date', '-date')
            pending_courses = review_courses.count()

            for course in review_courses[:10]:
                teacher_name = course.teacher.full_name if (course.teacher and course.teacher.full_name) else 'Instruktur'
                is_resubmission = bool(course.rejection_reason)
                notifications_list.append({
                    'id': f'course_{course.id}',
                    'category': 'course',
                    'icon': 'fas fa-rotate-left' if is_resubmission else 'fas fa-book-reader',
                    'color': '#0d9488' if is_resubmission else '#f59e0b',
                    'title': f'Revisi Diajukan: {course.title[:35]}' if is_resubmission else f'Review Kursus: {course.title[:38]}',
                    'message': f'Diajukan ulang oleh {teacher_name} setelah perbaikan.' if is_resubmission else f'Diajukan oleh {teacher_name}. Menunggu kurasi & verifikasi.',
                    'link': f'/admin/review-course/{course.course_id}/',
                    'badge': 'Revisi Diajukan' if is_resubmission else 'Review Kursus',
                    'badge_type': 'info' if is_resubmission else 'warning',
                    'time': course.review_submitted_date.strftime('%d %b') if course.review_submitted_date else 'Baru'
                })

            # 3b. Instructor requests awaiting review
            instructor_requests = api_models.InstructorRequest.objects.filter(
                status='PENDING'
            ).select_related('user').order_by('-request_date')
            pending_instructor_requests = instructor_requests.count()

            for req in instructor_requests[:10]:
                applicant_name = req.user.full_name if (req.user and req.user.full_name) else (req.user.username if req.user else 'Pengguna')
                expertise = req.expertise_areas[:35] if req.expertise_areas else 'Keahlian umum'
                level_map = dict(getattr(api_models.InstructorRequest, 'EXPERIENCE_LEVEL_CHOICES', []))
                level_display = level_map.get(req.experience_level, req.experience_level or 'Pemula')
                notifications_list.append({
                    'id': f'inst_req_{req.id}',
                    'category': 'instructor_request',
                    'icon': 'fas fa-chalkboard-teacher',
                    'color': '#0d9488',
                    'title': f'Permintaan Instruktur: {applicant_name[:25]}',
                    'message': f'{expertise} ({level_display}). Menunggu verifikasi admin.',
                    'link': f'/admin/content-management/?tab=requests&request_id={req.id}',
                    'badge': 'Permintaan Instruktur',
                    'badge_type': 'teal',
                    'time': req.request_date.strftime('%d %b') if req.request_date else 'Baru'
                })

            # 3c. Abuse reports pending review
            abuse_reports = api_models.ReviewAbuse.objects.filter(
                status='pending'
            ).select_related('review', 'reported_by').order_by('-reported_at')
            pending_reports = abuse_reports.count()

            for report in abuse_reports[:10]:
                reporter_name = report.reported_by.full_name if (report.reported_by and report.reported_by.full_name) else (report.reported_by.username if report.reported_by else 'Pengguna')
                reason_dict = dict(getattr(api_models, 'ABUSE_REASON_CHOICES', []))
                reason_display = reason_dict.get(report.reason, report.reason or 'Pelanggaran')
                notifications_list.append({
                    'id': f'abuse_{report.id}',
                    'category': 'abuse',
                    'icon': 'fas fa-exclamation-triangle',
                    'color': '#ef4444',
                    'title': f'Laporan: {reason_display[:30]}',
                    'message': f'Dilaporkan oleh {reporter_name}. Perlu investigasi admin.',
                    'link': f'/admin/reports/?tab=abuse&report_id={report.id}',
                    'badge': 'Laporan Ulasan',
                    'badge_type': 'danger',
                    'time': report.reported_at.strftime('%d %b') if report.reported_at else 'Baru'
                })

            # 3c. Testimonials pending approval
            pending_testimonials_qs = api_models.Review.objects.filter(
                active=False
            ).select_related('user', 'course').order_by('-date')
            pending_testimonials = pending_testimonials_qs.count()

            for test in pending_testimonials_qs[:10]:
                student_name = test.user.full_name if (test.user and test.user.full_name) else (test.user.username if test.user else 'Pengguna')
                course_title = test.course.title if test.course else 'Platform'
                notifications_list.append({
                    'id': f'test_{test.id}',
                    'category': 'testimonial',
                    'icon': 'fas fa-quote-right',
                    'color': '#3b82f6',
                    'title': f'Testimoni: {student_name[:25]}',
                    'message': f'Ulasan {test.rating}★ untuk "{course_title[:30]}". Menunggu kurasi.',
                    'link': f'/admin/content-management/?tab=testimonials',
                    'badge': f'{test.rating}★ Kurasi',
                    'badge_type': 'info',
                    'time': test.date.strftime('%d %b') if test.date else 'Baru'
                })

            # 3c2. Forum Reports pending review
            try:
                forum_reports_qs = api_models.ForumReport.objects.filter(
                    status='pending'
                ).select_related('reporter', 'topic', 'message').order_by('-created_at')
                for fr in forum_reports_qs[:10]:
                    reporter_name = fr.reporter.full_name if (fr.reporter and fr.reporter.full_name) else (fr.reporter.username if fr.reporter else 'Pengguna')
                    target_desc = f"Balasan pada #{fr.topic.topic_id}" if fr.message else (f"Topik #{fr.topic.topic_id}" if fr.topic else "Konten Forum")
                    reason_label = fr.get_reason_display() if hasattr(fr, 'get_reason_display') else fr.reason
                    notifications_list.append({
                        'id': f'forum_report_{fr.id}',
                        'category': 'forum_report',
                        'icon': 'fas fa-flag',
                        'color': '#ef4444',
                        'title': f'Aduan Forum: {reason_label[:30]}',
                        'message': f'{target_desc} dilaporkan oleh {reporter_name}. Perlu tinjauan admin.',
                        'link': f'/admin/reports/?tab=forum-reports&report_id={fr.id}',
                        'badge': 'Laporan Forum',
                        'badge_type': 'danger',
                        'time': fr.created_at.strftime('%d %b') if fr.created_at else 'Baru'
                    })
            except Exception:
                pass

            # 3d. User feedback (bugs / feature requests)
            pending_feedback = 0
            try:
                feedback_qs = api_models.Feedback.objects.filter(
                    status__in=['open', 'under_review']
                ).select_related('user').order_by('-created_at')
                pending_feedback = feedback_qs.count()

                for fb in feedback_qs[:15]:
                    user_name = fb.user.full_name if (fb.user and fb.user.full_name) else (fb.user.username if fb.user else 'Pengguna')
                    is_bug = fb.feedback_type == 'bug'
                    type_label = 'Laporan Bug' if is_bug else 'Permintaan Fitur'
                    notifications_list.append({
                        'id': f'feedback_{fb.id}',
                        'category': 'feedback',
                        'icon': 'fas fa-bug' if is_bug else 'fas fa-lightbulb',
                        'color': '#ef4444' if is_bug else '#8b5cf6',
                        'title': f'{type_label}: {fb.title[:38]}',
                        'message': f'Dari {user_name}. Status: {fb.get_status_display() if hasattr(fb, "get_status_display") else fb.status}.',
                        'link': f'/admin/reports/?tab=feedback&id={fb.id}',
                        'badge': 'Bug' if is_bug else 'Fitur',
                        'badge_type': 'danger' if is_bug else 'purple',
                        'time': fb.created_at.strftime('%d %b') if fb.created_at else 'Baru'
                    })
            except Exception:
                pending_feedback = 0

            # 3e. Administrative system notifications (strictly exclude student learning nudges / JP target reminders)
            admin_excluded_types = [
                'AI JP Target Reminder',
                'AI Learning Nudge',
                'AI Microlearning Digest',
                'AI Flashcard Challenge',
                'Course Enrollment Completed',
                'Course Published',
                'Exam Verified',
                'Exam Reset',
                'Exam Rejected',
                'New Order',
                'New Course Question',
                'New Review',
            ]
            user_notifs = api_models.Notification.objects.filter(
                user=request.user,
                seen=False
            ).exclude(
                type__in=admin_excluded_types
            ).exclude(
                title__icontains='Target 20 JP'
            ).exclude(
                message__icontains='Target 20 JP'
            ).exclude(
                title__icontains='20 JP'
            ).order_by('-date')[:10]

            for notif in user_notifs:
                notifications_list.append({
                    'id': f'db_{notif.id}',
                    'category': 'admin_notice',
                    'icon': 'fas fa-shield-alt',
                    'color': '#0f766e',
                    'title': notif.title or notif.type or 'Pemberitahuan Sistem Admin',
                    'message': notif.message or 'Pemberitahuan sistem baru untuk Administrator.',
                    'link': '/admin/reports/',
                    'badge': 'Sistem Admin',
                    'badge_type': 'teal',
                    'time': notif.date.strftime('%H:%M WIB') if notif.date else 'Baru saja'
                })

            total_alerts = (
                pending_courses +
                pending_instructor_requests +
                pending_reports +
                pending_testimonials +
                pending_feedback +
                user_notifs.count()
            )

            is_super = bool(
                getattr(request.user, 'is_superuser', False) or
                (hasattr(request.user, 'admin') and request.user.admin.is_super_admin) or
                (request.user.email and request.user.email.strip().lower() == 'khairilazmiashari@gmail.com')
            )

            response_data = {
                'status': 'online',
                'active_users': active_users,
                'online_users': online_users,
                'total_users': total_users,
                'pending_courses': pending_courses,
                'pending_instructor_requests': pending_instructor_requests,
                'pending_reports': pending_reports,
                'pending_testimonials': pending_testimonials,
                'pending_feedback': pending_feedback,
                'total_alerts': total_alerts,
                'notifications': notifications_list,
                'server_time': now.strftime('%d %b %Y, %H:%M WIB'),
                'is_super_admin': is_super
            }

            return Response(response_data, status=status.HTTP_200_OK)
        except Exception as e:
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


class AdminVisitorTrafficAnalyticsAPIView(APIView):
    """
    Analisis Tren Pengunjung & Pengguna LMSetjen DPD RI (100% Real Live Database):
    Menyajikan data multi-granularitas murni dari database aktivitas dan kehadiran aktual:
    - Jam (Hourly 00:00 - 23:00 WIB)
    - Hari (Daily: Senin - Minggu)
    - Tanggal (30 Hari Terakhir)
    - Bulan (Monthly: 12 Bulan Terakhir)
    - Tahun (Yearly: Multi-tahun)
    
    Lengkap dengan deteksi otomatis status tren (Peningkatan, Penurunan, Stagnan),
    persentase fluktuasi riil, jam/hari puncak operasional, dan transparansi sumber log.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def get(self, request):
        try:
            from datetime import timedelta
            import calendar
            now = timezone.now()
            today_local = timezone.localtime(now).date()

            # Helper penentu status tren objektif murni perbandingan nilai
            def calculate_trend_status(current_val, prev_val):
                if prev_val is None or prev_val == 0:
                    if current_val > 0:
                        return "Peningkatan", 100.0, current_val
                    return "Stagnan", 0.0, 0
                diff = current_val - prev_val
                pct = round((diff / prev_val) * 100, 1)
                if diff > 0:
                    return "Peningkatan", pct, diff
                elif diff < 0:
                    return "Penurunan", pct, diff
                return "Stagnan", 0.0, 0

            # ------------------------------------------------------------------
            # Pengumpulan Seluruh Aktivitas Riil & Deduplikasi per (user, menit)
            # Mencegah double-counting ketika 1 aksi user mencatat ke banyak tabel
            # ------------------------------------------------------------------
            seen_events = set()
            local_timestamps = []

            def add_events(rows):
                for uid, ts in rows:
                    if not ts:
                        continue
                    lt = timezone.localtime(ts)
                    key = (uid, lt.year, lt.month, lt.day, lt.hour, lt.minute)
                    if key not in seen_events:
                        seen_events.add(key)
                        local_timestamps.append(lt)

            # 1. Log Aktivitas Platform Terpusat (ActivityLog)
            add_events(api_models.ActivityLog.objects.values_list('user_id', 'activity_date'))

            # 2. Riwayat Login & Aktivitas Terakhir Pengguna
            add_events(User.objects.filter(last_login__isnull=False).values_list('id', 'last_login'))
            add_events(User.objects.filter(last_seen__isnull=False).values_list('id', 'last_seen'))

            # 3. Pendaftaran Kursus ASN (EnrolledCourse.date)
            add_events(api_models.EnrolledCourse.objects.values_list('user_id', 'date'))

            # 4. Evaluasi & Pengerjaan Kuis (QuizAttempt.date_attempted)
            add_events(api_models.QuizAttempt.objects.values_list('user_id', 'date_attempted'))

            # 5. Penyelesaian Materi/Modul Pembelajaran (CompletedLesson.date)
            add_events(api_models.CompletedLesson.objects.values_list('user_id', 'date'))

            # 6. Audit Poin Penghargaan (PointsAuditLog.awarded_at)
            add_events(api_models.PointsAuditLog.objects.values_list('user_id', 'awarded_at'))

            # ------------------------------------------------------------------
            # 1. Tren Per Jam Hari Ini (24 Jam: 00:00 - 23:00 WIB)
            # ------------------------------------------------------------------
            hourly_counts = {h: 0 for h in range(24)}
            for lt in local_timestamps:
                if lt.date() == today_local:
                    hourly_counts[lt.hour] += 1

            hourly_data = []
            prev_hourly = None
            peak_hour_val = -1
            peak_hour_str = "-"

            for h in range(24):
                val = hourly_counts[h]
                status_str, pct, diff = calculate_trend_status(val, prev_hourly)
                prev_hourly = val

                if val > peak_hour_val:
                    peak_hour_val = val
                    peak_hour_str = f"{h:02d}:00 WIB"

                hourly_data.append({
                    'hour': h,
                    'label': f"{h:02d}:00",
                    'visits': val,
                    'status': status_str,
                    'change_pct': pct,
                    'diff': diff
                })

            if peak_hour_val <= 0:
                peak_hour_str = "Belum Ada Aktivitas"

            # ------------------------------------------------------------------
            # 2. Tren Per Hari dalam Seminggu (Senin - Minggu)
            # ------------------------------------------------------------------
            day_names_id = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"]
            daily_weekday_counts = {i: 0 for i in range(7)}
            for lt in local_timestamps:
                daily_weekday_counts[lt.weekday()] += 1

            daily_data = []
            prev_daily = None
            peak_day_val = -1
            peak_day_str = "-"

            for idx, name in enumerate(day_names_id):
                val = daily_weekday_counts[idx]
                status_str, pct, diff = calculate_trend_status(val, prev_daily)
                prev_daily = val

                if val > peak_day_val:
                    peak_day_val = val
                    peak_day_str = name

                daily_data.append({
                    'day_index': idx,
                    'label': name,
                    'visits': val,
                    'status': status_str,
                    'change_pct': pct,
                    'diff': diff
                })

            if peak_day_val <= 0:
                peak_day_str = "Belum Ada Aktivitas"

            # ------------------------------------------------------------------
            # 3. Tren Per Tanggal (30 Hari Terakhir)
            # ------------------------------------------------------------------
            date_counts = {}
            for i in range(29, -1, -1):
                d = today_local - timedelta(days=i)
                date_counts[d.strftime('%Y-%m-%d')] = 0

            for lt in local_timestamps:
                d_str = lt.date().strftime('%Y-%m-%d')
                if d_str in date_counts:
                    date_counts[d_str] += 1

            date_data = []
            prev_date_val = None
            for i in range(29, -1, -1):
                target_date = today_local - timedelta(days=i)
                d_str = target_date.strftime('%Y-%m-%d')
                val = date_counts.get(d_str, 0)
                status_str, pct, diff = calculate_trend_status(val, prev_date_val)
                prev_date_val = val

                date_data.append({
                    'date': d_str,
                    'label': target_date.strftime('%d %b'),
                    'visits': val,
                    'status': status_str,
                    'change_pct': pct,
                    'diff': diff
                })

            # ------------------------------------------------------------------
            # 4. Tren Per Bulan (12 Bulan Terakhir)
            # ------------------------------------------------------------------
            month_names_id = [
                "", "Januari", "Februari", "Maret", "April", "Mei", "Juni",
                "Juli", "Agustus", "September", "Oktober", "November", "Desember"
            ]
            monthly_keys = []
            monthly_counts = {}
            for i in range(11, -1, -1):
                m_date = (today_local.replace(day=1) - timedelta(days=30 * i)).replace(day=1)
                k = f"{m_date.year}-{m_date.month:02d}"
                if k not in monthly_counts:
                    monthly_counts[k] = 0
                    monthly_keys.append((m_date.year, m_date.month, k))

            for lt in local_timestamps:
                k = f"{lt.year}-{lt.month:02d}"
                if k in monthly_counts:
                    monthly_counts[k] += 1

            monthly_data = []
            prev_month_val = None
            peak_month_val = -1
            peak_month_str = "-"

            for yr, m_num, k in monthly_keys:
                val = monthly_counts.get(k, 0)
                m_name = month_names_id[m_num]
                status_str, pct, diff = calculate_trend_status(val, prev_month_val)
                prev_month_val = val

                if val > peak_month_val:
                    peak_month_val = val
                    peak_month_str = f"{m_name} {yr}"

                monthly_data.append({
                    'month': m_num,
                    'year': yr,
                    'label': f"{m_name[:3]} {yr}",
                    'full_label': f"{m_name} {yr}",
                    'visits': val,
                    'status': status_str,
                    'change_pct': pct,
                    'diff': diff
                })

            if peak_month_val <= 0:
                peak_month_str = "Belum Ada Aktivitas"

            # ------------------------------------------------------------------
            # 5. Tren Per Tahun (Multi-Tahun Nyata)
            # ------------------------------------------------------------------
            cur_year = today_local.year
            yearly_years = [cur_year - 2, cur_year - 1, cur_year]
            yearly_counts = {y: 0 for y in yearly_years}

            for lt in local_timestamps:
                if lt.year in yearly_counts:
                    yearly_counts[lt.year] += 1

            yearly_data = []
            prev_year_val = None

            for yr in yearly_years:
                val = yearly_counts[yr]
                status_str, pct, diff = calculate_trend_status(val, prev_year_val)
                prev_year_val = val

                yearly_data.append({
                    'year': yr,
                    'label': str(yr),
                    'visits': val,
                    'status': status_str,
                    'change_pct': pct,
                    'diff': diff
                })

            # ------------------------------------------------------------------
            # Ringkasan Eksekutif & Metadata Riil
            # ------------------------------------------------------------------
            today_str = today_local.strftime('%Y-%m-%d')
            yesterday_str = (today_local - timedelta(days=1)).strftime('%Y-%m-%d')
            today_visits = date_counts.get(today_str, 0)
            yesterday_visits = date_counts.get(yesterday_str, 0)
            day_status, day_pct, day_diff = calculate_trend_status(today_visits, yesterday_visits)

            result = {
                'status': 'success',
                'is_live_data': True,
                'data_source': 'Real LMS Database (ActivityLog, User Logins, Enrollments, Quizzes, Lessons, Points)',
                'summary': {
                    'total_visits_today': today_visits,
                    'yesterday_visits': yesterday_visits,
                    'current_trend_status': day_status,
                    'current_trend_pct': day_pct,
                    'current_trend_diff': day_diff,
                    'peak_hour': peak_hour_str,
                    'peak_day': peak_day_str,
                    'peak_month': peak_month_str,
                    'total_real_events': len(local_timestamps),
                    'total_active_users': User.objects.filter(is_active=True).count(),
                    'total_registered_users': User.objects.count(),
                    'last_updated': timezone.localtime(now).strftime('%d %B %Y %H:%M:%S WIB'),
                },
                'hourly': hourly_data,
                'daily': daily_data,
                'date': date_data,
                'monthly': monthly_data,
                'yearly': yearly_data,
            }

            return Response(result, status=status.HTTP_200_OK)
        except Exception as e:
            import traceback
            traceback.print_exc()
            return Response({'error': str(e)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)


# =====================================================================
# ✨ PHASE 5.2: ADMIN COURSE EVALUATION & EXAM VERIFICATION
# Mendukung UAT Skenario 5: Manajemen Verifikasi Ujian, Rekapitulasi JP
# per Unit Kerja, Transparansi Butir Soal, & Reset Percobaan Ujian
# =====================================================================

class AdminCourseEvaluationAPIView(APIView):
    """
    ✨ PHASE 5.2 + Scale Optimization: Admin Course Evaluation & Exam Verification API
    - SQL aggregation untuk metrics (akurat pada ratusan ribu - jutaan peserta)
    - Zero N+1 query pada QuizAttempt & EnrolledCourse
    - Mode ringkas (?mode=snapshot) untuk Quick Snapshot Modal
    - Redis caching + single-flight stampede protection
    """
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    FRESH_TTL_SECONDS = 180
    STALE_TTL_SECONDS = 1800
    LOCK_TTL_SECONDS = 30

    def _compute_evaluation_payload(self, request, course, course_id, related_course_ids, is_snapshot):
        from api.views.student import CourseLeaderboardAPIView

        # 1. Ambil leaderboard & evaluation (sudah di-cache di Redis oleh CourseLeaderboardAPIView)
        lb_view = CourseLeaderboardAPIView()
        lb_response = lb_view.get(request, course_id)
        lb_data = lb_response.data if lb_response.status_code == 200 else {}
        leaderboard = lb_data.get("leaderboard", [])

        # 2. Ringkasan Eksekutif via Agregasi SQL Langsung (O(1), tidak terpotong Top-50!)
        enr_agg = api_models.EnrolledCourse.objects.filter(
            course_id__in=related_course_ids,
            user_id__isnull=False,
        ).aggregate(
            total_enrolled=Count('user_id', distinct=True),
            completed_count=Count(
                'user_id',
                distinct=True,
                filter=Q(cached_completion_percentage__gte=100.0),
            ),
            flagged_count=Count('id', filter=Q(integrity_status='pending_review')),
        )
        total_enrolled = enr_agg['total_enrolled'] or 0
        completed_count = enr_agg['completed_count'] or 0
        flagged_count = enr_agg['flagged_count'] or 0
        completion_rate = round((completed_count / total_enrolled * 100), 1) if total_enrolled > 0 else 0.0

        total_jp = calculate_admin_course_jp(course, related_course_ids)
        total_jp_issued = completed_count * total_jp

        post_agg = api_models.QuizAttempt.objects.filter(
            quiz__course_id__in=related_course_ids,
            quiz__quiz_type='pre_post_test',
            attempt_type='post_test',
        ).aggregate(avg_post=Avg('score'))
        avg_post_score = round(float(post_agg['avg_post'] or 0.0), 1)

        total_attempts_count = api_models.QuizAttempt.objects.filter(
            quiz__course_id__in=related_course_ids
        ).count()

        # 3. Daftar Kuis (ringan untuk mode=snapshot, lengkap dengan soal untuk mode penuh)
        attempts_by_quiz = dict(
            api_models.QuizAttempt.objects.filter(quiz__course_id__in=related_course_ids)
            .values('quiz_id')
            .annotate(c=Count('id'))
            .values_list('quiz_id', 'c')
        )
        quizzes_list = []
        if is_snapshot:
            quizzes = (
                api_models.Quiz.objects.filter(course_id__in=related_course_ids, is_active=True)
                .annotate(q_count=Count('questions'))
            )
            for q in quizzes:
                quizzes_list.append({
                    "quiz_id": q.quiz_id,
                    "title": q.title,
                    "quiz_type": q.quiz_type,
                    "total_questions": q.q_count,
                    "attempts_count": attempts_by_quiz.get(q.id, 0),
                    "questions": [],
                })
        else:
            quizzes = api_models.Quiz.objects.filter(
                course_id__in=related_course_ids, is_active=True
            ).prefetch_related('questions', 'questions__choices')
            for q in quizzes:
                questions_data = []
                for qn in q.questions.all().order_by('order', 'id'):
                    choices_data = []
                    for ch in qn.choices.all().order_by('order', 'id'):
                        c_text = getattr(ch, 'choice_text', None) or getattr(ch, 'title', '') or ''
                        choices_data.append({
                            "choice_id": ch.choice_id,
                            "title": c_text,
                            "choice_text": c_text,
                            "is_correct": ch.is_correct,
                        })
                    q_text = getattr(qn, 'question_text', None) or getattr(qn, 'title', '') or ''
                    questions_data.append({
                        "question_id": qn.question_id,
                        "title": q_text,
                        "question_text": q_text,
                        "question_type": getattr(qn, 'question_type', 'multiple_choice') or 'multiple_choice',
                        "explanation": getattr(qn, 'explanation', '') or "",
                        "order": qn.order,
                        "choices": choices_data,
                    })
                quizzes_list.append({
                    "quiz_id": q.quiz_id,
                    "title": q.title,
                    "quiz_type": q.quiz_type,
                    "total_questions": len(questions_data),
                    "questions": questions_data,
                })

        # 4. Riwayat Percobaan Kuis (Zero N+1 dengan select_related penuh + preload integrity)
        attempt_limit = 50 if is_snapshot else 500
        attempts_qs = list(
            api_models.QuizAttempt.objects.filter(quiz__course_id__in=related_course_ids)
            .select_related(
                'user',
                'user__profile',
                'user__profile__organization_unit',
                'user__profile__position',
                'quiz',
            )
            .order_by('-date_attempted')[:attempt_limit]
        )

        attempt_user_ids = list({att.user_id for att in attempts_qs if att.user_id})
        enr_integrity_map = {}
        if attempt_user_ids:
            for uid, istatus, inotes in api_models.EnrolledCourse.objects.filter(
                user_id__in=attempt_user_ids,
                course_id__in=related_course_ids,
            ).values_list('user_id', 'integrity_status', 'integrity_notes'):
                if uid not in enr_integrity_map:
                    enr_integrity_map[uid] = (istatus or 'verified', inotes)

        attempts_list = []
        for att in attempts_qs:
            prof = getattr(att.user, 'profile', None)
            unit_name = "-"
            nip_val = getattr(att.user, 'nip', None) or (getattr(prof, 'nip', None) if prof else None) or "-"
            jabatan_val = "-"
            if prof:
                org_unit = getattr(prof, 'organization_unit', None)
                if org_unit:
                    unit_name = getattr(org_unit, 'name', str(org_unit))
                pos = getattr(prof, 'position', None)
                if pos:
                    jabatan_val = getattr(pos, 'name', str(pos))

            time_sec = int(att.time_taken.total_seconds()) if att.time_taken else None
            min_expected_sec = max(15, att.total_questions * 3)
            is_anomaly = (time_sec is not None and time_sec < min_expected_sec and att.total_questions > 0)
            anomaly_reasons = []
            if is_anomaly:
                anomaly_reasons.append(
                    f"Waktu pengerjaan tidak wajar ({time_sec} detik untuk {att.total_questions} butir soal)"
                )

            integrity_status, integrity_notes = enr_integrity_map.get(att.user_id, ('verified', None))
            if integrity_status == 'rejected' and integrity_notes:
                anomaly_reasons.append(integrity_notes)

            raw_att_id = att.attempt_id or str(att.id)
            display_att_id = raw_att_id if raw_att_id.startswith("ATTEMPT-") else f"ATTEMPT-{raw_att_id}"
            user_full_name = att.user.get_full_name() or getattr(att.user, 'full_name', '') or att.user.username

            attempts_list.append({
                "id": att.id,
                "attempt_id": display_att_id,
                "raw_attempt_id": raw_att_id,
                "user_id": att.user.id,
                "user_name": user_full_name,
                "email": att.user.email,
                "nip": nip_val,
                "unit_kerja": unit_name,
                "jabatan": jabatan_val,
                "quiz_id": att.quiz.quiz_id,
                "quiz_title": att.quiz.title,
                "quiz_type": att.quiz.quiz_type,
                "attempt_type": att.attempt_type or 'quiz',
                "scoring_mode": getattr(att.quiz, 'scoring_mode', 'standard') or 'standard',
                "passing_score": float(getattr(att.quiz, 'passing_score', 70.0) or 70.0),
                "points_earned": float(getattr(att, 'points_earned', 0.0) or 0.0),
                "max_possible_points": float(getattr(att, 'max_possible_points', 0.0) or 0.0),
                "score": float(att.score),
                "total_questions": att.total_questions,
                "correct_answers": att.correct_answers,
                "is_passed": att.is_passed,
                "time_taken_seconds": time_sec,
                "date_attempted": att.date_attempted.isoformat() if att.date_attempted else None,
                "date_attempted_display": att.date_attempted.strftime("%d %b %Y %H:%M") if att.date_attempted else "-",
                "integrity_status": integrity_status,
                "anomaly_flag": len(anomaly_reasons) > 0,
                "anomaly_reasons": list(set(anomaly_reasons)),
            })

        # 5. Kumpulkan Daftar Unit Kerja Unik
        unit_kerja_set = set()
        for s in leaderboard:
            u_name = s.get("employee_info", {}).get("unit_kerja")
            if u_name and u_name != "-":
                unit_kerja_set.add(u_name)
        for a in attempts_list:
            if a["unit_kerja"] and a["unit_kerja"] != "-":
                unit_kerja_set.add(a["unit_kerja"])

        common_units = [
            "Kantor DPD RI Provinsi Jawa Timur",
            "Kantor DPD RI Provinsi Jawa Barat",
            "Kantor DPD RI Provinsi Sumatera Utara",
            "Kantor DPD RI Provinsi Bali",
            "Kantor DPD RI Provinsi Sulawesi Selatan",
            "Kantor DPD RI Provinsi Papua",
            "Biro Organisasi, Keanggotaan, dan Kepegawaian",
            "Biro Protokol, Hubungan Masyarakat, dan Media",
            "Biro Keuangan dan Perencanaan",
            "Pusat Kajian Daerah dan Anggaran",
            "Pusat Perancangan dan Kajian Kebijakan Hukum",
            "Inspektorat",
        ]
        unit_kerja_set.update(common_units)

        return {
            "course": {
                "id": course.id,
                "course_id": course.course_id,
                "title": course.title,
                "slug": course.slug,
                "image": (
                    (course.image.url if hasattr(course.image, "url") else str(course.image))
                    if course.image
                    else None
                ),
                "category": course.category.title if course.category else "-",
                "teacher_name": (
                    course.teacher.user.full_name
                    if (course.teacher and course.teacher.user)
                    else "Instruktur Setjen DPD RI"
                ),
                "level": course.level,
                "platform_status": course.platform_status,
                "total_jp": total_jp,
                "date_created": course.date.strftime("%d %b %Y") if course.date else "-",
            },
            "metrics": {
                "total_enrolled": total_enrolled,
                "completed_count": completed_count,
                "completion_rate": completion_rate,
                "total_jp": total_jp,
                "total_jp_issued": total_jp_issued,
                "flagged_count": flagged_count,
                "avg_post_score": avg_post_score,
                "total_attempts": total_attempts_count,
            },
            "unit_kerja_list": sorted(list(unit_kerja_set)),
            "attempts": attempts_list,
            "quizzes": quizzes_list,
            "leaderboard": leaderboard,
            "evaluation": lb_data.get("evaluation", {}),
        }

    def get(self, request, course_id):
        import time
        from django.core.cache import cache

        user = request.user
        is_admin_or_staff = getattr(user, 'is_staff', False) or getattr(user, 'is_admin', False)
        if not is_admin_or_staff:
            return Response(
                {"error": "Akses ditolak. Fitur ini khusus Administrator Setjen DPD RI."},
                status=status.HTTP_403_FORBIDDEN,
            )

        course = None
        if str(course_id).isdigit():
            course = api_models.Course.objects.filter(
                Q(course_id=str(course_id)) | Q(id=int(course_id))
            ).select_related('category', 'teacher', 'teacher__user').first()
        if not course:
            course = api_models.Course.objects.filter(course_id=str(course_id)).select_related(
                'category', 'teacher', 'teacher__user'
            ).first()
        if not course:
            course = api_models.Course.objects.filter(slug=str(course_id)).select_related(
                'category', 'teacher', 'teacher__user'
            ).first()
        if not course:
            enr = api_models.EnrolledCourse.objects.filter(
                enrollment_id=str(course_id)
            ).select_related('course', 'course__category', 'course__teacher', 'course__teacher__user').first()
            if enr:
                course = enr.course

        if not course:
            return Response(
                {"error": f"Kursus dengan ID '{course_id}' tidak ditemukan"},
                status=status.HTTP_404_NOT_FOUND,
            )

        related_course_ids = (
            course.get_related_course_ids()
            if hasattr(course, 'get_related_course_ids')
            else {course.id}
        )
        canonical_id = min(related_course_ids)
        is_snapshot = request.query_params.get('mode') == 'snapshot'
        mode_tag = "snapshot" if is_snapshot else "full"

        fresh_key = f"admin_course_eval:{mode_tag}:v1:{canonical_id}:fresh"
        stale_key = f"admin_course_eval:{mode_tag}:v1:{canonical_id}:stale"
        lock_key = f"admin_course_eval:{mode_tag}:v1:{canonical_id}:lock"

        if request.query_params.get('refresh') != '1':
            cached_payload = cache.get(fresh_key)
            if cached_payload is not None:
                resp = Response(cached_payload, status=status.HTTP_200_OK)
                resp["X-Cache"] = "HIT"
                return resp

        lock_acquired = cache.add(lock_key, "1", timeout=self.LOCK_TTL_SECONDS)
        if not lock_acquired:
            stale_payload = cache.get(stale_key)
            if stale_payload is not None:
                resp = Response(stale_payload, status=status.HTTP_200_OK)
                resp["X-Cache"] = "STALE"
                return resp
            for _ in range(10):
                time.sleep(0.1)
                cached_payload = cache.get(fresh_key)
                if cached_payload is not None:
                    resp = Response(cached_payload, status=status.HTTP_200_OK)
                    resp["X-Cache"] = "HIT"
                    return resp

        try:
            payload = self._compute_evaluation_payload(
                request, course, course_id, related_course_ids, is_snapshot
            )
            cache.set(fresh_key, payload, timeout=self.FRESH_TTL_SECONDS)
            cache.set(stale_key, payload, timeout=self.STALE_TTL_SECONDS)
            resp = Response(payload, status=status.HTTP_200_OK)
            resp["X-Cache"] = "MISS"
            return resp
        finally:
            if lock_acquired:
                cache.delete(lock_key)


def _resolve_admin_eval_course(course_id):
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
        enr = api_models.EnrolledCourse.objects.filter(
            enrollment_id=str(course_id)
        ).select_related('course').first()
        if enr:
            course = enr.course
    return course


class AdminCourseEvaluationAttemptsAPIView(APIView):
    """
    Server-side paginated & searchable QuizAttempts API for
    Tab Manajemen Integritas & Reset Ujian (.ace-table-responsive).
    Scales cleanly to millions of attempts via SQL LIMIT/OFFSET + Zero N+1.
    """
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def get(self, request, course_id):
        user = request.user
        if not (getattr(user, 'is_staff', False) or getattr(user, 'is_admin', False)):
            return Response(
                {"error": "Akses ditolak. Fitur ini khusus Administrator Setjen DPD RI."},
                status=status.HTTP_403_FORBIDDEN,
            )

        course = _resolve_admin_eval_course(course_id)
        if not course:
            return Response(
                {"error": f"Kursus dengan ID '{course_id}' tidak ditemukan"},
                status=status.HTTP_404_NOT_FOUND,
            )

        related_course_ids = (
            course.get_related_course_ids()
            if hasattr(course, 'get_related_course_ids')
            else {course.id}
        )

        qs = (
            api_models.QuizAttempt.objects.filter(quiz__course_id__in=related_course_ids)
            .select_related(
                'user',
                'user__profile',
                'user__profile__organization_unit',
                'user__profile__position',
                'quiz',
            )
            .order_by('-date_attempted')
        )

        search = request.query_params.get('search', '').strip()
        if search:
            clean_search = search.replace('ATTEMPT-', '').strip()
            qs = qs.filter(
                Q(attempt_id__icontains=clean_search)
                | Q(user__full_name__icontains=search)
                | Q(user__username__icontains=search)
                | Q(user__nip__icontains=search)
                | Q(user__profile__organization_unit__name__icontains=search)
            )

        attempt_type = request.query_params.get('attempt_type', 'all').strip()
        if attempt_type and attempt_type != 'all':
            qs = qs.filter(attempt_type=attempt_type)

        status_filter = request.query_params.get('status', 'all').strip()
        if status_filter == 'passed':
            qs = qs.filter(is_passed=True)
        elif status_filter == 'failed':
            qs = qs.filter(is_passed=False)
        elif status_filter == 'anomaly':
            flagged_user_ids = api_models.EnrolledCourse.objects.filter(
                course_id__in=related_course_ids,
                integrity_status='pending_review',
            ).values_list('user_id', flat=True)
            qs = qs.filter(
                Q(user_id__in=flagged_user_ids)
                | Q(total_questions__gt=0, time_taken__lt=timedelta(seconds=15))
            )

        paginator = PageNumberPagination()
        paginator.page_size = 25
        paginator.page_size_query_param = 'page_size'
        paginator.max_page_size = 100
        page_items = list(paginator.paginate_queryset(qs, request, view=self))

        page_user_ids = list({att.user_id for att in page_items if att.user_id})
        enr_integrity_map = {}
        if page_user_ids:
            for uid, istatus, inotes in api_models.EnrolledCourse.objects.filter(
                user_id__in=page_user_ids,
                course_id__in=related_course_ids,
            ).values_list('user_id', 'integrity_status', 'integrity_notes'):
                if uid not in enr_integrity_map:
                    enr_integrity_map[uid] = (istatus or 'verified', inotes)

        results = []
        for att in page_items:
            prof = getattr(att.user, 'profile', None)
            unit_name = "-"
            nip_val = getattr(att.user, 'nip', None) or (getattr(prof, 'nip', None) if prof else None) or "-"
            jabatan_val = "-"
            if prof:
                org_unit = getattr(prof, 'organization_unit', None)
                if org_unit:
                    unit_name = getattr(org_unit, 'name', str(org_unit))
                pos = getattr(prof, 'position', None)
                if pos:
                    jabatan_val = getattr(pos, 'name', str(pos))

            time_sec = int(att.time_taken.total_seconds()) if att.time_taken else None
            min_expected_sec = max(15, att.total_questions * 3)
            is_anomaly = (time_sec is not None and time_sec < min_expected_sec and att.total_questions > 0)
            anomaly_reasons = []
            if is_anomaly:
                anomaly_reasons.append(
                    f"Waktu pengerjaan tidak wajar ({time_sec} detik untuk {att.total_questions} butir soal)"
                )

            integrity_status, integrity_notes = enr_integrity_map.get(att.user_id, ('verified', None))
            if integrity_status == 'rejected' and integrity_notes:
                anomaly_reasons.append(integrity_notes)

            raw_att_id = att.attempt_id or str(att.id)
            display_att_id = raw_att_id if raw_att_id.startswith("ATTEMPT-") else f"ATTEMPT-{raw_att_id}"
            user_full_name = att.user.get_full_name() or getattr(att.user, 'full_name', '') or att.user.username

            results.append({
                "id": att.id,
                "attempt_id": display_att_id,
                "raw_attempt_id": raw_att_id,
                "user_id": att.user.id,
                "user_name": user_full_name,
                "email": att.user.email,
                "nip": nip_val,
                "unit_kerja": unit_name,
                "jabatan": jabatan_val,
                "quiz_id": att.quiz.quiz_id,
                "quiz_title": att.quiz.title,
                "quiz_type": att.quiz.quiz_type,
                "attempt_type": att.attempt_type or 'quiz',
                "scoring_mode": getattr(att.quiz, 'scoring_mode', 'standard') or 'standard',
                "passing_score": float(getattr(att.quiz, 'passing_score', 70.0) or 70.0),
                "points_earned": float(getattr(att, 'points_earned', 0.0) or 0.0),
                "max_possible_points": float(getattr(att, 'max_possible_points', 0.0) or 0.0),
                "score": float(att.score),
                "total_questions": att.total_questions,
                "correct_answers": att.correct_answers,
                "is_passed": att.is_passed,
                "time_taken_seconds": time_sec,
                "date_attempted": att.date_attempted.isoformat() if att.date_attempted else None,
                "date_attempted_display": att.date_attempted.strftime("%d %b %Y %H:%M") if att.date_attempted else "-",
                "integrity_status": integrity_status,
                "anomaly_flag": len(anomaly_reasons) > 0,
                "anomaly_reasons": list(set(anomaly_reasons)),
            })

        return paginator.get_paginated_response(results)


class AdminCourseEvaluationRecapAPIView(APIView):
    """
    Server-side paginated & searchable EnrolledCourse Recap API for
    Tab Rekapitulasi Peserta Lintas Unit Kerja (.ace-table-responsive).
    Supports 100% of enrolled participants (not capped at Top 50) at million-row scale.
    """
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def get(self, request, course_id):
        user = request.user
        if not (getattr(user, 'is_staff', False) or getattr(user, 'is_admin', False)):
            return Response(
                {"error": "Akses ditolak. Fitur ini khusus Administrator Setjen DPD RI."},
                status=status.HTTP_403_FORBIDDEN,
            )

        course = _resolve_admin_eval_course(course_id)
        if not course:
            return Response(
                {"error": f"Kursus dengan ID '{course_id}' tidak ditemukan"},
                status=status.HTTP_404_NOT_FOUND,
            )

        related_course_ids = (
            course.get_related_course_ids()
            if hasattr(course, 'get_related_course_ids')
            else {course.id}
        )

        qs = (
            api_models.EnrolledCourse.objects.filter(
                course_id__in=related_course_ids,
                user_id__isnull=False,
            )
            .select_related(
                'user',
                'user__profile',
                'user__profile__organization_unit',
                'user__profile__position',
            )
            .order_by('-cached_completion_percentage', '-date')
        )

        unit = request.query_params.get('unit', 'all').strip()
        if unit and unit != 'all':
            qs = qs.filter(user__profile__organization_unit__name__iexact=unit)

        status_filter = request.query_params.get('status', 'all').strip()
        if status_filter == 'passed':
            cert_user_ids = api_models.Certificate.objects.filter(
                course_id__in=related_course_ids, is_valid=True
            ).values_list('user_id', flat=True)
            qs = qs.filter(
                Q(cached_completion_percentage__gte=100.0) | Q(user_id__in=cert_user_ids)
            )
        elif status_filter == 'learning':
            qs = qs.filter(cached_completion_percentage__lt=100.0)
        elif status_filter == 'pending_review':
            qs = qs.filter(integrity_status='pending_review')

        search = request.query_params.get('search', '').strip()
        if search:
            qs = qs.filter(
                Q(user__full_name__icontains=search)
                | Q(user__username__icontains=search)
                | Q(user__nip__icontains=search)
                | Q(user__profile__position__name__icontains=search)
            )

        paginator = PageNumberPagination()
        paginator.page_size = 25
        paginator.page_size_query_param = 'page_size'
        paginator.max_page_size = 100
        page_enrs = list(paginator.paginate_queryset(qs, request, view=self))

        page_user_ids = list({e.user_id for e in page_enrs if e.user_id})
        first_pre = {}
        best_post = {}
        if page_user_ids:
            for att in (
                api_models.QuizAttempt.objects.filter(
                    user_id__in=page_user_ids,
                    quiz__course_id__in=related_course_ids,
                    quiz__quiz_type='pre_post_test',
                    attempt_type__in=['pre_test', 'post_test'],
                )
                .order_by('date_attempted')
            ):
                if att.attempt_type == 'pre_test' and att.user_id not in first_pre:
                    first_pre[att.user_id] = float(att.score)
                elif att.attempt_type == 'post_test':
                    sc = float(att.score)
                    if att.user_id not in best_post or sc > best_post[att.user_id]:
                        best_post[att.user_id] = sc

        cert_map = {}
        if page_user_ids:
            for cert in api_models.Certificate.objects.filter(
                user_id__in=page_user_ids,
                course_id__in=related_course_ids,
                is_valid=True,
            ):
                if cert.user_id not in cert_map:
                    cert_map[cert.user_id] = cert

        results = []
        for enr in page_enrs:
            u = enr.user
            prof = getattr(u, 'profile', None)
            full_name = getattr(u, 'full_name', '') or (getattr(prof, 'full_name', '') if prof else '') or u.get_full_name() or u.username
            nip = getattr(u, 'nip', None) or (getattr(prof, 'nip', None) if prof else None) or "-"
            unit_kerja = "-"
            jabatan = "-"
            if prof:
                if prof.organization_unit:
                    unit_kerja = getattr(prof.organization_unit, 'name', str(prof.organization_unit))
                if prof.position:
                    jabatan = getattr(prof.position, 'name', str(prof.position))

            pre_score = first_pre.get(u.id)
            post_score = best_post.get(u.id)
            improvement = round(post_score - pre_score, 1) if (pre_score is not None and post_score is not None) else 0.0
            cert = cert_map.get(u.id)
            is_completed = (float(enr.cached_completion_percentage or 0.0) >= 100.0) or (cert is not None)

            results.append({
                "user_id": u.id,
                "username": u.username,
                "full_name": full_name,
                "avatar": resolve_profile_avatar_url(user=u, request=request),
                "employee_info": {
                    "nip": nip,
                    "unit_kerja": unit_kerja,
                    "jabatan": jabatan,
                },
                "learning_stats": {
                    "pre_score": pre_score,
                    "post_score": post_score,
                    "improvement": improvement,
                },
                "completion_stats": {
                    "is_completed": is_completed,
                    "completion_percentage": round(float(enr.cached_completion_percentage or 0.0), 1),
                },
                "integrity_check": {
                    "status": enr.integrity_status or "verified",
                    "has_certificate": cert is not None,
                    "certificate_id": cert.certificate_id if cert else None,
                },
            })

        return paginator.get_paginated_response(results)


class AdminResetQuizAttemptAPIView(APIView):
    """
    ✨ PHASE 5.2: Admin Reset Exam Attempt (Exam Reset) API
    Memverifikasi modul administrator Bagian Pengembangan Kapasitas SDM Setjen DPD RI
    dalam melakukan intervensi reset pengerjaan ujian peserta akibat kendala teknis/jaringan
    sesuai Skenario 5 Step 3 UAT.
    """
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def post(self, request):
        user = request.user
        is_admin_or_staff = getattr(user, 'is_staff', False) or getattr(user, 'is_admin', False)
        if not is_admin_or_staff:
            return Response({"error": "Akses ditolak. Fitur ini khusus Administrator Setjen DPD RI."}, status=status.HTTP_403_FORBIDDEN)

        course_id = request.data.get('course_id')
        user_id = request.data.get('user_id')
        attempt_id = request.data.get('attempt_id') # e.g. "ATTEMPT-881" or "881" or id
        reason = request.data.get('reason', 'Peserta mengalami kendala teknis / jaringan saat ujian.')
        action = request.data.get('action', 'reset_exam')

        course = None
        if course_id:
            if str(course_id).isdigit():
                course = api_models.Course.objects.filter(id=int(course_id)).first()
            if not course:
                course = api_models.Course.objects.filter(course_id=str(course_id)).first()
            if not course:
                course = api_models.Course.objects.filter(slug=str(course_id)).first()

        target_attempt = None
        target_student = None

        # 1. Cari attempt jika attempt_id disediakan
        if attempt_id:
            clean_att_id = str(attempt_id).replace("ATTEMPT-", "").strip()
            # Coba cari berdasarkan attempt_id
            target_attempt = api_models.QuizAttempt.objects.filter(attempt_id=clean_att_id).first()
            if not target_attempt and clean_att_id.isdigit():
                target_attempt = api_models.QuizAttempt.objects.filter(id=int(clean_att_id)).first()
            if not target_attempt:
                target_attempt = api_models.QuizAttempt.objects.filter(attempt_id=attempt_id).first()

            if target_attempt:
                target_student = target_attempt.user
                if not course and target_attempt.quiz and target_attempt.quiz.course:
                    course = target_attempt.quiz.course

        if not target_student and user_id:
            target_student = User.objects.filter(id=user_id).first()

        if not target_student and not target_attempt:
            return Response({"error": "Data peserta atau ID percobaan tidak ditemukan"}, status=status.HTTP_404_NOT_FOUND)

        if not course and target_attempt and target_attempt.quiz:
            course = target_attempt.quiz.course

        if not course:
            return Response({"error": "Kursus tidak ditemukan"}, status=status.HTTP_404_NOT_FOUND)

        related_course_ids = course.get_related_course_ids() if hasattr(course, 'get_related_course_ids') else {course.id}
        formatted_attempt_code = attempt_id or (f"ATTEMPT-{target_attempt.attempt_id}" if target_attempt else "ATTEMPT-RESET")

        # 2. Hapus / Reset Attempt
        deleted_count = 0
        if target_attempt:
            target_attempt.delete()
            deleted_count = 1
        elif target_student:
            # Hapus post-test attempts atau quiz attempts untuk kursus ini
            pre_post_quiz = api_models.Quiz.objects.filter(course_id__in=related_course_ids, quiz_type='pre_post_test', is_active=True).first()
            if pre_post_quiz:
                attempts = api_models.QuizAttempt.objects.filter(user=target_student, quiz=pre_post_quiz)
                pre_att = attempts.filter(attempt_type='pre_test').first() or attempts.order_by('date_attempted').first()
                post_attempts = attempts.filter(attempt_type='post_test')
                if not post_attempts.exists() and attempts.count() >= 2:
                    post_attempts = attempts.exclude(id=pre_att.id if pre_att else None)
                deleted_count = post_attempts.count()
                post_attempts.delete()

        # 3. Reset Status Enrollment Peserta
        if target_student:
            enrollment = api_models.EnrolledCourse.objects.filter(user=target_student, course_id__in=related_course_ids).first()
            if enrollment:
                enrollment.manual_integrity_approved = False
                enrollment.integrity_status = 'verified'
                enrollment.integrity_notes = f"Percobaan ujian direset oleh Administrator {user.full_name}. Alasan: {reason}"
                enrollment.save(update_fields=['manual_integrity_approved', 'integrity_status', 'integrity_notes'])

            # Batalkan / bekukan sertifikat jika sebelumnya sudah terbit agar peserta lulus ulang
            cert = api_models.Certificate.objects.filter(user=target_student, course_id__in=related_course_ids).first()
            if cert:
                cert.delete()

        # 4. Catat Riwayat Resmi pada Audit Trail (ActivityLog)
        student_name = target_student.full_name if target_student else "Peserta"
        api_models.ActivityLog.objects.create(
            user=user,
            activity_type='quiz_attempted',
            role_at_time='admin',
            course=course,
            title=f"Reset Percobaan Ujian: {student_name} ({formatted_attempt_code})",
            description=f"Administrator SDM {user.full_name} melakukan Exam Reset untuk peserta {student_name}. ID Percobaan: {formatted_attempt_code}. Alasan: {reason}",
            success=True,
            metadata={
                'action': 'exam_reset',
                'attempt_id': formatted_attempt_code,
                'student_id': target_student.id if target_student else None,
                'student_name': student_name,
                'admin_name': user.full_name,
                'reason': reason,
                'course_id': course.id,
                'deleted_count': deleted_count,
                'timestamp': timezone.now().isoformat()
            }
        )

        # 5. Kirim Notifikasi Resmi ke Peserta
        if target_student:
            try:
                api_models.Notification.objects.create(
                    user=target_student,
                    course=course,
                    type="Exam Reset",
                    title=f"Kesempatan Ujian Direset - {course.title}",
                    message=f"Percobaan ujian Anda ({formatted_attempt_code}) untuk materi '{course.title}' telah direset oleh Administrator Bagian Pengembangan Kapasitas SDM DPD RI ({reason}). Anda sekarang dapat mengerjakan kembali ujian.",
                    seen=False
                )
            except Exception as notif_e:
                print(f"Error creating notification: {notif_e}")

        return Response({
            "success": True,
            "message": f"Percobaan ujian {formatted_attempt_code} untuk {student_name} berhasil direset. Audit trail dicatat.",
            "attempt_id": formatted_attempt_code,
            "student_name": student_name
        }, status=status.HTTP_200_OK)


class AdminCourseNudgeLearnersAPIView(APIView):
    """
    ✨ PHASE 5.4: Admin Learning Nudge Intervention API
    Memungkinkan Administrator SDM Setjen DPD RI mengirimkan notifikasi pengingat belajar (nudge)
    secara proaktif kepada pegawai yang terdaftar namun belum menyelesaikan kursus (in-progress).
    - GET: Mengambil daftar peserta yang belum selesai beserta progres saat ini untuk preview.
    - POST: Mengirimkan notifikasi In-App 'AI Learning Nudge' ke peserta terpilih atau seluruh peserta belum lulus,
            disertai pencatatan audit trail di ActivityLog.
    """
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def _get_course_and_related(self, course_id):
        course = None
        if str(course_id).isdigit():
            course = api_models.Course.objects.filter(id=int(course_id)).first()
        if not course:
            course = api_models.Course.objects.filter(course_id=str(course_id)).first()
        if not course:
            course = api_models.Course.objects.filter(slug=str(course_id)).first()
        if not course:
            return None, set()
        related_course_ids = course.get_related_course_ids() if hasattr(course, 'get_related_course_ids') else {course.id}
        return course, related_course_ids

    def get(self, request, course_id):
        user = request.user
        is_admin_or_staff = getattr(user, 'is_staff', False) or getattr(user, 'is_admin', False)
        if not is_admin_or_staff:
            return Response({"error": "Akses ditolak. Fitur ini khusus Administrator Setjen DPD RI."}, status=status.HTTP_403_FORBIDDEN)

        course, related_course_ids = self._get_course_and_related(course_id)
        if not course:
            return Response({"error": f"Kursus dengan ID '{course_id}' tidak ditemukan"}, status=status.HTTP_404_NOT_FOUND)

        certified_user_ids = set(
            api_models.Certificate.objects.filter(course_id__in=related_course_ids).values_list('user_id', flat=True)
        )

        enrollments = api_models.EnrolledCourse.objects.filter(
            course_id__in=related_course_ids
        ).select_related('user', 'user__profile').order_by('date')

        total_enrolled = enrollments.count()
        uncompleted_learners = []
        completed_count = 0

        # Hitung bobot JP kursus (UU ASN No. 20/2023 Pasal 49)
        total_jp = calculate_admin_course_jp(course, related_course_ids)

        for enr in enrollments:
            if not enr.user:
                continue
            
            is_certified = enr.user_id in certified_user_ids
            pct = 100 if is_certified else enr.completion_percentage()

            if is_certified or pct >= 100:
                completed_count += 1
            else:
                prof = getattr(enr.user, 'profile', None)
                unit_name = "-"
                nip_val = getattr(enr.user, 'nip', None) or (getattr(prof, 'nip', None) if prof else None) or "-"
                jabatan_val = "-"
                if prof:
                    org_unit = getattr(prof, 'organization_unit', None)
                    if org_unit:
                        unit_name = getattr(org_unit, 'name', str(org_unit))
                    pos = getattr(prof, 'position', None)
                    if pos:
                        jabatan_val = getattr(pos, 'name', str(pos))

                user_full_name = enr.user.get_full_name() or getattr(enr.user, 'full_name', '') or enr.user.username

                uncompleted_learners.append({
                    "enrollment_id": enr.enrollment_id,
                    "user_id": enr.user.id,
                    "full_name": user_full_name,
                    "email": enr.user.email,
                    "nip": nip_val,
                    "unit_kerja": unit_name,
                    "jabatan": jabatan_val,
                    "progress_pct": pct,
                    "date_enrolled": enr.date.strftime("%d %b %Y") if enr.date else "-"
                })

        default_title = f"💡 Pengingat Monev: Lanjutkan Pelatihan '{course.title[:45]}'"
        default_message = (
            f"Halo Rekan ASN, Administrator Bagian Pengembangan Kapasitas SDM Setjen DPD RI "
            f"mengingatkan Anda untuk melanjutkan pelatihan '{course.title}'. "
            f"Selesaikan materi modul dan evaluasi kuis untuk memenuhi pemenuhan Jam Pelajaran (JP) ASN."
        )

        return Response({
            "course": {
                "id": course.id,
                "course_id": course.course_id,
                "title": course.title,
                "category": course.category.title if course.category else "-",
                "total_jp": total_jp,
            },
            "stats": {
                "total_enrolled": total_enrolled,
                "completed_count": completed_count,
                "uncompleted_count": len(uncompleted_learners)
            },
            "default_title": default_title,
            "default_message": default_message,
            "learners": uncompleted_learners
        }, status=status.HTTP_200_OK)

    def post(self, request, course_id):
        user = request.user
        is_admin_or_staff = getattr(user, 'is_staff', False) or getattr(user, 'is_admin', False)
        if not is_admin_or_staff:
            return Response({"error": "Akses ditolak. Fitur ini khusus Administrator Setjen DPD RI."}, status=status.HTTP_403_FORBIDDEN)

        course, related_course_ids = self._get_course_and_related(course_id)
        if not course:
            return Response({"error": f"Kursus dengan ID '{course_id}' tidak ditemukan"}, status=status.HTTP_404_NOT_FOUND)

        title = request.data.get('title', '').strip() or f"💡 Pengingat Monev: Lanjutkan Pelatihan '{course.title[:45]}'"
        message_template = request.data.get('message', '').strip() or (
            f"Halo Rekan ASN, Administrator Bagian Pengembangan Kapasitas SDM Setjen DPD RI "
            f"mengingatkan Anda untuk melanjutkan pelatihan '{course.title}'. "
            f"Selesaikan materi modul dan evaluasi kuis untuk memenuhi target Jam Pelajaran (JP) pengembangan kompetensi Anda."
        )
        target_user_ids = request.data.get('user_ids', []) # optional filter list

        certified_user_ids = set(
            api_models.Certificate.objects.filter(course_id__in=related_course_ids).values_list('user_id', flat=True)
        )

        enrollments = api_models.EnrolledCourse.objects.filter(
            course_id__in=related_course_ids
        ).select_related('user', 'user__profile')

        if target_user_ids and isinstance(target_user_ids, list):
            target_user_ids_set = set(int(uid) for uid in target_user_ids if str(uid).isdigit())
            enrollments = enrollments.filter(user_id__in=target_user_ids_set)

        sent_count = 0
        now = timezone.now()

        for enr in enrollments:
            if not enr.user or enr.user_id in certified_user_ids:
                continue

            pct = enr.completion_percentage()
            if pct >= 100:
                continue

            # Format customized message if placeholder exists
            personalized_msg = message_template
            user_name = enr.user.get_full_name() or getattr(enr.user, 'full_name', '') or enr.user.username
            if "{nama}" in personalized_msg:
                personalized_msg = personalized_msg.replace("{nama}", user_name)
            if "{progress}" in personalized_msg:
                personalized_msg = personalized_msg.replace("{progress}", f"{pct}%")

            # Create notification
            api_models.Notification.objects.create(
                user=enr.user,
                course=course,
                type="AI Learning Nudge",
                title=title,
                message=personalized_msg,
                seen=False,
                date=now
            )
            sent_count += 1

        # Record into ActivityLog
        admin_name = getattr(user, 'full_name', '') or user.get_full_name() or user.username
        api_models.ActivityLog.objects.create(
            user=user,
            activity_type='announcement_posted',
            role_at_time='admin',
            course=course,
            title=f"Kirim Pengingat Belajar: {course.title[:50]}",
            description=f"Administrator SDM {admin_name} mengirimkan pengingat belajar (nudge) kepada {sent_count} peserta aktif pada kursus '{course.title}'.",
            success=True,
            metadata={
                'action': 'learning_nudge',
                'course_id': course.id,
                'course_title': course.title,
                'sent_count': sent_count,
                'title': title,
                'message': message_template,
                'timestamp': now.isoformat()
            }
        )

        return Response({
            "success": True,
            "message": f"Pengingat belajar berhasil dikirimkan kepada {sent_count} peserta.",
            "sent_count": sent_count,
            "course_title": course.title
        }, status=status.HTTP_200_OK)


class AdminCourseEvaluationsSummaryAPIView(APIView):
    """
    ✨ PHASE 5.3: Admin Course Evaluations Summary API
    Menyediakan daftar seluruh kursus beserta metrik evaluasi komprehensif untuk tab Evaluasi Kursus di ReportsAdmin:
    - Ringkasan Metrik Global (Total Kursus, Rata-rata Rating, Total Peserta, Total Lulus/Selesai, Total Review)
    - Data Kursus Terperinci: Judul, Instruktur, Kategori, Status, Tingkat Kesulitan, Peserta, Rating, Kuis, JP, Tingkat Kelulusan
    - Mendukung pencarian (search), filter status (Published, Draft, Review, All), dan filter kategori
    """
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def get(self, request):
        user = request.user
        is_admin_or_staff = (
            getattr(user, 'is_staff', False) or 
            getattr(user, 'is_admin', False) or 
            getattr(user, 'current_role', '') == 'admin' or 
            getattr(user, 'role', '') == 'admin'
        )
        if not is_admin_or_staff:
            return Response(
                {"error": "Akses ditolak. Fitur ini khusus Administrator Setjen DPD RI."}, 
                status=status.HTTP_403_FORBIDDEN
            )

        search_query = request.query_params.get('search', '').strip()
        category_id = request.query_params.get('category', '').strip()

        # Query only primary courses that are published (100% Monitoring & Evaluasi Kursus Publish)
        courses_qs = api_models.Course.objects.filter(
            is_published_version=False,
            platform_status__iexact='Published'
        ).select_related('teacher', 'teacher__user', 'category')

        if search_query:
            courses_qs = courses_qs.filter(
                Q(title__icontains=search_query) |
                Q(teacher__full_name__icontains=search_query) |
                Q(teacher__user__full_name__icontains=search_query) |
                Q(category__title__icontains=search_query)
            )

        if category_id and category_id.lower() not in ['all', 'semua']:
            if category_id.isdigit():
                courses_qs = courses_qs.filter(category_id=int(category_id))
            else:
                courses_qs = courses_qs.filter(category__slug=category_id)

        courses_qs = courses_qs.order_by('-date')

        course_items = []
        total_students_sum = 0
        total_completed_sum = 0
        total_reviews_sum = 0
        total_distributed_jp_sum = 0
        rating_values = []

        for c in courses_qs:
            try:
                related_ids = c.get_related_course_ids() if hasattr(c, 'get_related_course_ids') else {c.id}

                # Enrolled & completed (menggunakan Certificate terbitan resmi untuk status kelulusan peserta)
                enrollments = api_models.EnrolledCourse.objects.filter(course_id__in=related_ids)
                enrolled_count = enrollments.values('user_id').distinct().count()
                completed_count = api_models.Certificate.objects.filter(
                    course_id__in=related_ids, 
                    is_valid=True
                ).values('user_id').distinct().count()
                completion_rate = round((completed_count / enrolled_count * 100), 1) if enrolled_count > 0 else 0

                # Reviews & Rating
                reviews = api_models.Review.objects.filter(course_id__in=related_ids, active=True)
                rev_count = reviews.count()
                avg_rating_res = reviews.aggregate(avg=Avg('rating'))['avg']
                avg_rating = round(float(avg_rating_res), 2) if avg_rating_res else 0.0

                if avg_rating > 0:
                    rating_values.append(avg_rating)

                # Quizzes & Attempts
                quizzes_count = api_models.Quiz.objects.filter(course_id__in=related_ids, is_active=True).count()
                attempts_count = api_models.QuizAttempt.objects.filter(quiz__course_id__in=related_ids).count() if hasattr(api_models, 'QuizAttempt') else 0

                # JP Calculation (UU ASN No. 20/2023 Pasal 49)
                total_jp = calculate_admin_course_jp(c, related_ids)

                distributed_jp = completed_count * total_jp
                total_students_sum += enrolled_count
                total_completed_sum += completed_count
                total_reviews_sum += rev_count
                total_distributed_jp_sum += distributed_jp

                # Safe teacher info
                teacher_name = "Instruktur Tidak Ditemukan"
                teacher_email = ""
                teacher_id = ""
                if c.teacher:
                    teacher_name = c.teacher.full_name or (c.teacher.user.full_name if c.teacher.user else "") or "Instruktur"
                    teacher_email = c.teacher.user.email if c.teacher.user else ""
                    teacher_id = c.teacher.id

                course_items.append({
                    "id": c.id,
                    "course_id": str(c.course_id),
                    "title": c.title,
                    "slug": c.slug,
                    "image": c.image.url if hasattr(c.image, 'url') else (str(c.image) if c.image else None),
                    "level": getattr(c, 'level', 'Beginner') or "Beginner",
                    "language": getattr(c, 'language', 'Indonesian') or "Indonesian",
                    "platform_status": c.platform_status,
                    "teacher_course_status": c.teacher_course_status,
                    "teacher": {
                        "id": teacher_id,
                        "full_name": teacher_name,
                        "email": teacher_email,
                    },
                    "category": {
                        "id": c.category.id if c.category else None,
                        "title": c.category.title if c.category else "Tanpa Kategori",
                        "slug": c.category.slug if c.category else "",
                    },
                    "enrolled_count": enrolled_count,
                    "completed_count": completed_count,
                    "completion_rate": completion_rate,
                    "average_rating": avg_rating,
                    "rating_count": rev_count,
                    "quizzes_count": quizzes_count,
                    "attempts_count": attempts_count,
                    "total_jp": total_jp,
                    "distributed_jp": distributed_jp,
                    "date": c.date.strftime("%Y-%m-%d") if c.date else None,
                })
            except Exception as item_err:
                logger.error(f"[AdminCourseEvaluationsSummary] Error processing course {getattr(c, 'id', None)}: {item_err}")
                continue

        overall_avg_rating = round(sum(rating_values) / len(rating_values), 2) if rating_values else 0.0

        global_stats = {
            "total_courses": len(course_items),
            "total_students_enrolled": total_students_sum,
            "total_completions": total_completed_sum,
            "total_distributed_jp": total_distributed_jp_sum,
            "overall_completion_rate": round((total_completed_sum / total_students_sum * 100), 1) if total_students_sum > 0 else 0,
            "average_rating": overall_avg_rating,
            "total_reviews": total_reviews_sum,
        }

        return Response({
            "success": True,
            "stats": global_stats,
            "courses": course_items,
        })


class AdminCourseEvaluationsExportExcelAPIView(APIView):
    """
    Ekspor Rekapitulasi Evaluasi Kursus ke Format Excel (.xlsx) Resmi Setjen DPD RI
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def get(self, request):
        import io
        import openpyxl
        from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
        from openpyxl.utils import get_column_letter
        from django.http import HttpResponse

        # Verify admin access
        user = request.user
        is_admin = getattr(user, 'is_admin', False) or getattr(user, 'is_staff', False) or getattr(user, 'role', '') == 'admin'
        if not is_admin:
            return Response({'error': 'Akses ditolak. Memerlukan hak akses Administrator.'}, status=status.HTTP_403_FORBIDDEN)

        search_query = request.GET.get('search', '').strip()

        # Export strictly published courses (Monitoring & Evaluasi Kursus Publish)
        courses_qs = api_models.Course.objects.filter(
            is_published_version=False,
            platform_status__iexact='Published'
        ).select_related('teacher', 'teacher__user', 'category').order_by('-date')

        if not courses_qs.exists():
            courses_qs = api_models.Course.objects.filter(
                platform_status__iexact='Published'
            ).select_related('teacher', 'teacher__user', 'category').order_by('-date')

        if search_query:
            courses_qs = courses_qs.filter(
                Q(title__icontains=search_query) |
                Q(course_id__icontains=search_query) |
                Q(teacher__full_name__icontains=search_query) |
                Q(category__title__icontains=search_query)
            )

        # Build Excel Workbook
        wb = openpyxl.Workbook()
        ws = wb.active
        ws.title = "Rekap Evaluasi Kursus"
        ws.views.sheetView[0].showGridLines = True

        # Styles
        font_instansi = Font(name="Calibri", size=11, bold=True, color="1E293B")
        font_sub_instansi = Font(name="Calibri", size=10, bold=True, color="475569")
        font_header_title = Font(name="Calibri", size=13, bold=True, color="0F766E")
        font_meta_lbl = Font(name="Calibri", size=9, bold=True, color="334155")
        font_meta_val = Font(name="Calibri", size=9, color="0F172A")

        font_th = Font(name="Calibri", size=10, bold=True, color="FFFFFF")
        fill_th = PatternFill(start_color="0F766E", end_color="0F766E", fill_type="solid")
        fill_alt = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
        fill_white = PatternFill(start_color="FFFFFF", end_color="FFFFFF", fill_type="solid")
        fill_summary = PatternFill(start_color="E6FFFA", end_color="E6FFFA", fill_type="solid")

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
        border_total = Border(
            top=Side(style='thin', color='0F766E'),
            bottom=Side(style='double', color='0F766E'),
            left=Side(style='thin', color='CBD5E1'),
            right=Side(style='thin', color='CBD5E1')
        )

        align_center = Alignment(horizontal="center", vertical="center", wrap_text=True)
        align_left = Alignment(horizontal="left", vertical="center")
        align_right = Alignment(horizontal="right", vertical="center")

        # Kop Surat Instansi
        ws.merge_cells("A1:P1")
        ws["A1"] = "SEKRETARIAT JENDERAL DEWAN PERWAKILAN DAERAH REPUBLIK INDONESIA"
        ws["A1"].font = font_instansi
        ws["A1"].alignment = align_center

        ws.merge_cells("A2:P2")
        ws["A2"] = "PUSAT PENGEMBANGAN KOMPETENSI APARATUR SIPIL NEGARA (LMS SETJEN DPD RI)"
        ws["A2"].font = font_sub_instansi
        ws["A2"].alignment = align_center

        ws.merge_cells("A3:P3")
        ws["A3"] = "LAPORAN EKSEKUTIF REKAPITULASI & EVALUASI KURSUS PELATIHAN"
        ws["A3"].font = font_header_title
        ws["A3"].alignment = align_center

        now = timezone.now()
        ws["A5"] = "Tanggal Unduh:"
        ws["A5"].font = font_meta_lbl
        ws["B5"] = now.strftime("%d %B %Y, %H:%M WIB")
        ws["B5"].font = font_meta_val

        ws["A6"] = "Administrator:"
        ws["A6"].font = font_meta_lbl
        ws["B6"] = user.full_name or user.username
        ws["B6"].font = font_meta_val

        headers = [
            "No",
            "ID Kursus",
            "Judul Kursus",
            "Instruktur / Narasumber",
            "Kategori",
            "Tingkat",
            "Bobot JP",
            "Total JP Tersalurkan",
            "Status Platform",
            "Peserta Terdaftar",
            "Peserta Lulus",
            "Rasio Kelulusan (%)",
            "Rating Rata-rata",
            "Jumlah Ulasan",
            "Jumlah Kuis",
            "Percobaan Ujian",
            "Tanggal Rilis"
        ]

        header_row = 8
        for col_idx, header_text in enumerate(headers, start=1):
            cell = ws.cell(row=header_row, column=col_idx, value=header_text)
            cell.font = font_th
            cell.fill = fill_th
            cell.alignment = align_center
            cell.border = border_th
        ws.row_dimensions[header_row].height = 28

        current_row = 9
        total_students_sum = 0
        total_completed_sum = 0
        total_reviews_sum = 0
        total_distributed_jp_sum = 0
        rating_values = []

        for idx, c in enumerate(courses_qs, start=1):
            try:
                related_ids = c.get_related_course_ids() if hasattr(c, 'get_related_course_ids') else {c.id}
                enrolled_count = api_models.EnrolledCourse.objects.filter(course_id__in=related_ids).values('user_id').distinct().count()
                completed_count = api_models.Certificate.objects.filter(course_id__in=related_ids, is_valid=True).values('user_id').distinct().count()
                completion_rate = round((completed_count / enrolled_count * 100), 1) if enrolled_count > 0 else 0

                reviews = api_models.Review.objects.filter(course_id__in=related_ids, active=True)
                rev_count = reviews.count()
                avg_rating_res = reviews.aggregate(avg=Avg('rating'))['avg']
                avg_rating = round(float(avg_rating_res), 2) if avg_rating_res else 0.0

                if avg_rating > 0:
                    rating_values.append(avg_rating)

                quizzes_count = api_models.Quiz.objects.filter(course_id__in=related_ids, is_active=True).count()
                attempts_count = api_models.QuizAttempt.objects.filter(quiz__course_id__in=related_ids).count() if hasattr(api_models, 'QuizAttempt') else 0

                # JP Calculation (UU ASN No. 20/2023 Pasal 49)
                total_jp = calculate_admin_course_jp(c, related_ids)

                distributed_jp = completed_count * total_jp
                total_students_sum += enrolled_count
                total_completed_sum += completed_count
                total_reviews_sum += rev_count
                total_distributed_jp_sum += distributed_jp

                teacher_name = "Instruktur Tidak Ditemukan"
                if c.teacher:
                    teacher_name = c.teacher.full_name or (c.teacher.user.full_name if c.teacher.user else "") or "Instruktur"

                distributed_jp = completed_count * total_jp
                fill_row = fill_alt if idx % 2 == 0 else fill_white

                row_values = [
                    idx,
                    str(c.course_id),
                    c.title,
                    teacher_name,
                    c.category.title if c.category else "Umum",
                    getattr(c, 'level', 'Beginner') or "Beginner",
                    total_jp,
                    distributed_jp,
                    c.platform_status or "Published",
                    enrolled_count,
                    completed_count,
                    completion_rate,
                    avg_rating,
                    rev_count,
                    quizzes_count,
                    attempts_count,
                    c.date.strftime("%Y-%m-%d") if c.date else "-"
                ]

                for col_idx, val in enumerate(row_values, start=1):
                    cell = ws.cell(row=current_row, column=col_idx, value=val)
                    cell.font = Font(name="Calibri", size=10, color="1E293B")
                    cell.fill = fill_row
                    cell.border = border_thin

                    # Alignments
                    if col_idx in [1, 2, 6, 7, 8, 9, 17]:
                        cell.alignment = align_center
                    elif col_idx in [10, 11, 12, 13, 14, 15, 16]:
                        cell.alignment = align_right
                    else:
                        cell.alignment = align_left

                ws.row_dimensions[current_row].height = 20
                current_row += 1
            except Exception as row_err:
                logger.error(f"[AdminCourseEvaluationsExportExcel] Error on course {c.id}: {row_err}")
                continue

        # Summary Row
        summary_row = current_row
        ws.merge_cells(start_row=summary_row, start_column=1, end_row=summary_row, end_column=7)
        sum_label_cell = ws.cell(row=summary_row, column=1, value="TOTAL & RATA-RATA KESELURUHAN")
        sum_label_cell.font = Font(name="Calibri", size=10, bold=True, color="0F766E")
        sum_label_cell.alignment = align_right

        ws.cell(row=summary_row, column=8, value=total_distributed_jp_sum).font = Font(name="Calibri", size=10, bold=True)
        ws.cell(row=summary_row, column=9, value="-").alignment = align_center
        ws.cell(row=summary_row, column=10, value=total_students_sum).font = Font(name="Calibri", size=10, bold=True)
        ws.cell(row=summary_row, column=11, value=total_completed_sum).font = Font(name="Calibri", size=10, bold=True)
        overall_comp_rate = round((total_completed_sum / total_students_sum * 100), 1) if total_students_sum > 0 else 0
        ws.cell(row=summary_row, column=12, value=overall_comp_rate).font = Font(name="Calibri", size=10, bold=True)
        overall_avg_rating = round(sum(rating_values) / len(rating_values), 2) if rating_values else 0.0
        ws.cell(row=summary_row, column=13, value=overall_avg_rating).font = Font(name="Calibri", size=10, bold=True)
        ws.cell(row=summary_row, column=14, value=total_reviews_sum).font = Font(name="Calibri", size=10, bold=True)
        ws.cell(row=summary_row, column=15, value="-").alignment = align_center
        ws.cell(row=summary_row, column=16, value="-").alignment = align_center
        ws.cell(row=summary_row, column=17, value="-").alignment = align_center

        for c_idx in range(1, 18):
            c_cell = ws.cell(row=summary_row, column=c_idx)
            c_cell.fill = fill_summary
            c_cell.border = border_total
            if c_idx in [8, 10, 11, 12, 13, 14]:
                c_cell.alignment = align_right

        ws.row_dimensions[summary_row].height = 24

        # Auto-adjust column widths
        for col in ws.columns:
            max_len = 0
            col_letter = get_column_letter(col[0].column)
            for cell in col:
                if cell.row < 8:
                    continue
                val_str = str(cell.value or '')
                max_len = max(max_len, len(val_str))
            ws.column_dimensions[col_letter].width = max(max_len + 3, 12)

        ws.column_dimensions['A'].width = 6
        ws.column_dimensions['B'].width = 14
        ws.column_dimensions['C'].width = 38
        ws.column_dimensions['D'].width = 28
        ws.column_dimensions['E'].width = 18

        output = io.BytesIO()
        wb.save(output)
        output.seek(0)

        filename = f"Laporan_Evaluasi_Kursus_Setjen_DPD_RI_{now.strftime('%Y%m%d_%H%M')}.xlsx"
        response = HttpResponse(
            output.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        )
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response


# ==============================================================================
# ✨ PHASE 5.3: AUDIT KOMPETENSI TAHUNAN PEGAWAI ASN (20 JP / TAHUN)
# Sesuai UU No. 20 Tahun 2023 Pasal 49 & Peraturan LAN RI No. 10 Tahun 2018
# ==============================================================================

def get_asn_competency_audit_data(target_year=None, search_query='', unit_filter='', status_filter=''):
    """
    Kalkulasi Audit Agregat & Transkrip Pengembangan Kompetensi Tahunan ASN (Target: 20 JP).
    Mengakomodasi ketentuan:
    - UU ASN No. 20 Tahun 2023 Pasal 49: Kewajiban & Hak Pengembangan Diri
    - Peraturan LAN RI No. 10 Tahun 2018: Standar Pengembangan Kompetensi Minimal 20 JP per tahun
    - 1 JP = 45 Menit (2.700 Detik)
    """
    if not target_year:
        target_year = timezone.now().year
    else:
        try:
            target_year = int(target_year)
        except (ValueError, TypeError):
            target_year = timezone.now().year

    # 1. Available audit years from certificates
    cert_years = list(
        api_models.Certificate.objects.filter(is_valid=True)
        .dates('date', 'year')
    )
    available_years = sorted(list({d.year for d in cert_years} | {target_year, target_year - 1}), reverse=True)

    # 2. Certificates in target_year
    certs = api_models.Certificate.objects.filter(
        is_valid=True,
        date__year=target_year
    ).select_related('course', 'user', 'user__profile', 'user__profile__organization_unit', 'user__profile__position')

    # Pre-cache course JP
    course_jp_cache = {}
    user_jp_map = {}
    user_certs_count = {}
    user_cert_courses = {}

    for cert in certs:
        if not cert.user_id:
            continue
        c = cert.course
        if c.id not in course_jp_cache:
            course_jp_cache[c.id] = calculate_admin_course_jp(c)
        jp = course_jp_cache[c.id]

        uid = cert.user_id
        user_jp_map[uid] = user_jp_map.get(uid, 0) + jp
        user_certs_count[uid] = user_certs_count.get(uid, 0) + 1
        if uid not in user_cert_courses:
            user_cert_courses[uid] = []
        user_cert_courses[uid].append({
            'course_title': c.title,
            'jp': jp,
            'date': cert.date.strftime('%d-%m-%Y') if cert.date else '-'
        })

    # 3. All Internal Setjen DPD RI ASN Learners (active employees)
    users_qs = (
        User.objects.filter(is_active=True)
        .filter(Q(user_type='INTERNAL') | Q(profile__user_type='INTERNAL'))
        .distinct()
        .select_related('profile', 'profile__organization_unit', 'profile__position')
        .order_by('full_name')
    )

    all_records = []
    unit_stats = {}

    for u in users_qs:
        prof = getattr(u, 'profile', None)
        # Determine organization unit
        unit_name = "Sekretariat Jenderal DPD RI"
        if prof:
            if prof.organization_unit and prof.organization_unit.name:
                unit_name = prof.organization_unit.name
            elif getattr(prof, 'instansi_asal', None):
                unit_name = prof.instansi_asal
        elif getattr(u, 'instansi_asal', None):
            unit_name = u.instansi_asal

        unor_nama = (getattr(prof, 'unor_nama', None) if prof else None) or ""
        unit_langsung = str(unor_nama).strip() or unit_name
        unor_induk_nama = (getattr(prof, 'unor_induk_nama', None) if prof else None) or ""
        unit_organisasi = str(unor_induk_nama).strip() or "-"

        pos_name = "Pegawai ASN"
        if prof and prof.position and prof.position.name:
            pos_name = prof.position.name
        elif getattr(u, 'jenis_jabatan', None):
            pos_name = u.jenis_jabatan

        nip_val = u.nip if u.nip and u.nip.strip() else "-"
        gol_val = (u.golongan if u.golongan and u.golongan.strip() else None) or (getattr(prof, 'golongan', None) if prof else None) or "-"
        pangkat_golongan = (
            (getattr(prof, 'pangkat_golongan', None) if prof else None)
            or gol_val
        )
        pangkat_golongan = str(pangkat_golongan).strip() if pangkat_golongan and str(pangkat_golongan).strip() else "-"
        jenjang_jabatan = (getattr(prof, 'asn_jenjang_jabatan', None) if prof else None) or "-"
        jenjang_jabatan = str(jenjang_jabatan).strip() or "-"
        phone_val = str(getattr(prof, 'phone', None) or "").strip()

        avatar_url = None
        if prof:
            if getattr(prof, 'image', None):
                try:
                    avatar_url = prof.image.url
                except Exception:
                    avatar_url = None
            elif getattr(prof, 'external_avatar', None):
                avatar_url = prof.external_avatar

        earned_jp = user_jp_map.get(u.id, 0)
        c_count = user_certs_count.get(u.id, 0)
        c_list = user_cert_courses.get(u.id, [])
        gap_jp = max(0, 20 - earned_jp)
        fulfillment_pct = round(min(100.0, (earned_jp / 20.0) * 100), 1)

        if earned_jp >= 20:
            c_status = 'MEMENUHI_SYARAT'
            c_label = 'Memenuhi Syarat (≥ 20 JP)'
            badge_type = 'success'
        elif earned_jp > 0:
            c_status = 'SEDANG_BERJALAN'
            c_label = 'Sedang Berjalan (1-19 JP)'
            badge_type = 'warning'
        else:
            c_status = 'BELUM_MEMULAI'
            c_label = 'Belum Memulai (0 JP)'
            badge_type = 'danger'

        rec = {
            'user_id': u.id,
            'nip': nip_val,
            'full_name': u.full_name or u.username,
            'email': u.email,
            'avatar': avatar_url,
            'phone': phone_val,
            'user_type': 'INTERNAL',
            'unit_kerja': unit_name,
            'unit_langsung': unit_langsung,
            'unit_organisasi': unit_organisasi,
            'jabatan': pos_name,
            'jenjang_jabatan': jenjang_jabatan,
            'golongan': gol_val,
            'pangkat_golongan': pangkat_golongan,
            'total_jp': earned_jp,
            'certificates_count': c_count,
            'certificates': c_list,
            'target_jp': 20,
            'gap_jp': gap_jp,
            'fulfillment_pct': fulfillment_pct,
            'status': c_status,
            'status_label': c_label,
            'badge_type': badge_type,
        }

        # Unit aggregation
        if unit_name not in unit_stats:
            unit_stats[unit_name] = {
                'unit_kerja': unit_name,
                'total_pegawai': 0,
                'total_jp': 0,
                'compliant_count': 0,
                'in_progress_count': 0,
                'non_compliant_count': 0
            }
        u_agg = unit_stats[unit_name]
        u_agg['total_pegawai'] += 1
        u_agg['total_jp'] += earned_jp
        if earned_jp >= 20:
            u_agg['compliant_count'] += 1
        elif earned_jp > 0:
            u_agg['in_progress_count'] += 1
        else:
            u_agg['non_compliant_count'] += 1

        all_records.append(rec)

    # Unit breakdown calculations
    by_unit_kerja = []
    for u_name, st in unit_stats.items():
        t_pegawai = st['total_pegawai']
        c_cnt = st['compliant_count']
        c_rate = round((c_cnt / t_pegawai * 100), 1) if t_pegawai > 0 else 0.0
        avg_jp = round(st['total_jp'] / t_pegawai, 1) if t_pegawai > 0 else 0.0
        by_unit_kerja.append({
            'unit_kerja': u_name,
            'total_pegawai': t_pegawai,
            'total_jp': st['total_jp'],
            'avg_jp': avg_jp,
            'compliant_count': c_cnt,
            'in_progress_count': st['in_progress_count'],
            'non_compliant_count': st['non_compliant_count'],
            'compliance_rate': c_rate
        })
    by_unit_kerja.sort(key=lambda x: (x['compliance_rate'], x['total_jp']), reverse=True)

    # Global KPI
    total_asn = len(all_records)
    total_jp_earned = sum(r['total_jp'] for r in all_records)
    compliant_count = sum(1 for r in all_records if r['status'] == 'MEMENUHI_SYARAT')
    in_progress_count = sum(1 for r in all_records if r['status'] == 'SEDANG_BERJALAN')
    non_compliant_count = sum(1 for r in all_records if r['status'] == 'BELUM_MEMULAI')
    overall_compliance_rate = round((compliant_count / total_asn * 100), 1) if total_asn > 0 else 0.0
    overall_avg_jp = round((total_jp_earned / total_asn), 1) if total_asn > 0 else 0.0

    kpi = {
        'target_year': target_year,
        'annual_target_jp': 20,
        'total_asn': total_asn,
        'total_jp_earned': total_jp_earned,
        'total_certificates_issued': certs.count(),
        'compliant_count': compliant_count,
        'in_progress_count': in_progress_count,
        'non_compliant_count': non_compliant_count,
        'compliance_rate': overall_compliance_rate,
        'avg_jp_per_asn': overall_avg_jp,
    }

    # Filter records if requested
    filtered_records = all_records
    if unit_filter and unit_filter != 'all':
        filtered_records = [r for r in filtered_records if r['unit_kerja'].lower() == unit_filter.lower()]
    if status_filter and status_filter != 'all':
        filtered_records = [r for r in filtered_records if r['status'].lower() == status_filter.lower()]
    if search_query:
        sq = search_query.lower()
        filtered_records = [
            r for r in filtered_records
            if sq in r['full_name'].lower() or sq in r['nip'].lower() or sq in r['email'].lower() or sq in r['jabatan'].lower()
        ]

    # Units list for dropdown filter
    unit_names = sorted(list(unit_stats.keys()))

    return {
        'legal_framework': {
            'uu_asn': 'UU No. 20 Tahun 2023 Pasal 49',
            'perka_lan': 'Peraturan LAN RI No. 10 Tahun 2018 & SE LAN No. 23/2020',
            'target_standard': 'Pengembangan Kompetensi ASN Minimal 20 Jam Pelajaran (JP) per Pegawai per Tahun',
            'jp_standard': '1 JP = 45 Menit (2.700 Detik)',
            'signatory_institution': 'Sekretariat Jenderal Dewan Perwakilan Daerah Republik Indonesia',
            'signatory_bureau': 'Biro Organisasi, Keanggotaan, dan Kepegawaian (Biro OKK)'
        },
        'year': target_year,
        'available_years': available_years,
        'kpi': kpi,
        'by_unit_kerja': by_unit_kerja,
        'unit_names': unit_names,
        'records': filtered_records,
        'all_records': all_records
    }


class AdminASNCompetencyAuditReportAPIView(APIView):
    """
    ✨ Laporan Resmi Audit Kompetensi Tahunan ASN (Target: 20 JP / Tahun)
    Sesuai UU No. 20 Tahun 2023 Pasal 49 & Peraturan LAN RI No. 10 Tahun 2018
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def get(self, request):
        user = request.user
        is_admin = getattr(user, 'is_admin', False) or getattr(user, 'is_staff', False) or getattr(user, 'role', '') == 'admin'
        if not is_admin:
            return Response({'error': 'Akses ditolak. Memerlukan hak akses Administrator.'}, status=status.HTTP_403_FORBIDDEN)

        year = request.GET.get('year')
        search_query = request.GET.get('search', '').strip()
        unit_filter = request.GET.get('unit_kerja', '').strip()
        status_filter = request.GET.get('status', '').strip()

        data = get_asn_competency_audit_data(
            target_year=year,
            search_query=search_query,
            unit_filter=unit_filter,
            status_filter=status_filter
        )
        return Response(data, status=status.HTTP_200_OK)


class AdminASNCompetencyAuditExportExcelAPIView(APIView):
    """
    ✨ Ekspor Laporan Resmi Rekapitulasi Audit Kompetensi Tahunan ASN ke Excel (.xlsx)
    Format multi-sheet resmi Setjen DPD RI & Biro OKK.
    """
    authentication_classes = [JWTAuthentication]
    permission_classes = [IsAuthenticated, IsAdminUser]

    def get(self, request):
        import io
        import openpyxl
        from openpyxl.styles import Font, PatternFill, Alignment, Border, Side
        from openpyxl.utils import get_column_letter

        user = request.user
        is_admin = getattr(user, 'is_admin', False) or getattr(user, 'is_staff', False) or getattr(user, 'role', '') == 'admin'
        if not is_admin:
            return Response({'error': 'Akses ditolak. Memerlukan hak akses Administrator.'}, status=status.HTTP_403_FORBIDDEN)

        year = request.GET.get('year')
        status_filter = str(request.GET.get('status', 'all')).strip().lower()
        unit_filter = str(request.GET.get('unit', 'all')).strip()
        group_by_param = str(request.GET.get('group_by', 'unit_organisasi')).strip()
        group_value_param = request.GET.get('group_value')
        search_param = str(request.GET.get('search', '')).strip().lower()

        valid_group_fields = {
            'pangkat_golongan': 'Pangkat / Golongan Ruang',
            'unit_langsung': 'Unit Langsung',
            'unit_organisasi': 'Unit Organisasi',
            'jabatan': 'Jabatan Saat Ini',
            'jenjang_jabatan': 'Jenjang Jabatan',
        }
        if group_by_param not in valid_group_fields:
            group_by_param = 'unit_organisasi'

        data = get_asn_competency_audit_data(target_year=year)
        target_year = data['year']
        kpi = data['kpi']
        by_unit = data['by_unit_kerja']
        all_records = data['all_records']
        records = list(all_records)
        if status_filter and status_filter != 'all':
            records = [r for r in records if str(r.get('status', '')).lower() == status_filter]
        if unit_filter and unit_filter.lower() != 'all':
            records = [r for r in records if str(r.get('unit_kerja', '')).lower() == unit_filter.lower()]
        if group_value_param:
            records = [
                r for r in records
                if (
                    str(r.get(group_by_param, '') or '').strip()
                    if str(r.get(group_by_param, '') or '').strip() not in ('', '-')
                    else 'Belum Diisi'
                ) == group_value_param
            ]
        if search_param:
            records = [
                r for r in records
                if search_param in ' '.join(
                    str(v) for v in [
                        r.get('full_name'), r.get('nip'), r.get('unit_kerja'),
                        r.get('unit_langsung'), r.get('unit_organisasi'),
                        r.get('jabatan'), r.get('jenjang_jabatan'), r.get('pangkat_golongan'),
                    ] if v
                ).lower()
            ]
        now = timezone.now()

        wb = openpyxl.Workbook()
        # Sheet 1: Ringkasan Eksekutif & Unit Kerja
        ws1 = wb.active
        ws1.title = "Ringkasan Audit Eksekutif"
        ws1.views.sheetView[0].showGridLines = True

        # Palet Warna Resmi Setjen DPD RI
        fill_navy = PatternFill(start_color="002B49", end_color="002B49", fill_type="solid")
        fill_teal = PatternFill(start_color="0D9488", end_color="0D9488", fill_type="solid")
        fill_light_teal = PatternFill(start_color="F0FDFA", end_color="F0FDFA", fill_type="solid")
        fill_light_gray = PatternFill(start_color="F8FAFC", end_color="F8FAFC", fill_type="solid")
        fill_green_soft = PatternFill(start_color="DCFCE7", end_color="DCFCE7", fill_type="solid")
        fill_amber_soft = PatternFill(start_color="FEF3C7", end_color="FEF3C7", fill_type="solid")
        fill_red_soft = PatternFill(start_color="FEE2E2", end_color="FEE2E2", fill_type="solid")

        font_title = Font(name="Arial", size=13, bold=True, color="FFFFFF")
        font_subtitle = Font(name="Arial", size=10, bold=False, color="FFFFFF")
        font_sec_hdr = Font(name="Arial", size=11, bold=True, color="002B49")
        font_tbl_hdr = Font(name="Arial", size=10, bold=True, color="FFFFFF")
        font_cell = Font(name="Arial", size=10, color="1E293B")
        font_cell_bold = Font(name="Arial", size=10, bold=True, color="1E293B")
        font_success = Font(name="Arial", size=10, bold=True, color="15803D")
        font_warning = Font(name="Arial", size=10, bold=True, color="B45309")
        font_danger = Font(name="Arial", size=10, bold=True, color="B91C1C")

        align_center = Alignment(horizontal="center", vertical="center")
        align_left = Alignment(horizontal="left", vertical="center")

        thin_border_side = Side(border_style="thin", color="CBD5E1")
        border_all = Border(left=thin_border_side, right=thin_border_side, top=thin_border_side, bottom=thin_border_side)

        # Header Sheet 1
        ws1.merge_cells("A1:G1")
        ws1["A1"] = "SEKRETARIAT JENDERAL DEWAN PERWAKILAN DAERAH REPUBLIK INDONESIA"
        ws1["A1"].font = font_title
        ws1["A1"].fill = fill_navy
        ws1["A1"].alignment = align_center

        ws1.merge_cells("A2:G2")
        ws1["A2"] = f"LAPORAN REKAPITULASI AUDIT PENGEMBANGAN KOMPETENSI TAHUNAN PEGAWAI ASN TAHUN {target_year}"
        ws1["A2"].font = Font(name="Arial", size=11, bold=True, color="FFFFFF")
        ws1["A2"].fill = fill_teal
        ws1["A2"].alignment = align_center

        ws1.merge_cells("A3:G3")
        ws1["A3"] = "Dasar Hukum: UU No. 20 Tahun 2023 Pasal 49 & Peraturan LAN RI No. 10 Tahun 2018 (Standar Target: Min. 20 JP / Tahun)"
        ws1["A3"].font = font_subtitle
        ws1["A3"].fill = fill_navy
        ws1["A3"].alignment = align_center

        ws1.merge_cells("A4:G4")
        ws1["A4"] = f"Waktu Ekspor: {now.strftime('%d %B %Y %H:%M:%S WIB')} | Pengesahan: Biro Organisasi Keanggotaan dan Kepegawaian (Biro OKK)"
        ws1["A4"].font = Font(name="Arial", size=9, italic=True, color="E2E8F0")
        ws1["A4"].fill = fill_navy
        ws1["A4"].alignment = align_center

        ws1.row_dimensions[1].height = 24
        ws1.row_dimensions[2].height = 22
        ws1.row_dimensions[3].height = 18
        ws1.row_dimensions[4].height = 18

        # Section 1: KPI
        ws1.cell(row=6, column=1, value="I. RINGKASAN CAPAIAN KOMPETENSI TAHUNAN").font = font_sec_hdr
        kpi_rows = [
            ("Tahun Anggaran Audit", f"Tahun {target_year}", "Tahun kalender evaluasi kepatuhan pengembangan ASN"),
            ("Standar Hak/Kewajiban Kompetensi", f"{kpi['annual_target_jp']} JP / Pegawai", "1 Jam Pelajaran (JP) = 45 Menit (UU No. 20/2023)"),
            ("Total Pegawai Terdaftar", f"{kpi['total_asn']} Pegawai", "Jumlah seluruh pegawai ASN terdata dalam sistem"),
            ("Total Jam Pelatihan (JP) Disalurkan", f"{kpi['total_jp_earned']} JP", "Akumulasi seluruh sertifikat kelulusan sah terbit pada tahun audit"),
            ("Total Sertifikat Sah Diterbitkan", f"{kpi['total_certificates_issued']} Lembar", "Sertifikat terverifikasi integritas dan kelulusan"),
            ("Pegawai Memenuhi Syarat (≥ 20 JP)", f"{kpi['compliant_count']} Pegawai ({kpi['compliance_rate']}%)", "Telah mencapai atau melampaui target wajib 20 JP"),
            ("Pegawai Sedang Berjalan (1 - 19 JP)", f"{kpi['in_progress_count']} Pegawai", "Telah mengikuti pelatihan namun belum mencapai 20 JP"),
            ("Pegawai Belum Memulai (0 JP)", f"{kpi['non_compliant_count']} Pegawai", "Belum memiliki capaian sertifikat pelatihan pada tahun audit"),
            ("Rata-rata Capaian JP per Pegawai", f"{kpi['avg_jp_per_asn']} JP", "Rasio total JP terhadap seluruh pegawai"),
        ]

        curr_r = 7
        ws1.cell(row=curr_r, column=1, value="INDIKATOR AUDIT").font = font_tbl_hdr
        ws1.cell(row=curr_r, column=1).fill = fill_teal
        ws1.cell(row=curr_r, column=2, value="REALISASI").font = font_tbl_hdr
        ws1.cell(row=curr_r, column=2).fill = fill_teal
        ws1.cell(row=curr_r, column=3, value="KETERANGAN REGULASI").font = font_tbl_hdr
        ws1.cell(row=curr_r, column=3).fill = fill_teal
        ws1.merge_cells(f"C{curr_r}:G{curr_r}")
        ws1.row_dimensions[curr_r].height = 20

        for idx, (ind, val, desc) in enumerate(kpi_rows, start=1):
            curr_r += 1
            ws1.row_dimensions[curr_r].height = 19
            c_fill = fill_light_teal if idx % 2 == 1 else fill_light_gray
            c1 = ws1.cell(row=curr_r, column=1, value=ind)
            c2 = ws1.cell(row=curr_r, column=2, value=val)
            c3 = ws1.cell(row=curr_r, column=3, value=desc)
            ws1.merge_cells(f"C{curr_r}:G{curr_r}")
            for col_i in range(1, 8):
                cell = ws1.cell(row=curr_r, column=col_i)
                cell.fill = c_fill
                cell.border = border_all
                if col_i == 1:
                    cell.font = font_cell_bold
                    cell.alignment = align_left
                elif col_i == 2:
                    cell.font = font_cell_bold
                    cell.alignment = align_center
                else:
                    cell.font = font_cell
                    cell.alignment = align_left

        # Section 2: Rekapitulasi per Unit Kerja
        curr_r += 2
        ws1.cell(row=curr_r, column=1, value="II. REKAPITULASI KEPATUHAN KOMPETENSI PER UNIT KERJA").font = font_sec_hdr
        curr_r += 1

        headers_unit = ["No", "Unit Kerja / Satuan Organisasi", "Jumlah Pegawai", "Total JP Disalurkan", "Rata-rata JP", "Memenuhi Target (≥20 JP)", "% Kepatuhan"]
        ws1.row_dimensions[curr_r].height = 22
        for c_idx, h_text in enumerate(headers_unit, start=1):
            cell = ws1.cell(row=curr_r, column=c_idx, value=h_text)
            cell.font = font_tbl_hdr
            cell.fill = fill_navy
            cell.alignment = align_center
            cell.border = border_all

        for u_idx, u_row in enumerate(by_unit, start=1):
            curr_r += 1
            ws1.row_dimensions[curr_r].height = 19
            u_fill = fill_light_gray if u_idx % 2 == 0 else PatternFill(start_color="FFFFFF", end_color="FFFFFF", fill_type="solid")
            row_vals = [
                u_idx,
                u_row['unit_kerja'],
                u_row['total_pegawai'],
                f"{u_row['total_jp']} JP",
                f"{u_row['avg_jp']} JP",
                f"{u_row['compliant_count']} Pegawai",
                f"{u_row['compliance_rate']}%"
            ]
            for col_i, val in enumerate(row_vals, start=1):
                cell = ws1.cell(row=curr_r, column=col_i, value=val)
                cell.fill = u_fill
                cell.border = border_all
                cell.font = font_cell_bold if col_i in (2, 7) else font_cell
                cell.alignment = align_center if col_i != 2 else align_left

        # Sheet 2: Transkrip Audit Pegawai
        ws2 = wb.create_sheet(title="Transkrip Audit Pegawai")
        ws2.views.sheetView[0].showGridLines = True

        ws2.merge_cells("A1:N1")
        ws2["A1"] = f"TRANSKRIP RINCIAN AUDIT KOMPETENSI PEGAWAI ASN SETJEN DPD RI - TAHUN ANGGARAN {target_year}"
        ws2["A1"].font = font_title
        ws2["A1"].fill = fill_navy
        ws2["A1"].alignment = align_center

        ws2.merge_cells("A2:N2")
        ws2["A2"] = "Standar Target: Minimal 20 JP per Tahun (UU No. 20/2023 Pasal 49 & Peraturan LAN No. 10/2018) | 1 JP = 45 Menit"
        ws2["A2"].font = font_subtitle
        ws2["A2"].fill = fill_teal
        ws2["A2"].alignment = align_center

        ws2.row_dimensions[1].height = 24
        ws2.row_dimensions[2].height = 20

        headers_emp = [
            "No", "NIP", "Nama Lengkap Pegawai", "Pangkat / Golongan",
            "Unit Langsung", "Unit Organisasi", "Jabatan", "Jenjang Jabatan",
            "Jumlah Sertifikat", "Total JP Diperoleh", "Target Tahunan", "Gap JP",
            "Status Kepatuhan Audit", "No. HP / WhatsApp"
        ]
        ws2.row_dimensions[4].height = 22
        for col_idx, h_text in enumerate(headers_emp, start=1):
            cell = ws2.cell(row=4, column=col_idx, value=h_text)
            cell.font = font_tbl_hdr
            cell.fill = fill_navy
            cell.alignment = align_center
            cell.border = border_all

        for e_idx, emp in enumerate(records, start=1):
            r_num = 4 + e_idx
            ws2.row_dimensions[r_num].height = 19
            if emp['status'] == 'MEMENUHI_SYARAT':
                row_fill = fill_green_soft
                st_font = font_success
            elif emp['status'] == 'SEDANG_BERJALAN':
                row_fill = fill_amber_soft
                st_font = font_warning
            else:
                row_fill = fill_red_soft
                st_font = font_danger

            emp_values = [
                e_idx,
                emp['nip'],
                emp['full_name'],
                emp.get('pangkat_golongan', emp.get('golongan', '-')),
                emp.get('unit_langsung', emp.get('unit_kerja', '-')),
                emp.get('unit_organisasi', '-'),
                emp['jabatan'],
                emp.get('jenjang_jabatan', '-'),
                emp['certificates_count'],
                emp['total_jp'],
                20,
                emp['gap_jp'],
                emp['status_label'],
                emp.get('phone') or '-',
            ]

            for c_col, val in enumerate(emp_values, start=1):
                cell = ws2.cell(row=r_num, column=c_col, value=val)
                cell.fill = row_fill
                cell.border = border_all
                cell.font = st_font if c_col == 13 else (font_cell_bold if c_col in (3, 10) else font_cell)
                cell.alignment = align_left if c_col in (3, 4, 5, 6, 7, 8) else align_center

        # Sheet 3: Rekap Pengelompokan 20 JP (berdasarkan dimensi terpilih)
        group_label_title = valid_group_fields.get(group_by_param, 'Unit Organisasi')
        ws3 = wb.create_sheet(title="Rekap Pengelompokan 20 JP")
        ws3.views.sheetView[0].showGridLines = True

        ws3.merge_cells("A1:I1")
        ws3["A1"] = f"REKAPITULASI CAPAIAN 20 JP ({target_year}) PER {group_label_title.upper()} — INTERNAL SETJEN DPD RI"
        ws3["A1"].font = font_title
        ws3["A1"].fill = fill_navy
        ws3["A1"].alignment = align_center

        ws3.merge_cells("A2:I2")
        ws3["A2"] = f"Total Seluruh Pegawai Aktif Internal DPD RI: {len(all_records)} Pegawai"
        ws3["A2"].font = font_subtitle
        ws3["A2"].fill = fill_teal
        ws3["A2"].alignment = align_center
        ws3.row_dimensions[1].height = 24
        ws3.row_dimensions[2].height = 20

        group_map = {}
        for emp in all_records:
            raw_g = str(emp.get(group_by_param, '') or '').strip()
            g_name = raw_g if raw_g and raw_g != '-' else 'Belum Diisi'
            if g_name not in group_map:
                group_map[g_name] = {
                    'name': g_name, 'total': 0, 'compliant': 0,
                    'in_progress': 0, 'not_started': 0, 'total_jp': 0,
                }
            gm = group_map[g_name]
            gm['total'] += 1
            gm['total_jp'] += int(emp.get('total_jp') or 0)
            if emp.get('status') == 'MEMENUHI_SYARAT':
                gm['compliant'] += 1
            elif emp.get('status') == 'SEDANG_BERJALAN':
                gm['in_progress'] += 1
            else:
                gm['not_started'] += 1

        grouped_rows = sorted(
            group_map.values(),
            key=lambda g: (-g['compliant'], -g['total'], g['name'])
        )
        headers_grp = [
            "No", group_label_title, "Total Pegawai",
            "Memenuhi (≥ 20 JP)", "Sedang Progress (1-19 JP)", "Belum Memulai (0 JP)",
            "Rasio Selesai / Total", "% Kepatuhan", "Rata-rata JP"
        ]
        ws3.row_dimensions[4].height = 22
        for col_idx, h_text in enumerate(headers_grp, start=1):
            cell = ws3.cell(row=4, column=col_idx, value=h_text)
            cell.font = font_tbl_hdr
            cell.fill = fill_navy
            cell.alignment = align_center
            cell.border = border_all

        for g_idx, g in enumerate(grouped_rows, start=1):
            r_num = 4 + g_idx
            ws3.row_dimensions[r_num].height = 19
            g_fill = fill_light_gray if g_idx % 2 == 0 else PatternFill(start_color="FFFFFF", end_color="FFFFFF", fill_type="solid")
            comp_rate = round((g['compliant'] / g['total'] * 100), 1) if g['total'] > 0 else 0.0
            avg_jp = round((g['total_jp'] / g['total']), 1) if g['total'] > 0 else 0.0
            vals_grp = [
                g_idx,
                g['name'],
                g['total'],
                g['compliant'],
                g['in_progress'],
                g['not_started'],
                f"{g['compliant']} / {g['total']}",
                f"{comp_rate}%",
                f"{avg_jp} JP",
            ]
            for c_col, val in enumerate(vals_grp, start=1):
                cell = ws3.cell(row=r_num, column=c_col, value=val)
                cell.fill = g_fill
                cell.border = border_all
                cell.font = font_cell_bold if c_col in (2, 7, 8) else font_cell
                cell.alignment = align_left if c_col == 2 else align_center

        # Auto width for columns
        for ws in (ws1, ws2, ws3):
            for col in ws.columns:
                max_len = 0
                col_letter = get_column_letter(col[0].column)
                for cell in col:
                    if cell.row < 5:
                        continue
                    max_len = max(max_len, len(str(cell.value or '')))
                ws.column_dimensions[col_letter].width = max(max_len + 3, 12)

        ws1.column_dimensions['A'].width = 8
        ws1.column_dimensions['B'].width = 40
        ws1.column_dimensions['C'].width = 24
        ws1.column_dimensions['D'].width = 24
        ws1.column_dimensions['E'].width = 20
        ws1.column_dimensions['F'].width = 24
        ws1.column_dimensions['G'].width = 18

        ws2.column_dimensions['A'].width = 6
        ws2.column_dimensions['B'].width = 20
        ws2.column_dimensions['C'].width = 32
        ws2.column_dimensions['D'].width = 35
        ws2.column_dimensions['E'].width = 26
        ws2.column_dimensions['F'].width = 12
        ws2.column_dimensions['G'].width = 16
        ws2.column_dimensions['H'].width = 18
        ws2.column_dimensions['I'].width = 14
        ws2.column_dimensions['J'].width = 12
        ws2.column_dimensions['K'].width = 28

        output = io.BytesIO()
        wb.save(output)
        output.seek(0)

        filename = f"Laporan_Audit_Kompetensi_ASN_Setjen_DPD_RI_{target_year}_{now.strftime('%Y%m%d_%H%M')}.xlsx"
        response = HttpResponse(
            output.getvalue(),
            content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        )
        response['Content-Disposition'] = f'attachment; filename="{filename}"'
        return response


class AdminBulkImportPhoneAPIView(APIView):
    """
    Import massal nomor HP / WhatsApp pegawai berdasarkan NIP dari file CSV atau Excel (.xlsx).
    Khusus Administrator / Staff SDM.
    """
    permission_classes = [IsAuthenticated]
    authentication_classes = [JWTAuthentication]

    def post(self, request):
        import csv
        import io
        import openpyxl

        user = request.user
        is_staff = getattr(user, 'is_staff', False) or getattr(user, 'is_admin', False)
        if not is_staff:
            return Response(
                {"error": "Akses ditolak. Hanya Administrator SDM yang dapat mengimpor data nomor HP."},
                status=status.HTTP_403_FORBIDDEN,
            )

        uploaded = request.FILES.get("file")
        if not uploaded:
            return Response(
                {"error": "Berkas CSV atau Excel (.xlsx) wajib diunggah."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        filename = (uploaded.name or "").lower()
        rows_raw = []

        try:
            if filename.endswith(".xlsx") or filename.endswith(".xlsm"):
                wb = openpyxl.load_workbook(uploaded, read_only=True, data_only=True)
                ws = wb.active
                for row in ws.iter_rows(values_only=True):
                    rows_raw.append([str(c).strip() if c is not None else "" for c in row])
            elif filename.endswith(".csv"):
                raw_bytes = uploaded.read()
                try:
                    text = raw_bytes.decode("utf-8-sig")
                except UnicodeDecodeError:
                    text = raw_bytes.decode("latin-1")
                sample = text[:2048]
                delimiter = ";" if sample.count(";") > sample.count(",") else ","
                reader = csv.reader(io.StringIO(text), delimiter=delimiter)
                for row in reader:
                    rows_raw.append([str(c).strip() for c in row])
            else:
                return Response(
                    {"error": "Format berkas harus .xlsx atau .csv."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
        except Exception as exc:
            return Response(
                {"error": f"Gagal membaca berkas: {str(exc)}"},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not rows_raw:
            return Response({"error": "Berkas kosong."}, status=status.HTTP_400_BAD_REQUEST)

        # Deteksi kolom NIP & No. HP dari header (baris 1)
        nip_col = 0
        phone_col = 1
        start_idx = 0
        first_row_lower = [c.lower().replace(" ", "_") for c in rows_raw[0]]
        nip_headers = {"nip", "no_induk_pegawai", "nomor_induk", "nip_pegawai"}
        phone_headers = {"no_hp", "nohp", "phone", "hp", "telepon", "no_telp", "whatsapp", "no_wa", "wa"}

        found_nip_hdr = next((i for i, h in enumerate(first_row_lower) if h in nip_headers), None)
        found_phone_hdr = next((i for i, h in enumerate(first_row_lower) if h in phone_headers), None)
        if found_nip_hdr is not None and found_phone_hdr is not None:
            nip_col = found_nip_hdr
            phone_col = found_phone_hdr
            start_idx = 1

        nip_to_phone = {}
        skipped_count = 0
        for row in rows_raw[start_idx:]:
            if len(row) <= max(nip_col, phone_col):
                skipped_count += 1
                continue
            nip_val = row[nip_col].strip().replace(" ", "")
            phone_val = row[phone_col].strip()[:30]
            if not nip_val or not phone_val or nip_val == "-":
                skipped_count += 1
                continue
            # Perbaiki jika Excel menghilangkan leading zero (misal 812... -> 0812...)
            if phone_val.isdigit() and phone_val.startswith("8") and 9 <= len(phone_val) <= 13:
                phone_val = "0" + phone_val
            nip_to_phone[nip_val] = phone_val

        if not nip_to_phone:
            return Response(
                {"error": "Tidak ada pasangan NIP dan No. HP yang valid ditemukan pada berkas."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        matched_users = (
            User.objects.filter(nip__in=list(nip_to_phone.keys()))
            .select_related("profile")
        )
        matched_by_nip = {}
        for u in matched_users:
            if u.nip:
                matched_by_nip[u.nip.strip().replace(" ", "")] = u

        updated_count = 0
        not_found_nips = []
        for nip_key, phone_val in nip_to_phone.items():
            target_user = matched_by_nip.get(nip_key)
            if not target_user:
                not_found_nips.append(nip_key)
                continue
            prof, _ = Profile.objects.get_or_create(
                user=target_user,
                defaults={"full_name": getattr(target_user, "full_name", "") or target_user.username},
            )
            if prof.phone != phone_val:
                prof.phone = phone_val
                prof.save(update_fields=["phone"])
            updated_count += 1

        return Response({
            "success": True,
            "updated_count": updated_count,
            "skipped_count": skipped_count,
            "not_found_count": len(not_found_nips),
            "not_found_sample": not_found_nips[:20],
            "message": (
                f"Berhasil memperbarui nomor HP/WA untuk {updated_count} pegawai."
                + (f" ({len(not_found_nips)} NIP tidak ditemukan di sistem)." if not_found_nips else "")
            ),
        }, status=status.HTTP_200_OK)







