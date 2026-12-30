from django.db import models
from django.conf import settings


# ==============================================================================
# 1. TATA KELOLA ASN CORPU (CORPU GOVERNANCE)
# ==============================================================================

CORPU_ROLE_CHOICES = (
    ('DEWAN_PENGARAH', 'Dewan Pengarah Pembelajaran'),
    ('PPK', 'Pejabat Pembina Kepegawaian (PPK)'),
    ('CLO', 'Koordinator Pembelajaran (Chief of Learning Officer)'),
    ('KELOMPOK_KEAHLIAN', 'Koordinator / Anggota Kelompok Keahlian'),
)


class CorpuRoleAssignment(models.Model):
    """
    Penugasan peran ASN Corporate University (Kepka LAN 604 & 605 Tahun 2025).
    Dikelola oleh Super Admin pada menu Corpu Governance.
    Catatan: Peran Atasan Langsung ditentukan otomatis melalui Profile.atasan_nip.
    """
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name='corpu_roles',
    )
    role_type = models.CharField(max_length=30, choices=CORPU_ROLE_CHOICES, db_index=True)
    organization_unit = models.ForeignKey(
        'userauths.OrganizationUnit',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='corpu_role_assignments',
        help_text="Unit organisasi binaan (khususnya untuk Kelompok Keahlian)",
    )
    expertise_field = models.CharField(
        max_length=150,
        blank=True,
        default='',
        help_text="Rumpun kepakaran (untuk Kelompok Keahlian)",
    )
    rumpun = models.ForeignKey(
        'JobRumpun',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='role_assignments',
        help_text="Relasi terstruktur ke Master Rumpun Jabatan",
    )
    is_chief = models.BooleanField(
        default=False,
        help_text="Menandai Koordinator Kelompok Keahlian (Chief of Group Skills)",
    )
    is_active = models.BooleanField(default=True, db_index=True)
    sk_number = models.CharField(max_length=120, blank=True, default='', help_text="Nomor SK/Surat Tugas penunjukan")
    assigned_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='assigned_corpu_roles',
    )
    notes = models.TextField(blank=True, default='')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['role_type', '-is_chief', 'user__full_name']
        verbose_name = 'Penugasan Peran Corpu'
        verbose_name_plural = 'Penugasan Peran Corpu'
        indexes = [
            models.Index(fields=['role_type', 'is_active']),
            models.Index(fields=['user', 'is_active']),
        ]

    def __str__(self):
        unit_label = f" ({self.organization_unit.name})" if self.organization_unit else ""
        return f"{self.user.full_name or self.user.username} - {self.get_role_type_display()}{unit_label}"


# ==============================================================================
# 2. MASTER DATA KOMPETENSI & IKU / RENSTRA
# ==============================================================================

COMPETENCY_CATEGORY_CHOICES = (
    ('MANAJERIAL', 'Kompetensi Manajerial'),
    ('SOSIO_KULTURAL', 'Kompetensi Sosial Kultural'),
    ('TEKNIS', 'Kompetensi Teknis'),
    ('CORE', 'Core Competency Instansi'),
    ('GENERIC', 'Generic Competency'),
)


