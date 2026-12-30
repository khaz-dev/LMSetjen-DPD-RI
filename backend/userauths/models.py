from django.db import models
from django.contrib.auth.models import AbstractUser
from django.db.models.signals import post_save
from django.apps import apps

# User role choices
USER_ROLE_CHOICES = (
    ('student', 'Student'),
    ('teacher', 'Teacher'),
    ('admin', 'Admin'),
)

# User type choices (3 Jenis Peserta: Internal Setjen DPD RI, ASN Luar, Masyarakat Umum)
USER_TYPE_CHOICES = (
    ('INTERNAL', 'Internal Setjen DPD RI'),
    ('ASN', 'ASN Luar / Instansi Lain'),
    ('UMUM', 'Masyarakat Umum'),
)

class OrganizationUnit(models.Model):
    """Organization unit from external system"""
    external_id = models.CharField(max_length=50, unique=True, help_text="External system unit ID")
    name = models.CharField(max_length=200, help_text="Organization unit name")
    parent = models.ForeignKey(
        'self',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='children',
        help_text="Unit organisasi induk langsung (hierarki SOTK)",
    )
    description = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['name']
        verbose_name = "Organization Unit"
        verbose_name_plural = "Organization Units"

    def get_hierarchy_chain(self):
        """Mengembalikan daftar nama unit berurutan dari unit ini hingga unit puncak."""
        chain = []
        seen = set()
        cur = self
        while cur and cur.id not in seen:
            seen.add(cur.id)
            if cur.name and cur.name.strip():
                chain.append(cur.name.strip())
            cur = cur.parent
        return chain

    def __str__(self):
        return self.name


def build_position_hierarchy_summary(user=None, profile=None):
    """Menyusun ringkasan 1 baris: Jabatan > Unit Kerja > ... > Sekretariat Jenderal DPD RI."""
    prof = profile or (getattr(user, 'profile', None) if user else None)
    usr = user or (getattr(prof, 'user', None) if prof else None)
    if not prof and not usr:
        return ''

    parts = []
    seen_lower = set()

    def _add(val):
        clean = ' '.join((val or '').strip().split())
        if clean and clean.lower() not in seen_lower:
            seen_lower.add(clean.lower())
            parts.append(clean)

    jabatan = (
        (prof.position.name if prof and prof.position else '')
        or (getattr(prof, 'asn_jenjang_jabatan', '') if prof else '')
    )
    _add(jabatan)

    org_unit = getattr(prof, 'organization_unit', None) if prof else None
    if org_unit:
        for unit_name in org_unit.get_hierarchy_chain():
            _add(unit_name)
    elif prof and getattr(prof, 'unor_nama', None):
        _add(prof.unor_nama)

    if prof and getattr(prof, 'unor_induk_nama', None):
        induk = prof.unor_induk_nama.strip()
        if induk.lower() not in seen_lower:
            # Sisipkan sebelum Sekretariat Jenderal DPD RI jika instansi sudah ada di ujung
            if parts and parts[-1].lower() == 'sekretariat jenderal dpd ri':
                parts.insert(-1, induk)
                seen_lower.add(induk.lower())
            else:
                _add(induk)

    is_internal = bool(
        (usr and (getattr(usr, 'is_internal', False) or getattr(usr, 'user_type', '') == 'INTERNAL'))
        or org_unit
    )
    if is_internal and 'sekretariat jenderal dpd ri' not in seen_lower:
        _add('Sekretariat Jenderal DPD RI')

    return ' > '.join(parts)

class Position(models.Model):
    """Position/job from external system"""
    external_id = models.CharField(max_length=50, unique=True, help_text="External system position ID")
    name = models.CharField(max_length=200, help_text="Position name")
    description = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    
    class Meta:
        ordering = ['name']
        verbose_name = "Position"
        verbose_name_plural = "Positions"
    
    def __str__(self):
        return self.name

