from urllib3.exceptions import InsecureRequestWarning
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


# ============================================================
# SYNC STATE MANAGEMENT - Cross-worker Redis cache + in-memory fallback
# ============================================================

SYNC_STATE_CACHE_KEY = 'lms:external_users:sync_state'
SYNC_STATE_CACHE_TTL = 3600  # 1 hour

_DEFAULT_SYNC_STATE = {
    'is_syncing': False,
    'created': 0,
    'updated': 0,
    'failed': 0,
    'total': 0,
    'errors': [],
    'completion_timestamp': None,
    'last_successful_sync_timestamp': None,
    'status': 'idle',  # idle, initializing, syncing, completed, error, cancelled
    'new': 0,  # Users not in system (will be created)
    'changed': 0,  # Users with changes (will be updated)
    'unchanged': 0,  # Users with no changes (skipped)
    'comparison_complete': False,
    'current_page': 0,  # Current page being fetched
    'total_pages': 0  # Total pages to fetch
}

_SYNC_STATE = {**_DEFAULT_SYNC_STATE, 'errors': []}


def _write_sync_state_cache(state):
    """Persist sync state into Django cache (Redis in production) so all Gunicorn workers see it."""
    try:
        cache.set(SYNC_STATE_CACHE_KEY, state, timeout=SYNC_STATE_CACHE_TTL)
    except Exception as exc:
        logger.debug(f"Failed to write sync state to cache (falling back to process memory): {exc}")


def reset_sync_state():
    """Reset sync state to initial values"""
    global _SYNC_STATE
    _SYNC_STATE = {**_DEFAULT_SYNC_STATE, 'errors': []}
    _write_sync_state_cache(_SYNC_STATE.copy())


def update_sync_state(**kwargs):
    """Update specific sync state fields across shared cache and local fallback"""
    global _SYNC_STATE
    state = get_sync_state()
    for key, value in kwargs.items():
        if key in _DEFAULT_SYNC_STATE:
            state[key] = value
    _SYNC_STATE = state.copy()
    _write_sync_state_cache(state)


def get_sync_state():
    """Get current sync state from shared cache (or local fallback if cache unavailable)"""
    global _SYNC_STATE
    try:
        cached = cache.get(SYNC_STATE_CACHE_KEY)
        if isinstance(cached, dict):
            merged = {**_DEFAULT_SYNC_STATE, **cached}
            if not isinstance(merged.get('errors'), list):
                merged['errors'] = []
            _SYNC_STATE = merged.copy()
            return merged
    except Exception as exc:
        logger.debug(f"Failed to read sync state from cache (using process memory): {exc}")
    return _SYNC_STATE.copy()




def csrf_failure(request, reason=""):
    """Custom CSRF failure handler used by settings.CSRF_FAILURE_VIEW."""
    payload = {
        "detail": "CSRF verification failed.",
        "reason": reason or "CSRF token missing or incorrect.",
    }

    if request.path.startswith("/api/"):
        return JsonResponse(payload, status=403)

    return HttpResponse("CSRF verification failed.", status=403)




# ============================================================
# JWT TOKEN GENERATION - Custom helper with role information
# ============================================================

def generate_tokens_with_role(user):
    """
    Generate JWT tokens (access and refresh) with user role information.
    
    This uses MyTokenObtainPairSerializer to ensure role/current_role is included.
    Required for multi-role system where current_role must be in JWT.
    
    Args:
        user: User instance
        
    Returns:
        dict with 'access_token' and 'refresh_token' keys
    """
    refresh = RefreshToken.for_user(user)
    # Add user fields to tokens using the serializer's method
    MyTokenObtainPairSerializer._add_user_fields(refresh, user)
    MyTokenObtainPairSerializer._add_user_fields(refresh.access_token, user)
    
    return {
        'access_token': str(refresh.access_token),
        'refresh_token': str(refresh)
    }