class CompetencyDictionary(models.Model):
    """
    Kamus Kompetensi (SKJ / Standar Kompetensi Jabatan Teknis, Manajerial, Sosio-Kultural).
    Kompetensi Manajerial & Sosio-Kultural tersinkronisasi dengan PermenpanRB 38/2017 (SIMANTAP),
    sedangkan Kompetensi Teknis dikelola di Master Data Admin LMS (input manual & impor Excel/CSV).
    """
    code = models.CharField(max_length=50, unique=True, db_index=True)
    name = models.CharField(max_length=255, db_index=True)
    category = models.CharField(max_length=25, choices=COMPETENCY_CATEGORY_CHOICES, default='TEKNIS', db_index=True)
    description = models.TextField(blank=True, default='')
    target_position = models.ForeignKey(
        'userauths.Position',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='competencies',
        help_text="Jabatan spesifik (opsional)",
    )
    target_position_name = models.CharField(
        max_length=200,
        blank=True,
        default='',
        help_text="Nama jabatan/jenjang sasaran (teks bebas untuk kemudahan impor Excel/CSV)",
    )
    target_rumpuns = models.ManyToManyField(
        'JobRumpun',
        blank=True,
        related_name='competencies',
        help_text="Relasi terstruktur ke Master Rumpun Jabatan sasaran",
    )
    target_job_standards = models.ManyToManyField(
        'JobCompetencyStandard',
        blank=True,
        related_name='competencies',
        help_text="Relasi terstruktur ke Master SKJ Jabatan sasaran",
    )
    TARGET_SCOPE_CHOICES = (
        ('ALL_ASN', 'Seluruh ASN (Semua Rumpun)'),
        ('MANAJERIAL_LEADERS', 'Pejabat Struktural & Talent Pool (RMP-07)'),
        ('BY_RUMPUN_JABATAN', 'Sesuai Rumpun / Jabatan SKJ Tertaut'),
    )
    target_scope = models.CharField(
        max_length=25,
        choices=TARGET_SCOPE_CHOICES,
        default='BY_RUMPUN_JABATAN',
        db_index=True,
    )
    organization_unit = models.ForeignKey(
        'userauths.OrganizationUnit',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='competencies',
        help_text="Unit organisasi terkait (opsional)",
    )
    min_level = models.PositiveSmallIntegerField(default=1, help_text="Level standar minimal (1-5)")
    max_level = models.PositiveSmallIntegerField(default=5, help_text="Level maksimal (1-5)")
    indicators = models.TextField(blank=True, default='', help_text="Indikator perilaku / teknis")
    is_critical_col = models.BooleanField(
        default=False,
        help_text="Termasuk Critical Occupational List (COL) / Jabatan Kritis",
    )
    is_active = models.BooleanField(default=True, db_index=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_competencies',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['category', 'code']
        verbose_name = 'Kamus Kompetensi'
        verbose_name_plural = 'Kamus Kompetensi'

    def __str__(self):
        return f"[{self.code}] {self.name} ({self.get_category_display()})"


class JobRumpun(models.Model):
    """
    Master Rumpun Kepakaran Jabatan ASN Setjen DPD RI (7 Rumpun SKJ & Kustom).
    Menjadi sumber tunggal untuk pengelompokan JobCompetencyStandard (job_group)
    dan penugasan Kelompok Keahlian (CorpuRoleAssignment.expertise_field).
    """
    code = models.CharField(max_length=30, unique=True, db_index=True)
    name = models.CharField(max_length=150, unique=True, db_index=True)
    description = models.TextField(blank=True, default='')
    display_order = models.PositiveSmallIntegerField(default=1)
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['display_order', 'code', 'name']
        verbose_name = 'Master Rumpun Jabatan'
        verbose_name_plural = 'Master Rumpun Jabatan'

    def __str__(self):
        return f"[{self.code}] {self.name}"


class JobCompetencyStandard(models.Model):
    """
    Standar Kompetensi Jabatan (SKJ) Resmi per Nama Jabatan (Persesjen DPD RI No. 5 Tahun 2023).
    Menyimpan Ikhtisar Jabatan, Level Target Manajerial/Soskul/Teknis (M.01-M.08, SK.01, T.01-T.06),
    serta Persyaratan Pelatihan Jabatan.
    """
    job_title = models.CharField(max_length=255, unique=True, db_index=True)
    normalized_title = models.CharField(max_length=255, db_index=True, blank=True, default='')
    job_group = models.CharField(max_length=150, blank=True, default='', db_index=True)
    rumpun = models.ForeignKey(
        'JobRumpun',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='job_standards',
        help_text="Relasi terstruktur ke Master Rumpun Jabatan",
    )
    job_code = models.CharField(max_length=50, blank=True, default='')
    summary = models.TextField(blank=True, default='')
    competency_levels = models.JSONField(
        default=list,
        blank=True,
        help_text="Daftar {code, category, name, level} sesuai Persesjen 5/2023",
    )
    required_trainings = models.JSONField(
        default=dict,
        blank=True,
        help_text="Persyaratan pelatihan {manajerial, teknis, fungsional}",
    )
    recommended_courses = models.ManyToManyField(
        'api.Course',
        blank=True,
        related_name='skj_job_standards',
        help_text="Relasi terstruktur ke Kursus LMS untuk pelatihan jabatan",
    )
    source_regulation = models.CharField(
        max_length=200,
        default='Persesjen DPD RI No. 5 Tahun 2023',
    )
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['job_group', 'job_title']
        verbose_name = 'Standar Kompetensi Jabatan (SKJ)'
        verbose_name_plural = 'Standar Kompetensi Jabatan (SKJ)'

    def save(self, *args, **kwargs):
        import re
        self.normalized_title = re.sub(r'\s+', ' ', (self.job_title or '').strip().lower())
        super().save(*args, **kwargs)

    def __str__(self):
        return f"{self.job_title} ({self.job_group or 'SKJ'})"


IKU_LEVEL_CHOICES = (
    ('STRATEGIS', 'Sasaran Strategis Instansi (Renstra)'),
    ('PROGRAM', 'Sasaran Program'),
    ('KEGIATAN', 'Sasaran Kegiatan / IKU Unit Kerja'),
)


class UnitIKU(models.Model):
    """
    Master Data Sasaran Strategis / Indikator Kinerja Utama (IKU) Unit Kerja & Renstra.
    Digunakan sebagai dasar pertimbangan poin 2.1, 2.2, 2.3 pada Formulir 1 IDP
    dan rujukan Mandat/Sasaran Strategis pada Formulir 1 HCDP.
    """
    year = models.PositiveIntegerField(db_index=True, help_text="Tahun anggaran / Renstra")
    code = models.CharField(max_length=50, db_index=True)
    level = models.CharField(max_length=20, choices=IKU_LEVEL_CHOICES, default='KEGIATAN', db_index=True)
    organization_unit = models.ForeignKey(
        'userauths.OrganizationUnit',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='iku_list',
        help_text="Unit organisasi pemilik IKU (kosongkan jika level Instansi)",
    )
    unit_name_text = models.CharField(
        max_length=255,
        blank=True,
        default='',
        help_text="Nama unit kerja (teks referensi saat impor Excel/CSV)",
    )
    title = models.CharField(max_length=500, help_text="Uraian Sasaran Strategis / Program / Kegiatan")
    indicator_name = models.CharField(max_length=500, blank=True, default='', help_text="Indikator Kinerja Utama")
    target_value = models.CharField(max_length=120, blank=True, default='', help_text="Target kinerja (misal: 90%, 12 Dokumen)")
    parent_iku = models.ForeignKey(
        'self',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='children_iku',
        help_text="Cascading dari Sasaran Strategis/Program di atasnya",
    )
    is_active = models.BooleanField(default=True, db_index=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_ikus',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-year', 'level', 'code']
        unique_together = ('year', 'code')
        verbose_name = 'IKU & Sasaran Strategis'
        verbose_name_plural = 'IKU & Sasaran Strategis'

    def __str__(self):
        return f"[{self.year}] {self.code} - {self.title[:60]}"


# ==============================================================================
# 3. HCDP TINGKAT INSTANSI (KEPKA LAN NOMOR 604/K.1/HKM.02.2/2025)
# ==============================================================================

LEARNING_METHOD_CHOICES = (
    ('FORMAL', 'Pembelajaran Formal (Formal Learning)'),
    ('SOCIAL', 'Pembelajaran Berbasis Lingkungan Sosial (Social Learning)'),
    ('EXPERIENTIAL', 'Pembelajaran Berbasis Pengalaman (Experiential Learning)'),
)

LEARNING_PATHWAY_CHOICES = (
    # Formal Learning
    ('PENDIDIKAN_BERJENJANG', 'Pendidikan Berjenjang (Diploma/S1/S2/S3)'),
    ('PELATIHAN', 'Pelatihan (Kepemimpinan/Manajerial/Teknis/Fungsional/Soskul)'),
    ('SEMINAR_KONFERENSI', 'Seminar / Konferensi / Sarasehan'),
    ('WORKSHOP_LOKAKARYA', 'Workshop atau Lokakarya'),
    ('KURSUS', 'Kursus'),
    ('PENATARAN', 'Penataran'),
    ('BIMTEK', 'Bimbingan Teknis'),
    ('SOSIALISASI', 'Sosialisasi'),
    ('E_LEARNING', 'E-Learning'),
    ('PELATIHAN_JARAK_JAUH', 'Pelatihan Jarak Jauh'),
    # Social Learning
    ('COACHING', 'Coaching (Bundling / Independent)'),
    ('MENTORING', 'Mentoring'),
    ('KOMUNITAS_KEPAKARAN', 'Komunitas Belajar Berdasarkan Kepakaran'),
    # Experiential Learning
    ('SQUAD_TEAM', 'Squad Team'),
    ('PATOK_BANDING', 'Patok Banding'),
    ('MAGANG', 'Magang'),
    ('DETASERING', 'Detasering (Secondment)'),
    ('PERTUKARAN_ASN', 'Pertukaran ASN'),
    ('BIMBINGAN_TEMPAT_KERJA', 'Bimbingan di Tempat Kerja'),
    ('KOMUNITAS_PROBLEM_SOLVING', 'Komunitas Belajar (Problem Solving)'),
    ('OUTBOUND', 'Pembelajaran Alam Terbuka (Outbound)'),
    # Pengakuan Pembelajaran Lampau
    ('RPL', 'Rekognisi Pembelajaran Lampau (RPL)'),
)

EXECUTION_LEVEL_CHOICES = (
    ('TEKNIS', 'Level Teknis (Unit Organisasi)'),
    ('OPERASIONAL', 'Level Operasional (Lintas Unit Organisasi)'),
    ('STRATEGIS', 'Level Strategis (Instansi)'),
)


class HCDPPeriod(models.Model):
    """Dokumen Rencana Pengembangan Kompetensi Tingkat Instansi (HCDP) periode 5 tahun."""
    STATUS_CHOICES = (
        ('DRAFT', 'Draf Penyusunan'),
        ('VERIFICATION_CLO', 'Verifikasi Forum Operasional (CLO)'),
        ('APPROVED_PPK', 'Ditetapkan PPK'),
        ('ARCHIVED', 'Diarsipkan'),
    )
    title = models.CharField(max_length=255, help_text="Contoh: HCDP Setjen DPD RI 2025-2029")
    start_year = models.PositiveIntegerField()
    end_year = models.PositiveIntegerField()
    status = models.CharField(max_length=25, choices=STATUS_CHOICES, default='DRAFT', db_index=True)
    executive_summary = models.TextField(blank=True, default='', help_text="Ringkasan latar belakang & arah strategis")
    sotk_notes = models.TextField(blank=True, default='', help_text="Catatan SOTK & Struktur ASN Corpu Instansi")
    redeployment_strategy = models.TextField(
        blank=True,
        default='',
        help_text="Bab Rencana Penempatan Kembali (integrasi Manajemen Talenta)",
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='approved_hcdp_periods',
    )
    approved_at = models.DateTimeField(null=True, blank=True)
    sk_number = models.CharField(max_length=120, blank=True, default='')
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_hcdp_periods',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-start_year']
        verbose_name = 'Periode HCDP Instansi (5 Tahunan)'
        verbose_name_plural = 'Periode HCDP Instansi (5 Tahunan)'

    def __str__(self):
        return f"{self.title} ({self.start_year}-{self.end_year})"