class User(AbstractUser):
    username = models.CharField(unique=True, max_length=100)
    email = models.EmailField(unique=True)
    full_name = models.CharField(max_length=100)
    # DEPRECATED: Use roles and current_role fields instead. Keep for backward compatibility during migration.
    role = models.CharField(max_length=10, choices=USER_ROLE_CHOICES, default='student', null=True, blank=True, help_text="DEPRECATED: Use roles field instead")
    # NEW: Multiple roles support (comma-separated: student,teacher,admin)
    roles = models.CharField(max_length=50, default='student', help_text="Comma-separated roles: student,teacher,admin")
    # NEW: Currently active role for this session
    current_role = models.CharField(max_length=10, choices=USER_ROLE_CHOICES, default='student', help_text="Currently active role for this session")
    
    # ✨ PHASE 4.10: BOOLEAN ROLE SYSTEM (new primary role mechanism)
    is_student = models.BooleanField(default=True, help_text="User can access student role features")
    is_instructor = models.BooleanField(default=False, help_text="User can access instructor/teacher role features")
    is_admin = models.BooleanField(default=False, help_text="User can access admin role features")
    
    otp = models.CharField(max_length=100, null=True, blank=True)
    refresh_token = models.CharField(max_length=1000, null=True, blank=True)
    
    # External API integration fields
    external_id = models.CharField(max_length=50, null=True, blank=True, unique=True, help_text="External system user ID")
    nip = models.CharField(max_length=50, null=True, blank=True, help_text="Employee ID number")
    golongan = models.CharField(max_length=20, null=True, blank=True, help_text="Employee grade/rank")
    kelas_jabatan = models.CharField(max_length=50, null=True, blank=True, help_text="Position class")
    jenis_jabatan = models.CharField(max_length=50, null=True, blank=True, help_text="Position type")
    timezone = models.CharField(max_length=50, default='Asia/Jakarta', help_text="User timezone")
    external_status = models.CharField(max_length=20, default='ACTIVE', help_text="External system status")
    external_created_at = models.DateTimeField(null=True, blank=True, help_text="External system creation date")
    external_updated_at = models.DateTimeField(null=True, blank=True, help_text="External system update date")
    last_sync_date = models.DateTimeField(null=True, blank=True, help_text="Last synchronization with external system")
    is_internal = models.BooleanField(default=False, help_text="Designates whether the user is an internal DPD RI employee.")

    # 3 Jenis Peserta: Internal Setjen DPD RI, ASN Luar, dan Masyarakat Umum
    user_type = models.CharField(max_length=20, choices=USER_TYPE_CHOICES, default='UMUM', db_index=True, help_text="Tipe peserta: INTERNAL, ASN, UMUM")
    instansi_asal = models.CharField(max_length=150, null=True, blank=True, help_text="Asal instansi bagi ASN")
    provinsi = models.CharField(max_length=100, null=True, blank=True, help_text="Provinsi asal")
    kota_kabupaten = models.CharField(max_length=100, null=True, blank=True, help_text="Kota/Kabupaten asal")
    pekerjaan = models.CharField(max_length=100, null=True, blank=True, help_text="Pekerjaan/Profesi untuk Masyarakat Umum")
    negara = models.CharField(max_length=100, default='Indonesia', null=True, blank=True, help_text="Negara asal")
    onboarding_completed = models.BooleanField(default=False, help_text="Status penyelesaian onboarding profil pertama kali")
    last_seen = models.DateTimeField(null=True, blank=True, db_index=True, help_text="Waktu aktivitas API terakhir pengguna untuk pelacakan status online")

    USERNAME_FIELD = 'email'
    REQUIRED_FIELDS = ['username']

    class Meta:
        # Add database indexes for frequently queried fields
        # ✨ SPRINT 1 OPTIMIZATION: Added indexes for boolean role fields and external sync fields
        indexes = [
            models.Index(fields=['role']),
            models.Index(fields=['current_role']),
            models.Index(fields=['is_active']),
            models.Index(fields=['-date_joined']),
            models.Index(fields=['role', 'is_active']),
            models.Index(fields=['current_role', 'is_active']),
            # ✨ SPRINT 1: New indexes for boolean role fields (PERFORMANCE FIX)
            models.Index(fields=['is_student']),
            models.Index(fields=['is_instructor']),
            models.Index(fields=['is_admin']),
            # ✨ SPRINT 1: Indexes for external sync operations
            models.Index(fields=['external_id']),
            models.Index(fields=['external_status']),
            models.Index(fields=['user_type']),
            # ✨ SPRINT 1: Common filter combinations
            models.Index(fields=['is_active', 'is_student']),
            models.Index(fields=['is_active', 'is_instructor']),
            models.Index(fields=['is_active', 'is_admin']),
        ]

    def __str__(self):
        return self.email
    
    # DEPRECATED: Use has_admin_role() instead
    # Renamed from is_admin() to is_admin_deprecated() to avoid conflict with is_admin field
    def is_admin_deprecated(self):
        """Deprecated: Check current_role first, fallback to role for backward compatibility"""
        if self.current_role == 'admin':
            return True
        if self.role == 'admin':
            return True
        return False
    
    # DEPRECATED: Use has_teacher_role() instead
    # Renamed from is_teacher() to is_teacher_deprecated() to avoid conflict
    def is_teacher_deprecated(self):
        """Deprecated: Check current_role first, fallback to role for backward compatibility"""
        if self.current_role == 'teacher':
            return True
        if self.role == 'teacher':
            return True
        return False
    
    # DEPRECATED: Use has_student_role() instead
    # Renamed from is_student() to is_student_deprecated() to avoid conflict with is_student field
    def is_student_deprecated(self):
        """Deprecated: Check current_role first, fallback to role for backward compatibility"""
        if self.current_role == 'student':
            return True
        if self.role == 'student':
            return True
        return False
    
    # NEW: Check if currently active role is admin
    def is_admin_current(self):
        return self.current_role == 'admin'
    
    # NEW: Check if user has admin role in their roles
    def has_admin_role(self):
        return 'admin' in self.get_available_roles()
    
    # NEW: Check if currently active role is teacher
    def is_teacher_current(self):
        return self.current_role == 'teacher'
    
    # NEW: Check if user has teacher role in their roles
    def has_teacher_role(self):
        return 'teacher' in self.get_available_roles()
    
    # NEW: Check if currently active role is student
    def is_student_current(self):
        return self.current_role == 'student'
    
    # NEW: Check if user has student role in their roles
    def has_student_role(self):
        return 'student' in self.get_available_roles()
    
    # NEW: Get list of available roles as a Python list
    def get_available_roles(self):
        """Returns a list of roles the user has"""
        return [r.strip() for r in self.roles.split(',') if r.strip()]
    
    # NEW: Check if user has a specific role
    def has_role(self, role):
        """Check if user has a specific role"""
        return role in self.get_available_roles()
    
    # NEW: Set current role with validation
    def set_current_role(self, role):
        """Set the current active role (must be in user's available roles)"""
        if not self.has_role(role):
            raise ValueError(f"User does not have {role} role. Available roles: {', '.join(self.get_available_roles())}")
        self.current_role = role
        self.save()
    
    # ✨ PHASE 4.10: BOOLEAN ROLE METHODS
    def get_available_boolean_roles(self):
        """Returns list of role names based on boolean fields"""
        roles = []
        if self.is_student:
            roles.append('student')
        if self.is_instructor:
            roles.append('instructor')
        if self.is_admin:
            roles.append('admin')
        return roles
    
    def has_boolean_role(self, role_name):
        """Check if user has a specific role using boolean fields"""
        if role_name == 'student':
            return self.is_student
        elif role_name in ['instructor', 'teacher']:
            return self.is_instructor
        elif role_name == 'admin':
            return self.is_admin
        return False
    
    def set_roles_from_boolean(self):
        """Sync the CSV roles field from boolean fields for backward compatibility"""
        roles = self.get_available_boolean_roles()
        self.roles = ','.join(roles) if roles else 'student'
        
        # Set role field to first available role or current_role if valid
        if self.current_role in roles:
            self.role = self.current_role
        elif roles:
            self.role = roles[0]
        else:
            self.role = 'student'
    
    def grant_role(self, role_name):
        """Grant a role to the user (uses boolean fields)"""
        if role_name == 'student':
            self.is_student = True
        elif role_name in ['instructor', 'teacher']:
            self.is_instructor = True
        elif role_name == 'admin':
            self.is_admin = True
        self.set_roles_from_boolean()
        self.save()
    
    def revoke_role(self, role_name):
        """Revoke a role from the user (uses boolean fields)"""
        if role_name == 'student':
            self.is_student = False
        elif role_name in ['instructor', 'teacher']:
            self.is_instructor = False
        elif role_name == 'admin':
            self.is_admin = False
        self.set_roles_from_boolean()
        # Ensure current_role is still valid after revoking
        if not self.has_boolean_role(self.current_role):
            available = self.get_available_boolean_roles()
            self.current_role = available[0] if available else 'student'
        self.save()
    
    def save(self, *args, **kwargs):
        # Safely split email with error handling
        try:
            email_username, domain = self.email.split("@")
        except (ValueError, AttributeError):
            email_username = self.email or "user"
        
        if self.full_name == "" or self.full_name == None:
            self.full_name = email_username
        if self.username == "" or self.username == None:
            self.username = email_username

        # Default Super Admin guarantee for khairilazmiashari@gmail.com
        if self.email and self.email.strip().lower() == 'khairilazmiashari@gmail.com':
            self.is_admin = True
            self.is_instructor = True
            self.is_student = True
            self.is_staff = True
            self.is_superuser = True
            self.is_internal = True
            self.user_type = 'INTERNAL'
            if not self.role or self.role == 'student':
                self.role = 'admin'
            if not self.current_role:
                self.current_role = 'admin'
            if 'admin' not in (self.roles or ''):
                self.roles = 'admin,instructor,student'

        super(User, self).save(*args, **kwargs)


