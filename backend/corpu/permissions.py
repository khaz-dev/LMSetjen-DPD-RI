import hmac
import os
from django.conf import settings
from rest_framework import permissions
from .models import CorpuRoleAssignment


def is_super_admin_user(user):
    if not user or not user.is_authenticated:
        return False
    if getattr(user, 'is_superuser', False) or getattr(user, 'is_staff', False):
        return True
    admin_profile = getattr(user, 'admin', None)
    return bool(admin_profile and getattr(admin_profile, 'is_super_admin', False))


def has_corpu_role(user, role_types):
    if not user or not user.is_authenticated:
        return False
    if is_super_admin_user(user):
        return True
    if isinstance(role_types, str):
        role_types = [role_types]
    return CorpuRoleAssignment.objects.filter(
        user=user,
        role_type__in=role_types,
        is_active=True,
    ).exists()


class IsSuperAdminOrAdminForCorpu(permissions.BasePermission):
    """
    Akses penuh pengelolaan Corpu Governance & Master Data untuk Super Admin / Admin aktif.
    """
    message = 'Akses Admin / Super Admin diperlukan untuk mengelola tata kelola & master data Corpu.'

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        if is_super_admin_user(request.user):
            return True
        has_admin = getattr(request.user, 'is_admin', False) or getattr(request.user, 'role', None) == 'admin'
        current_role = getattr(request.user, 'current_role', None)
        return bool(has_admin and (not current_role or current_role == 'admin'))


class IsSuperAdminOnly(permissions.BasePermission):
    """
    Khusus Super Admin (misal penunjukan Dewan Pengarah, PPK, CLO, Kelompok Keahlian).
    """
    message = 'Hanya Super Admin yang berwenang menetapkan peran tata kelola ASN Corpu.'

    def has_permission(self, request, view):
        return is_super_admin_user(request.user)


class IsHCDPManager(permissions.BasePermission):
    """
    Akses pengelolaan HCDP Tingkat Instansi:
    Admin aktif / Super Admin, atau user dengan peran Dewan Pengarah, CLO, atau PPK.
    """
    message = 'Akses Dewan Pengarah, CLO, PPK, atau Admin diperlukan untuk mengelola HCDP Instansi.'

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        if is_super_admin_user(request.user):
            return True
        has_admin = getattr(request.user, 'is_admin', False) or getattr(request.user, 'role', None) == 'admin'
        current_role = getattr(request.user, 'current_role', None)
        if has_admin and (not current_role or current_role == 'admin'):
            return True
        return has_corpu_role(request.user, ['DEWAN_PENGARAH', 'CLO', 'PPK'])


class IsIDPVerifier(permissions.BasePermission):
    """
    Akses verifikasi & rekapitulasi IDP (Formulir 2):
    Kelompok Keahlian, CLO, Dewan Pengarah, atau Admin aktif / Super Admin.
    """
    message = 'Akses Kelompok Keahlian, CLO, atau Admin diperlukan untuk memverifikasi IDP.'

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        if is_super_admin_user(request.user):
            return True
        has_admin = getattr(request.user, 'is_admin', False) or getattr(request.user, 'role', None) == 'admin'
        current_role = getattr(request.user, 'current_role', None)
        if has_admin and (not current_role or current_role == 'admin'):
            return True
        return has_corpu_role(request.user, ['KELOMPOK_KEAHLIAN', 'CLO', 'DEWAN_PENGARAH'])


class IsCorpuMember(permissions.BasePermission):
    """
    Akses untuk setiap pejabat/tim pelaksana ASN Corpu (Dewan Pengarah, PPK, CLO, Kelompok Keahlian)
    atau Admin aktif / Super Admin.
    """
    message = 'Akses anggota tata kelola ASN Corpu diperlukan.'

    def has_permission(self, request, view):
        if not request.user or not request.user.is_authenticated:
            return False
        if is_super_admin_user(request.user):
            return True
        has_admin = getattr(request.user, 'is_admin', False) or getattr(request.user, 'role', None) == 'admin'
        current_role = getattr(request.user, 'current_role', None)
        if has_admin and (not current_role or current_role == 'admin'):
            return True
        return has_corpu_role(request.user, ['DEWAN_PENGARAH', 'PPK', 'CLO', 'KELOMPOK_KEAHLIAN'])


class IsKMBridgeAuthorized(permissions.BasePermission):
    """
    Mengizinkan akses read-only (GET/HEAD/OPTIONS) melalui Service Token server-to-server
    (header `X-KM-Service-Token` atau `Authorization: ApiKey <token>`) untuk aplikasi KMSetjen DPD RI,
    atau akses penuh anggota tata kelola Corpu via JWTAuthentication.
    """
    message = 'Token layanan KMSetjen atau akses anggota tata kelola ASN Corpu diperlukan.'

    def has_permission(self, request, view):
        if request.method in permissions.SAFE_METHODS:
            configured = (
                getattr(settings, 'KM_BRIDGE_SERVICE_TOKEN', '')
                or os.environ.get('KM_BRIDGE_SERVICE_TOKEN', '')
            ).strip()
            if configured:
                provided = (request.headers.get('X-KM-Service-Token') or '').strip()
                if not provided:
                    auth_hdr = (request.headers.get('Authorization') or '').strip()
                    if auth_hdr.lower().startswith('apikey '):
                        provided = auth_hdr[7:].strip()
                if provided and hmac.compare_digest(provided, configured):
                    return True
        return IsCorpuMember().has_permission(request, view)