class StrategicMandate(models.Model):
    """Formulir 1 HCDP: Alat Bantu Analisis Organisasi."""
    SCOPE_CHOICES = (
        ('NASIONAL', 'Mandat Nasional'),
        ('INSTANSI', 'Mandat Instansi'),
        ('KEDUANYA', 'Mandat Nasional & Instansi'),
    )
    hcdp_period = models.ForeignKey(HCDPPeriod, on_delete=models.CASCADE, related_name='mandates')
    iku = models.ForeignKey(UnitIKU, on_delete=models.SET_NULL, null=True, blank=True, related_name='hcdp_mandates')
    mandate_title = models.CharField(max_length=500, help_text="Mandat / Tujuan / Sasaran Strategis")
    scope = models.CharField(max_length=20, choices=SCOPE_CHOICES, default='INSTANSI')
    responsible_unit = models.ForeignKey(
        'userauths.OrganizationUnit',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='hcdp_mandates',
    )
    learning_problem = models.TextField(help_text="Strategi pencapaian melalui pembelajaran")
    non_learning_problem = models.TextField(blank=True, default='', help_text="Strategi pencapaian non-pembelajaran")
    is_center_of_excellence = models.BooleanField(default=False, help_text="Lingkup keunggulan Center of Excellence (CoE)")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['id']
        verbose_name = 'Analisis Organisasi HCDP (Formulir 1)'
        verbose_name_plural = 'Analisis Organisasi HCDP (Formulir 1)'

    def __str__(self):
        return self.mandate_title[:80]