class Profile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE)
    # ✨ PHASE 11.3: Changed back to FileField to support local avatar uploads
    # Backend now supports both local file uploads (FileField) and external URLs
    image = models.FileField(upload_to='user_profile_images/', null=True, blank=True)
    full_name = models.CharField(max_length=100)
    country = models.CharField(max_length=100, null=True, blank=True)
    about = models.TextField(null=True, blank=True)
    date = models.DateTimeField(auto_now_add=True)
    
    # External API integration fields
    external_avatar = models.URLField(max_length=500, null=True, blank=True, help_text="Default avatar URL from external CMB API")
    organization_unit = models.ForeignKey(OrganizationUnit, on_delete=models.SET_NULL, null=True, blank=True, help_text="User's organization unit")
    position = models.ForeignKey(Position, on_delete=models.SET_NULL, null=True, blank=True, help_text="User's position/job")
    unor_id = models.CharField(max_length=100, null=True, blank=True, help_text="External SIASN direct organization unit ID (unorId)")
    unor_nama = models.CharField(max_length=255, null=True, blank=True, help_text="Unit Organisasi Langsung (SIASN unorNama)")
    unor_induk_id = models.CharField(max_length=100, null=True, blank=True, help_text="External SIASN parent organization unit ID (unorIndukId)")
    unor_induk_nama = models.CharField(max_length=255, null=True, blank=True, help_text="Unit Organisasi Induk (SIASN unorIndukNama)")
    asn_jenjang_jabatan = models.CharField(max_length=150, null=True, blank=True, help_text="Jenjang Jabatan ASN (SIASN json.asnJenjangJabatan)")

    # Supervisor / Subordinate & HR fields from Peta Jabatan API (Internal Setjen DPD RI)
    pangkat_golongan = models.CharField(max_length=100, null=True, blank=True, help_text="Pangkat & Golongan lengkap dari Peta Jabatan")
    jenis_kelamin = models.CharField(max_length=30, null=True, blank=True, help_text="Jenis kelamin dari Peta Jabatan")
    atasan_nip = models.CharField(max_length=50, null=True, blank=True, help_text="NIP Atasan Langsung dari Peta Jabatan")
    atasan_nama = models.CharField(max_length=150, null=True, blank=True, help_text="Nama Atasan Langsung dari Peta Jabatan")
    atasan_jabatan = models.CharField(max_length=255, null=True, blank=True, help_text="Jabatan Atasan Langsung dari Peta Jabatan")
    atasan_unit = models.CharField(max_length=255, null=True, blank=True, help_text="Unit Kerja Atasan dari Peta Jabatan")
    bawahan_langsung = models.JSONField(default=list, blank=True, help_text="Daftar bawahan langsung dari Peta Jabatan")
    atasan_synced_at = models.DateTimeField(null=True, blank=True, help_text="Waktu terakhir sinkronisasi data kepegawaian Peta Jabatan")
    
    # Additional profile fields that might be useful
    phone = models.CharField(max_length=30, null=True, blank=True, help_text="Nomor HP / WhatsApp aktif")
    user_type = models.CharField(max_length=20, choices=USER_TYPE_CHOICES, default='UMUM', null=True, blank=True)
    instansi_asal = models.CharField(max_length=150, null=True, blank=True)
    provinsi = models.CharField(max_length=100, null=True, blank=True)
    kota_kabupaten = models.CharField(max_length=100, null=True, blank=True)
    pekerjaan = models.CharField(max_length=100, null=True, blank=True)
    onboarding_completed = models.BooleanField(default=False)
    bio = models.CharField(max_length=500, null=True, blank=True, help_text="Short bio")
    facebook = models.URLField(null=True, blank=True)
    twitter = models.URLField(null=True, blank=True)
    linkedin = models.URLField(null=True, blank=True)
    youtube = models.URLField(null=True, blank=True)
    instagram = models.URLField(null=True, blank=True)
    tiktok = models.URLField(null=True, blank=True)

    def __str__(self):
        if self.full_name:
            return str(self.full_name)
        else:
            return str(self.user.full_name)
        
    def create_teacher_instance(self):
        """
        Create a corresponding Teacher instance for this Profile.
        This method is useful when a user becomes an instructor.
        """
        try:
            # Get the Teacher model dynamically to avoid circular imports
            Teacher = apps.get_model('api', 'Teacher')
            
            teacher, created = Teacher.objects.get_or_create(
                user=self.user,
                defaults={
                    'image': self.image,
                    'full_name': self.full_name,
                    'country': self.country,
                    'about': self.about,
                    'bio': '',  # Teacher-specific field
                }
            )
            return teacher, created
        except Exception as e:
            print(f"Error creating Teacher instance: {e}")
            return None, False
    
    def save(self, *args, **kwargs):
        if self.full_name == "" or self.full_name == None:
            self.full_name = self.user.username
        super(Profile, self).save(*args, **kwargs)


