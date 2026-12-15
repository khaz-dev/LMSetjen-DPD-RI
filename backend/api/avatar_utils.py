"""
Centralized Profile Avatar URL Resolution Utility.
Priority:
1. Uploaded LMS profile photo (profile.image), if valid and non-placeholder
2. Synced external employee photo (profile.external_avatar)
3. None (frontend renders initials fallback)
"""

INVALID_AVATAR_PLACEHOLDERS = frozenset({
    "",
    "default-user.jpg",
    "default.jpg",
    "placeholder.jpg",
    "default-avatar.jpg",
    "default-profile.jpg",
    "no-image.jpg",
    "/media/default-user.jpg",
    "media/default-user.jpg",
    "null",
    "undefined",
    "none",
})


def resolve_profile_avatar_url(profile=None, request=None, user=None):
    """
    Resolve the effective avatar URL for a User or Profile.

    Args:
        profile: Profile instance (optional if `user` is passed)
        request: DRF/Django HttpRequest for building absolute media URIs (optional)
        user: User instance (optional, used to look up `user.profile` if `profile` is None)

    Returns:
        str | None: Resolved avatar URL or None
    """
    if profile is None and user is not None:
        try:
            profile = getattr(user, "profile", None)
        except Exception:
            profile = None

    if profile is None:
        return None

    # 1. Primary: manually uploaded LMS photo (profile.image)
    raw_image = getattr(profile, "image", None)
    if raw_image:
        try:
            url = raw_image.url
        except Exception:
            url = str(raw_image)

        if url:
            url_str = str(url).strip()
            if url_str and url_str.lower() not in INVALID_AVATAR_PLACEHOLDERS:
                if (
                    url_str.startswith("http://")
                    or url_str.startswith("https://")
                    or url_str.startswith("data:image/")
                ):
                    return url_str
                if not url_str.startswith("/"):
                    url_str = f"/media/{url_str}"
                if request is not None:
                    try:
                        return request.build_absolute_uri(url_str)
                    except Exception:
                        return url_str
                return url_str

    # 2. Fallback: synced employee photo from external API (profile.external_avatar)
    ext_avatar = getattr(profile, "external_avatar", None)
    if ext_avatar:
        ext_url = str(ext_avatar).strip()
        if ext_url and ext_url.lower() not in INVALID_AVATAR_PLACEHOLDERS:
            if ext_url.startswith("http://") or ext_url.startswith("https://"):
                return ext_url
            if ext_url.startswith("/"):
                if request is not None:
                    try:
                        return request.build_absolute_uri(ext_url)
                    except Exception:
                        return ext_url
                return ext_url

    return None


def resolve_user_position_name(user):
    """Return user's current position name from profile.position or user.jenis_jabatan."""
    if not user:
        return None
    try:
        profile = getattr(user, "profile", None)
        pos = getattr(profile, "position", None) if profile else None
        if pos:
            name = getattr(pos, "name", None) or getattr(pos, "title", None) or str(pos)
            if name and str(name).strip():
                return str(name).strip()
        jenis = getattr(user, "jenis_jabatan", None)
        if jenis and str(jenis).strip():
            return str(jenis).strip()
    except Exception:
        pass
    return None


def resolve_user_organization_name(user):
    """Return user's direct unit name from profile.unor_nama or profile.organization_unit."""
    if not user:
        return None
    try:
        profile = getattr(user, "profile", None)
        if not profile:
            return None
        unor_nama = getattr(profile, "unor_nama", None)
        if unor_nama and str(unor_nama).strip():
            return str(unor_nama).strip()
        org_unit = getattr(profile, "organization_unit", None)
        if org_unit:
            name = getattr(org_unit, "name", None) or str(org_unit)
            if name and str(name).strip():
                return str(name).strip()
    except Exception:
        pass
    return None