class HCDPCompetencyNeed(models.Model):
    """Formulir 2 & 3 HCDP: Analisis Jenis, Kebutuhan, & Kesenjangan Kompetensi."""
    ASPECT_CHOICES = (
        ('PENGETAHUAN', 'Tingkat Pengetahuan'),
        ('KETERAMPILAN_PERILAKU', 'Keterampilan / Perilaku Kerja'),
    )
    mandate = models.ForeignKey(StrategicMandate, on_delete=models.CASCADE, related_name='competency_needs')
    competency = models.ForeignKey(
        CompetencyDictionary,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='hcdp_needs',
    )
    competency_name = models.CharField(max_length=255)
    competency_type = models.CharField(max_length=25, choices=COMPETENCY_CATEGORY_CHOICES, default='TEKNIS')
    target_participants = models.CharField(max_length=255, help_text="Sasaran peserta (jabatan/unit)")
    gap_description = models.TextField(blank=True, default='', help_text="Profil kesenjangan kompetensi teknis/jabatan")
    development_aspect = models.CharField(max_length=30, choices=ASPECT_CHOICES, default='PENGETAHUAN')
    recommended_method = models.CharField(max_length=20, choices=LEARNING_METHOD_CHOICES, default='FORMAL')
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['id']
        verbose_name = 'Kebutuhan Kompetensi HCDP (Formulir 2-3)'
        verbose_name_plural = 'Kebutuhan Kompetensi HCDP (Formulir 2-3)'

    def __str__(self):
        return f"{self.competency_name} ({self.get_competency_type_display()})"


class HCDPLearningProgram(models.Model):
    """Formulir 4, 5, & 6 HCDP: Desain Pembelajaran, Verifikasi CLO, & Penetapan PPK (5 Tahun)."""
    competency_need = models.ForeignKey(HCDPCompetencyNeed, on_delete=models.CASCADE, related_name='learning_programs')
    learning_objective = models.TextField(help_text="Tujuan pembelajaran")
    target_participants = models.CharField(max_length=255)
    method = models.CharField(max_length=20, choices=LEARNING_METHOD_CHOICES, default='FORMAL')
    pathway = models.CharField(max_length=40, choices=LEARNING_PATHWAY_CHOICES, default='E_LEARNING')
    content_provider = models.CharField(
        max_length=255,
        blank=True,
        default='',
        help_text="Ketersediaan konten & penyelenggara (Internal LMS, LAN, Lembaga Terakreditasi)",
    )
    linked_course = models.ForeignKey(
        'api.Course',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='hcdp_programs',
        help_text="Tautan ke kursus di LMSetjen DPD RI (jika tersedia)",
    )
    linked_forum_topic = models.ForeignKey(
        'api.ForumTopic',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='hcdp_programs',
        help_text="Tautan ke Topik Forum Komunitas Belajar LMS (Social/Experiential Learning)",
    )
    execution_level = models.CharField(max_length=20, choices=EXECUTION_LEVEL_CHOICES, default='STRATEGIS')
    yearly_targets = models.JSONField(
        default=dict,
        blank=True,
        help_text='Target peserta & jadwal per tahun, misal {"2025": 30, "2026": 45}',
    )
    planned_quarter = models.CharField(
        max_length=30,
        blank=True,
        default='',
        help_text="Jadwal triwulan pelaksanaan (Triwulan I, Triwulan II, Triwulan III, Triwulan IV, Sepanjang Tahun)",
    )
    schedule_notes = models.CharField(
        max_length=255,
        blank=True,
        default='',
        help_text="Catatan jadwal/bulan pelaksanaan",
    )
    estimated_budget = models.DecimalField(max_digits=15, decimal_places=2, default=0, help_text="Estimasi anggaran (IDR)")
    is_verified_clo = models.BooleanField(default=False)
    is_approved_ppk = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['id']
        verbose_name = 'Program Pembelajaran HCDP (Formulir 4-6)'
        verbose_name_plural = 'Program Pembelajaran HCDP (Formulir 4-6)'

    def __str__(self):
        return f"{self.competency_need.competency_name} - {self.get_pathway_display()}"