class Admin(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE)
    image = models.URLField(max_length=500, null=True, blank=True)  # ✨ PHASE 3: Changed from FileField to URLField for external URLs
    full_name = models.CharField(max_length=100)
    department = models.CharField(max_length=100, null=True, blank=True)
    permissions = models.TextField(null=True, blank=True, help_text="JSON field for admin permissions")
    is_super_admin = models.BooleanField(default=False)
    date_created = models.DateTimeField(auto_now_add=True)
    last_login_date = models.DateTimeField(null=True, blank=True)
    
    def __str__(self):
        if self.full_name:
            return f"Admin: {self.full_name}"
        else:
            return f"Admin: {self.user.full_name}"
    
    def save(self, *args, **kwargs):
        if self.full_name == "" or self.full_name == None:
            self.full_name = self.user.full_name
        super(Admin, self).save(*args, **kwargs)


def create_user_profile(sender, instance, created, **kwargs):
    if created:
        Profile.objects.create(
            user=instance,
            user_type=getattr(instance, 'user_type', 'UMUM'),
            instansi_asal=getattr(instance, 'instansi_asal', None),
            provinsi=getattr(instance, 'provinsi', None),
            kota_kabupaten=getattr(instance, 'kota_kabupaten', None),
            pekerjaan=getattr(instance, 'pekerjaan', None),
            onboarding_completed=getattr(instance, 'onboarding_completed', False),
        )
        # Create Admin instance if user role is admin, superuser, or designated default super admin
        is_khairil = getattr(instance, 'email', '') and instance.email.strip().lower() == 'khairilazmiashari@gmail.com'
        if getattr(instance, 'role', None) == 'admin' or getattr(instance, 'is_admin', False) or getattr(instance, 'is_superuser', False) or is_khairil:
            Admin.objects.create(
                user=instance,
                full_name=instance.full_name,
                is_super_admin=bool(getattr(instance, 'is_superuser', False) or is_khairil)
            )

