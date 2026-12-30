from django.db.models.signals import post_save
from django.dispatch import receiver
from django.utils import timezone
from api.models import Certificate, Course, Feedback
from userauths.models import Profile
from .models import CorpuMandatoryCurriculum, HCDPLearningProgram, IDPPlanItem, EmployeeIDP


@receiver(post_save, sender=Profile)
def sync_active_idp_on_profile_update(sender, instance, **kwargs):
    """
    Otomatis menyelaraskan atasan (supervisor), unit organisasi, dan profile_snapshot
    pada IDP aktif pegawai ketika data kepegawaian (atasan_nip / unit) diubah di Edit Profil,
    Admin Users, atau sinkronisasi SIMANTAP, agar atasan lama tidak lagi melihat dokumen bawahan.
    """
    if not instance.user_id:
        return
    try:
        from corpu.views import _resolve_supervisor_user, _build_profile_snapshot, _send_corpu_notification
        active_idps = EmployeeIDP.objects.filter(
            user_id=instance.user_id,
            status__in=('DRAFT', 'REVISION_REQUESTED', 'SUBMITTED_TO_SUPERVISOR', 'PERFORMANCE_DIALOG'),
        ).select_related('period', 'user')
        if not active_idps.exists():
            return

        new_sup = _resolve_supervisor_user(instance.user)
        new_unit = getattr(instance, 'organization_unit', None)
        new_snap = _build_profile_snapshot(instance.user)

        for idp in active_idps:
            update_fields = []
            sup_changed = False
            new_sup_id = new_sup.id if new_sup else None
            if idp.supervisor_id != new_sup_id:
                idp.supervisor = new_sup
                update_fields.append('supervisor')
                sup_changed = True
            new_unit_id = new_unit.id if new_unit else None
            if idp.organization_unit_id != new_unit_id:
                idp.organization_unit = new_unit
                update_fields.append('organization_unit')
            if idp.profile_snapshot != new_snap:
                idp.profile_snapshot = new_snap
                update_fields.append('profile_snapshot')
            if update_fields:
                idp.save(update_fields=update_fields + ['updated_at'])
                if sup_changed and new_sup and idp.status in ('SUBMITTED_TO_SUPERVISOR', 'PERFORMANCE_DIALOG'):
                    _send_corpu_notification(
                        new_sup,
                        f"Pengajuan IDP Baru: {instance.user.full_name or instance.user.username}",
                        f"Pegawai memperbarui atasan langsung dan mengajukan IDP Tahun {idp.period.year} kepada Anda.",
                    )
    except Exception:
        pass


@receiver(post_save, sender=Certificate)
def sync_idp_plan_item_on_certificate(sender, instance, **kwargs):
    """
    Otomatis memperbarui realisasi JP & status selesai pada butir rencana IDP
    ketika Pegawai memperoleh Sertifikat yang valid untuk kursus LMS yang tertaut.
    """
    if not instance.user_id or not instance.course_id:
        return
    if not instance.is_valid or instance.integrity_status == 'rejected':
        return

    related_course_ids = instance.course.get_related_course_ids() if hasattr(instance.course, 'get_related_course_ids') else {instance.course_id}
    course_jp = int(getattr(instance.course, 'total_jam_pelatihan', 0) or 0)

    items = IDPPlanItem.objects.filter(
        idp__user_id=instance.user_id,
        linked_course_id__in=related_course_ids,
    )
    for item in items:
        new_jp = max(item.realized_jp or 0, course_jp or item.target_jp or 0)
        updates = {}
        if item.realized_jp != new_jp:
            updates['realized_jp'] = new_jp
        if not item.is_completed:
            updates['is_completed'] = True
        if updates:
            IDPPlanItem.objects.filter(id=item.id).update(**updates)