class HCDPEvaluation(models.Model):
    """Formulir 7, 8, & 9 HCDP: Evaluasi Kesesuaian, Desain Penyelenggaraan, & Pasca-Program."""
    hcdp_program = models.ForeignKey(HCDPLearningProgram, on_delete=models.CASCADE, related_name='evaluations')
    evaluation_year = models.PositiveIntegerField(db_index=True)
    # Formulir 7: Evaluasi Kesesuaian Rencana
    pathway_aligned = models.BooleanField(default=True)
    schedule_and_quota_aligned = models.BooleanField(default=True)
    budget_aligned = models.BooleanField(default=True)
    realized_participants = models.PositiveIntegerField(default=0)
    realized_budget = models.DecimalField(max_digits=15, decimal_places=2, default=0)
    # Formulir 8: Evaluasi Desain Penyelenggaraan
    objective_aligned = models.BooleanField(default=True)
    participant_aligned = models.BooleanField(default=True)
    method_aligned = models.BooleanField(default=True)
    content_aligned = models.BooleanField(default=True)
    # Formulir 9: Evaluasi Pasca Pengembangan Kompetensi & Kirkpatrick Berlapis (Level 1-4)
    org_target_description = models.TextField(blank=True, default='')
    org_realization_description = models.TextField(blank=True, default='')
    roti_or_cippo_notes = models.TextField(blank=True, default='', help_text="Catatan RoTI / CIPPO")
    follow_up_plan = models.TextField(blank=True, default='', help_text="Rencana tindak lanjut")
    kirkpatrick_l1_score = models.DecimalField(max_digits=4, decimal_places=2, null=True, blank=True, help_text="Level 1 Reaction (1.00 - 5.00)")
    kirkpatrick_l2_score = models.DecimalField(max_digits=5, decimal_places=2, null=True, blank=True, help_text="Level 2 Learning / Pre-Post Test (0 - 100)")
    kirkpatrick_l3_behavior_score = models.PositiveSmallIntegerField(null=True, blank=True, help_text="Level 3 Behavior Transfer (1-5)")
    kirkpatrick_l3_behavior_notes = models.TextField(blank=True, default='', help_text="Observasi perubahan perilaku kerja")
    kirkpatrick_l4_result_score = models.PositiveSmallIntegerField(null=True, blank=True, help_text="Level 4 Result / Dampak IKU (1-5)")
    kirkpatrick_l4_result_notes = models.TextField(blank=True, default='', help_text="Kontribusi terhadap kualitas legislasi/pengawasan/IKU")
    evaluated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='hcdp_evaluations',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-evaluation_year', 'id']
        unique_together = ('hcdp_program', 'evaluation_year')
        verbose_name = 'Evaluasi HCDP (Formulir 7-9)'
        verbose_name_plural = 'Evaluasi HCDP (Formulir 7-9)'


# ==============================================================================
# 4. IDP PEGAWAI ASN (KEPKA LAN NOMOR 605/K.1/HKM.02.2/2025)
# ==============================================================================

class IDPPeriod(models.Model):
    """Periode Tahunan Penyusunan & Evaluasi IDP Pegawai ASN."""
    year = models.PositiveIntegerField(unique=True, db_index=True)
    title = models.CharField(max_length=200, help_text="Contoh: Siklus IDP ASN Setjen DPD RI Tahun 2026")
    hcdp_period = models.ForeignKey(
        HCDPPeriod,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='idp_periods',
    )
    priority_direction = models.TextField(
        blank=True,
        default='',
        help_text="Arah Pengembangan Kompetensi Prioritas Instansi Tahun Berjalan (dari Dewan Pengarah)",
    )
    submission_start = models.DateField(null=True, blank=True)
    submission_end = models.DateField(null=True, blank=True)
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-year']
        verbose_name = 'Periode IDP Tahunan'
        verbose_name_plural = 'Periode IDP Tahunan'

    def __str__(self):
        return f"{self.year} - {self.title}"