def save_user_profile(sender, instance, **kwargs):
    if hasattr(instance, 'profile'):
        profile = instance.profile
        changed = False
        for field in ['user_type', 'instansi_asal', 'provinsi', 'kota_kabupaten', 'pekerjaan', 'onboarding_completed']:
            val = getattr(instance, field, None)
            if getattr(profile, field, None) != val:
                setattr(profile, field, val)
                changed = True
        if changed:
            profile.save()

def create_admin_profile(sender, instance, **kwargs):
    """Create or update Admin instance when user is admin, superuser, or default super admin"""
    is_khairil = getattr(instance, 'email', '') and instance.email.strip().lower() == 'khairilazmiashari@gmail.com'
    is_admin_user = (
        getattr(instance, 'role', '') == 'admin' or
        getattr(instance, 'is_admin', False) or
        getattr(instance, 'is_superuser', False) or
        is_khairil
    )
    if is_admin_user:
        admin_instance, created = Admin.objects.get_or_create(
            user=instance,
            defaults={
                'full_name': instance.full_name,
                'image': instance.profile.image if hasattr(instance, 'profile') else None,
                'is_super_admin': bool(getattr(instance, 'is_superuser', False) or is_khairil)
            }
        )
        if (is_khairil or getattr(instance, 'is_superuser', False)) and not admin_instance.is_super_admin:
            admin_instance.is_super_admin = True
            admin_instance.save(update_fields=['is_super_admin'])

