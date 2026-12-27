from django.db.models.signals import post_save
from django.dispatch import receiver
from api.models import Certificate
from userauths.models import Profile
from .models import IDPPlanItem, EmployeeIDP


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