class EmployeeIDP(models.Model):
    """
    Formulir 1 IDP Bagian A & B: Dokumen IDP Pegawai ASN per Tahun.
    Mengikuti alur status dari Penyusunan Pegawai -> Dialog Kinerja Atasan -> Kelompok Keahlian -> CLO -> SKP.
    """
    STATUS_CHOICES = (
        ('DRAFT', 'Draf Diagnosis & Usulan'),
        ('SUBMITTED_TO_SUPERVISOR', 'Menunggu Dialog Kinerja Atasan'),
        ('PERFORMANCE_DIALOG', 'Dalam Proses Dialog Kinerja'),
        ('REVISION_REQUESTED', 'Perlu Revisi Pegawai'),
        ('VERIFIED_SUPERVISOR', 'Disetujui Atasan (Menunggu Kelompok Keahlian)'),
        ('VERIFIED_EXPERT_GROUP', 'Diverifikasi Kelompok Keahlian (Menunggu CLO)'),
        ('APPROVED_CLO', 'Disetujui CLO (Siap Cascading SKP)'),
        ('ACTIVE_SKP', 'Aktif & Tertuang di SKP'),
    )

    period = models.ForeignKey(IDPPeriod, on_delete=models.CASCADE, related_name='employee_idps')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='idps')
    supervisor = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='subordinate_idps',
        help_text="Atasan langsung berdasarkan atasan_nip",
    )
    organization_unit = models.ForeignKey(
        'userauths.OrganizationUnit',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
    )
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default='DRAFT', db_index=True)

    # Bagian A: Snapshot Data Diri Pegawai saat penyusunan
    profile_snapshot = models.JSONField(default=dict, blank=True)

    # Bagian B: 5 Dasar Pertimbangan (Kode 1.1 s.d. 5.3)
    # 1. Arah Pengembangan Kompetensi Instansi
    has_org_direction = models.BooleanField(default=True)
    analysis_1_1_org_learning = models.TextField(blank=True, default='', help_text="1.1 Arah Pembelajaran Instansi terkait")
    analysis_1_2_hcdp_ref = models.TextField(blank=True, default='', help_text="1.2 Referensi Dokumen HCDP terkait")

    # 2. Indikator Kinerja Utama (IKU) Unit Kerja
    has_unit_iku = models.BooleanField(default=True)
    analysis_2_1_strategic_goal = models.TextField(blank=True, default='', help_text="2.1 Sasaran Strategis terkait")
    analysis_2_2_program_goal = models.TextField(blank=True, default='', help_text="2.2 Sasaran Program terkait")
    analysis_2_3_activity_goal = models.TextField(blank=True, default='', help_text="2.3 Sasaran Kegiatan terkait")

    # 3. Informasi Kinerja Individu
    has_individual_perf = models.BooleanField(default=True)
    analysis_3_1_current_skp = models.TextField(blank=True, default='', help_text="3.1 SKP Tahun Berjalan")
    analysis_3_2_last_eval = models.TextField(blank=True, default='', help_text="3.2 Penilaian Kinerja Terakhir")

    # 4. Informasi Kompetensi Jabatan Individu (SIMANTAP + Self-Assessment)
    has_competency_info = models.BooleanField(default=True)
    analysis_4_1_simantap_snapshot = models.JSONField(default=dict, blank=True, help_text="4.1 Snapshot Hasil Uji Kompetensi / SIMANTAP")
    analysis_4_2_self_assessment = models.JSONField(default=dict, blank=True, help_text="4.2 Hasil Self-Assessment (Manajerial, Soskul, Teknis)")

    # 5. Rencana Karier Individu
    has_career_plan = models.BooleanField(default=True)
    analysis_5_1_career_overview = models.TextField(blank=True, default='', help_text="5.1 Gambaran Rencana Karier")
    analysis_5_2_talent_info = models.TextField(blank=True, default='', help_text="5.2 Informasi Manajemen Talenta ASN")
    analysis_5_3_career_comp_need = models.TextField(blank=True, default='', help_text="5.3 Kebutuhan Bangkom Karier tambahan")

    # Persetujuan & Cascading SKP
    submitted_at = models.DateTimeField(null=True, blank=True)
    supervisor_approved_at = models.DateTimeField(null=True, blank=True)
    expert_group_verified_at = models.DateTimeField(null=True, blank=True)
    clo_approved_at = models.DateTimeField(null=True, blank=True)
    skp_expectation_notes = models.TextField(
        blank=True,
        default='',
        help_text="Ekspektasi Khusus Pimpinan pada Nilai Kompeten / Rencana Hasil Kerja SKP",
    )

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-period__year', 'user__full_name']
        unique_together = ('period', 'user')
        verbose_name = 'IDP Pegawai ASN'
        verbose_name_plural = 'IDP Pegawai ASN'

    def __str__(self):
        return f"IDP {self.period.year} - {self.user.full_name or self.user.username}"