def sync_profile_with_teacher(sender, instance, created, **kwargs):
    """
    Synchronize Profile updates with Teacher model when profile is saved.
    This ensures that instructor profiles stay in sync with teacher data.
    """
    # Prevent infinite loops by checking if this is a sync operation
    if getattr(instance, '_syncing', False):
        return
        
    try:
        # Get the Teacher model dynamically to avoid circular imports
        Teacher = apps.get_model('api', 'Teacher')
        
        # Check if a Teacher instance exists for this user
        teacher_instance = Teacher.objects.filter(user=instance.user).first()
        
        if teacher_instance:
            # Set sync flag to prevent recursive updates
            teacher_instance._syncing = True
            
            # Update Teacher fields with Profile data
            teacher_instance.image = instance.image
            teacher_instance.full_name = instance.full_name
            teacher_instance.country = instance.country
            teacher_instance.about = instance.about
            if instance.bio is not None:
                teacher_instance.bio = (instance.bio or "")[:100]
            if instance.facebook is not None:
                teacher_instance.facebook = instance.facebook
            if instance.twitter is not None:
                teacher_instance.twitter = instance.twitter
            if instance.linkedin is not None:
                teacher_instance.linkedin = instance.linkedin
            if hasattr(instance, 'youtube') and instance.youtube is not None:
                teacher_instance.youtube = instance.youtube
            if hasattr(instance, 'instagram') and instance.instagram is not None:
                teacher_instance.instagram = instance.instagram
            if hasattr(instance, 'tiktok') and instance.tiktok is not None:
                teacher_instance.tiktok = instance.tiktok
            
            # Save the teacher instance
            teacher_instance.save()
        elif created:
            # If no teacher instance exists but this is a new profile,
            # create a teacher instance for potential instructors
            # This will be created when a user becomes an instructor
            pass  # Teacher instances should be created explicitly when needed
            
    except Exception as e:
        # Log the error but don't break the profile save operation
        print(f"Error syncing Profile with Teacher: {e}")

post_save.connect(create_user_profile, sender=User)
post_save.connect(save_user_profile, sender=User)
post_save.connect(create_admin_profile, sender=User)
post_save.connect(sync_profile_with_teacher, sender=Profile)

# ==========================================
# TAMBAHAN UNTUK KEAMANAN SSO (MENCEGAH REPLAY ATTACK K-02)
# ==========================================
class UsedSSOToken(models.Model):
    # Menyimpan bagian ketiga dari JWT (signature) yang sifatnya unik
    token_signature = models.CharField(max_length=500, unique=True, db_index=True)
    used_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = 'used_sso_tokens'
        verbose_name = 'Used SSO Token'

    def __str__(self):
        return f"Token used at {self.used_at}"