_AUTO_LINK_CODE_KEYWORDS = {
    'GEN-ENV-01': ('ramah lingkungan', 'green office', 'green practice', 'paperless', 'keberlanjutan'),
    'GEN-INO-01': ('adaptasi', 'inovasi', 'design thinking'),
    'GEN-LAY-01': ('layanan unggul', 'pelayanan prima', 'berakhlak'),
    'GEN-AKR-01': ('anti korupsi', 'antikorupsi', 'gratifikasi', 'berintegritas', 'integritas'),
    'GEN-DIG-01': ('literasi digital', 'keamanan informasi', 'keamanan siber'),
    'GEN-DIG-02': ('digital mindset', 'pemerintahan digital', 'spbe'),
    'GEN-SIS-01': ('sistem informasi internal', 'e-office'),
}


def _titles_match(title_a, title_b):
    a = (title_a or '').strip().lower()
    b = (title_b or '').strip().lower()
    if not a or not b:
        return False
    if b in a or a in b:
        return True
    stop = {'untuk', 'dalam', 'dengan', 'setjen', 'dpd', 'nasional', 'target', 'asn', 'se', 'lan', 'kursus', 'pelatihan'}
    a_words = {w for w in a.replace('/', ' ').replace('-', ' ').split() if len(w) >= 5 and w not in stop}
    b_words = {w for w in b.replace('/', ' ').replace('-', ' ').split() if len(w) >= 5 and w not in stop}
    return len(a_words & b_words) >= 2


def _course_matches_program(course_title_lower, prog):
    comp = prog.competency_need.competency if prog.competency_need else None
    comp_code = comp.code if comp else ''
    comp_name = (prog.competency_need.competency_name or '').strip().lower()
    if comp_code in _AUTO_LINK_CODE_KEYWORDS:
        if any(kw in course_title_lower for kw in _AUTO_LINK_CODE_KEYWORDS[comp_code]):
            return True
    return _titles_match(course_title_lower, comp_name)


@receiver(post_save, sender=Course)
def auto_link_hcdp_on_course_publish(sender, instance, **kwargs):
    """
    Otomatis menautkan Course LMS yang baru dipublikasikan (platform_status='Published')
    ke HCDPLearningProgram (method='FORMAL', linked_course kosong) yang relevan,
    memasukkannya ke Kurikulum Wajib SE LAN 9/2025 bila berkode GEN-*,
    serta menutup otomatis Feedback usulan kursus (course_request) yang cocok.
    """
    if getattr(instance, 'platform_status', None) != 'Published':
        return
    title_lower = (getattr(instance, 'title', '') or '').strip().lower()
    if not title_lower:
        return

    try:
        unlinked_progs = HCDPLearningProgram.objects.filter(
            method='FORMAL',
            linked_course__isnull=True,
        ).select_related('competency_need__competency')

        matched_gen = False
        for prog in unlinked_progs:
            if _course_matches_program(title_lower, prog):
                prog.linked_course = instance
                prog.save(update_fields=['linked_course', 'updated_at'])
                comp = prog.competency_need.competency if prog.competency_need else None
                if comp and (comp.code or '').startswith('GEN-'):
                    matched_gen = True

        if matched_gen:
            curriculum = CorpuMandatoryCurriculum.objects.filter(code='SE_LAN_9_2025_GENERIK').first()
            if curriculum:
                curriculum.courses.add(instance)

        open_requests = Feedback.objects.filter(
            feedback_type='course_request',
            status__in=('open', 'under_review', 'in_progress'),
        )
        now_ts = timezone.now()
        for fb in open_requests:
            if _titles_match(title_lower, fb.title):
                fb.status = 'resolved'
                fb.related_course = instance
                fb.resolved_at = now_ts
                note = f"Otomatis diselesaikan: kursus LMS '{instance.title}' telah dipublikasikan."
                fb.admin_notes = f"{fb.admin_notes}\n{note}".strip() if fb.admin_notes else note
                fb.save(update_fields=['status', 'related_course', 'resolved_at', 'admin_notes', 'updated_at'])
    except Exception:
        pass