class IDPPlanItem(models.Model):
    """
    Formulir 1 Bagian C & D + Formulir 2 Rekap: Butir Rencana Pengembangan Kompetensi dalam IDP.
    """
    PRIORITY_CHOICES = (
        ('TINGGI', 'Tinggi'),
        ('SEDANG', 'Sedang'),
        ('RENDAH', 'Rendah'),
    )
    idp = models.ForeignKey(EmployeeIDP, on_delete=models.CASCADE, related_name='plan_items')
    relevance_code = models.CharField(max_length=20, default='4.2', help_text="Kode relevansi analisis (1.1 - 5.3)")
    learning_goal = models.TextField(help_text="Tujuan pembelajaran")
    learning_output = models.TextField(help_text="Output pembelajaran yang diharapkan")
    competency_category = models.CharField(max_length=25, choices=COMPETENCY_CATEGORY_CHOICES, default='TEKNIS')
    competency = models.ForeignKey(
        CompetencyDictionary,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='idp_items',
    )
    competency_description = models.TextField(help_text="Deskripsi kompetensi yang akan dikembangkan")
    method = models.CharField(max_length=20, choices=LEARNING_METHOD_CHOICES, default='FORMAL')
    pathway = models.CharField(max_length=40, choices=LEARNING_PATHWAY_CHOICES, default='E_LEARNING')
    learning_source = models.CharField(max_length=255, blank=True, default='', help_text="Sumber pembelajaran / penyelenggara")
    linked_course = models.ForeignKey(
        'api.Course',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='idp_plan_items',
        help_text="Kursus LMS DPD RI yang dipilih (jika metode e-Learning/Pelatihan internal)",
    )
    linked_forum_topic = models.ForeignKey(
        'api.ForumTopic',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='idp_plan_items',
        help_text="Topik Forum Komunitas Belajar LMS (Social/Experiential Learning)",
    )
    hcdp_program = models.ForeignKey(
        HCDPLearningProgram,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='idp_plan_items',
    )
    planned_timeframe = models.CharField(max_length=120, help_text="Misal: Triwulan II 2026 / Mei-Juni 2026")
    proposed_level = models.CharField(max_length=20, choices=EXECUTION_LEVEL_CHOICES, default='TEKNIS')
    proposed_executor = models.CharField(max_length=200, blank=True, default='')

    # Hasil Verifikasi Kelompok Keahlian & CLO (Bagian D & Formulir 2)
    verified_method = models.CharField(max_length=20, choices=LEARNING_METHOD_CHOICES, blank=True, default='')
    verified_level = models.CharField(max_length=20, choices=EXECUTION_LEVEL_CHOICES, blank=True, default='')
    verified_executor = models.CharField(max_length=200, blank=True, default='')
    priority = models.CharField(max_length=15, choices=PRIORITY_CHOICES, default='SEDANG')
    is_verified = models.BooleanField(default=False)
    target_jp = models.PositiveIntegerField(default=0)
    realized_jp = models.PositiveIntegerField(default=0)
    is_completed = models.BooleanField(default=False)
    evidence_url = models.URLField(max_length=500, blank=True, default='', help_text="Tautan sertifikat/bukti RPL/kegiatan")
    evidence_file = models.FileField(upload_to='corpu/evidence/', null=True, blank=True, help_text="Berkas sertifikat/bukti RPL/kegiatan eksternal")
    evidence_verified = models.BooleanField(default=False)
    evidence_verified_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='verified_idp_evidences',
    )
    evidence_notes = models.TextField(blank=True, default='')

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['id']
        verbose_name = 'Butir Rencana IDP'
        verbose_name_plural = 'Butir Rencana IDP'


class IDPPerformanceDialog(models.Model):
    """Catatan Dialog Kinerja antara Pegawai ASN dan Pimpinan Unit / Atasan Langsung."""
    idp = models.ForeignKey(EmployeeIDP, on_delete=models.CASCADE, related_name='dialogs')
    scheduled_at = models.DateTimeField(null=True, blank=True)
    conducted_at = models.DateTimeField(null=True, blank=True)
    supervisor_notes = models.TextField(blank=True, default='')
    employee_notes = models.TextField(blank=True, default='')
    agreed_summary = models.TextField(blank=True, default='')
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_idp_dialogs',
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ['-created_at']
        verbose_name = 'Dialog Kinerja IDP'
        verbose_name_plural = 'Dialog Kinerja IDP'


class IDPTriwulanEvaluation(models.Model):
    """Formulir 1 Bagian E: Evaluasi Kinerja Triwulanan & Tindak Lanjut Kebutuhan Bangkom."""
    QUARTER_CHOICES = (
        (1, 'Triwulan I'),
        (2, 'Triwulan II'),
        (3, 'Triwulan III'),
        (4, 'Triwulan IV'),
    )
    idp = models.ForeignKey(EmployeeIDP, on_delete=models.CASCADE, related_name='quarterly_evaluations')
    quarter = models.PositiveSmallIntegerField(choices=QUARTER_CHOICES)
    plan_execution_alignment = models.TextField(blank=True, default='', help_text="Kesesuaian rencana pembelajaran dengan pelaksanaan")
    performance_benefit_notes = models.TextField(blank=True, default='', help_text="Kemanfaatan peningkatan kompetensi terhadap kinerja")
    follow_up_items = models.JSONField(default=list, blank=True, help_text="Daftar tindak lanjut penyesuaian kebutuhan bangkom")
    supervisor_feedback = models.TextField(blank=True, default='')
    kirkpatrick_l3_behavior_score = models.PositiveSmallIntegerField(null=True, blank=True, help_text="Skor Kirkpatrick L3 Behavior (1-5)")
    kirkpatrick_l3_notes = models.TextField(blank=True, default='', help_text="Observasi penerapan kompetensi di tempat kerja")
    kirkpatrick_l4_impact_score = models.PositiveSmallIntegerField(null=True, blank=True, help_text="Skor Kirkpatrick L4 Result (1-5)")
    kirkpatrick_l4_notes = models.TextField(blank=True, default='', help_text="Dampak peningkatan kompetensi terhadap IKU/kinerja unit")
    evaluated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['quarter']
        unique_together = ('idp', 'quarter')
        verbose_name = 'Evaluasi Triwulanan IDP'
        verbose_name_plural = 'Evaluasi Triwulanan IDP'


class ReentryDisseminationPlan(models.Model):
    """
    Pasal 7 & Bab 6.4 Persesjen HCDP: Tracker Re-entry Program & Kewajiban Diseminasi Pengetahuan
    bagi Alumni Tugas Belajar (S2/S3) dan Pelatihan Strategis.
    """
    PROGRAM_TYPE_CHOICES = (
        ('TUGAS_BELAJAR_S2', 'Tugas Belajar S2 (Magister)'),
        ('TUGAS_BELAJAR_S3', 'Tugas Belajar S3 (Doktoral)'),
        ('PELATIHAN_STRATEGIS', 'Pelatihan Strategis / Beasiswa Eksternal'),
    )
    DISSEMINATION_TYPE_CHOICES = (
        ('NARASUMBER_INTERNAL', 'Narasumber Pelatihan / Workshop Internal'),
        ('COACHING_MENTORING', 'Coaching / Mentoring Rekan Sejawat'),
        ('FORUM_KOMUNITAS', 'Berbagi di Forum Komunitas Belajar LMS'),
        ('POLICY_BRIEF', 'Penyusunan Policy Brief / Kajian Strategis'),
    )
    STATUS_CHOICES = (
        ('PLANNED', 'Direncanakan'),
        ('IN_PROGRESS', 'Sedang Berjalan'),
        ('COMPLETED', 'Selesai & Terverifikasi'),
    )

    hcdp_period = models.ForeignKey(HCDPPeriod, on_delete=models.CASCADE, related_name='reentry_plans')
    user = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name='reentry_plans')
    program_type = models.CharField(max_length=30, choices=PROGRAM_TYPE_CHOICES, default='TUGAS_BELAJAR_S2')
    institution_and_major = models.CharField(max_length=255, help_text="Perguruan Tinggi & Program Studi/Bidang")
    completion_year = models.PositiveIntegerField(help_text="Tahun lulus / selesai tugas belajar")
    target_placement_unit = models.ForeignKey(
        'userauths.OrganizationUnit',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='reentry_placements',
    )
    target_role_or_position = models.CharField(max_length=255, blank=True, default='', help_text="Rencana penempatan/jabatan berbasis kompetensi")
    dissemination_type = models.CharField(max_length=30, choices=DISSEMINATION_TYPE_CHOICES, default='NARASUMBER_INTERNAL')
    dissemination_topic = models.CharField(max_length=300, help_text="Topik/materi diseminasi pengetahuan")
    dissemination_target_date = models.DateField(null=True, blank=True)
    dissemination_status = models.CharField(max_length=20, choices=STATUS_CHOICES, default='PLANNED', db_index=True)
    linked_forum_topic = models.ForeignKey(
        'api.ForumTopic',
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='reentry_plans',
    )
    evidence_notes = models.TextField(blank=True, default='', help_text="Catatan pelaksanaan atau bukti diseminasi")
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name='created_reentry_plans',
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['-completion_year', '-created_at']
        verbose_name = 'Re-entry & Diseminasi Alumni'
        verbose_name_plural = 'Re-entry & Diseminasi Alumni'

    def __str__(self):
        return f"{self.user.full_name or self.user.username} - {self.get_program_type_display()} ({self.completion_year})"


class CorpuMandatoryCurriculum(models.Model):
    """
    Paket Kurikulum Wajib & Learning Path Onboarding ASN Setjen DPD RI.
    Dikelola oleh Admin HCDP / CLO dan ditampilkan pada Kalender & Kurikulum Wajib.
    """
    code = models.CharField(max_length=50, unique=True)
    title = models.CharField(max_length=255)
    audience = models.CharField(max_length=255, blank=True, default='', help_text="Sasaran peserta (mis. CPNS/PPPK Baru)")
    target_jp = models.PositiveIntegerField(default=10)
    description = models.TextField(blank=True, default='')
    courses = models.ManyToManyField(
        'api.Course',
        blank=True,
        related_name='mandatory_curriculums',
        help_text="Daftar kursus LMS yang tergabung dalam paket wajib ini",
    )
    display_order = models.PositiveIntegerField(default=1)
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ['display_order', 'id']
        verbose_name = 'Paket Kurikulum Wajib Corpu'
        verbose_name_plural = 'Paket Kurikulum Wajib Corpu'

    def __str__(self):
        return f"{self.code} - {self.title}"

