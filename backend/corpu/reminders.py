from datetime import timedelta
from django.contrib.auth import get_user_model
from django.db.models import Q
from django.utils import timezone

from api.models import ActivityLog, Notification
from .models import CorpuRoleAssignment, EmployeeIDP, IDPPeriod, IDPPlanItem, IDPTriwulanEvaluation

User = get_user_model()


def _recently_notified(user, title, cooldown_days=7):
    cutoff = timezone.now() - timedelta(days=cooldown_days)
    return Notification.objects.filter(
        user=user,
        type='IDP_CORPU',
        title=title,
        date__gte=cutoff,
    ).exists()


def _send_if_not_recent(user, title, message, dry_run=False, cooldown_days=7):
    if not user:
        return 'skipped'
    if _recently_notified(user, title, cooldown_days=cooldown_days):
        return 'recent'
    if not dry_run:
        Notification.objects.create(
            user=user,
            type='IDP_CORPU',
            title=title,
            message=message,
            seen=False,
        )
    return 'sent'


def dispatch_idp_reminders(year=None, quarter=None, mode='all', dry_run=False, actor=None, cooldown_days=7):
    """
    Mengirim notifikasi pengingat otomatis (anti-duplikasi) untuk:
    1. Penyusunan/Pengajuan IDP pegawai (belum ada IDP atau masih Draf/Revisi)
    2. Dialog Kinerja Atasan Langsung yang tertunda
    3. Evaluasi Triwulanan & Penilaian Kirkpatrick L3-L4 oleh Pegawai & Atasan
    """
    if year:
        period = IDPPeriod.objects.filter(year=int(year)).first()
    else:
        period = IDPPeriod.objects.filter(is_active=True).order_by('-year').first() or IDPPeriod.objects.order_by('-year').first()

    if not period:
        return {
            'error': 'Tidak ada Periode IDP yang ditemukan.',
            'period_year': year,
            'quarter': quarter,
            'dry_run': dry_run,
            'submission_reminded': 0,
            'supervisor_reminded': 0,
            'quarterly_employee_reminded': 0,
            'quarterly_supervisor_reminded': 0,
            'skipped_recent': 0,
        }

    today = timezone.localdate()
    target_quarter = int(quarter) if quarter else ((today.month - 1) // 3 + 1)

    submission_reminded = 0
    skp_activation_reminded = 0
    supervisor_reminded = 0
    quarterly_employee_reminded = 0
    quarterly_supervisor_reminded = 0
    skipped_recent = 0

    deadline_txt = (
        f" Batas pengajuan: {period.submission_end.strftime('%d-%m-%Y')}."
        if period.submission_end
        else ""
    )

    # 1. Pengingat Penyusunan & Pengajuan IDP Pegawai
    if mode in ('all', 'submission'):
        internal_users = User.objects.filter(
            Q(is_internal=True) | Q(user_type='INTERNAL'),
            is_active=True,
        )
        existing_idps = {
            idp.user_id: idp
            for idp in EmployeeIDP.objects.filter(period=period)
        }
        title = f"Pengingat Penyusunan IDP Tahun {period.year}"
        for u in internal_users:
            idp = existing_idps.get(u.id)
            if idp is None or idp.status in ('DRAFT', 'REVISION_REQUESTED'):
                status_note = (
                    "Anda belum membuat dokumen IDP."
                    if idp is None
                    else f"Dokumen IDP Anda saat ini berstatus '{idp.get_status_display()}'."
                )
                msg = (
                    f"{status_note} Segera lengkapi rencana pengembangan kompetensi (minimal 20 JP/tahun) "
                    f"dan ajukan ke Atasan Langsung untuk Dialog Kinerja.{deadline_txt}"
                )
                res = _send_if_not_recent(u, title, msg, dry_run=dry_run, cooldown_days=cooldown_days)
                if res == 'sent':
                    submission_reminded += 1
                elif res == 'recent':
                    skipped_recent += 1

    # 2. Pengingat Dialog Kinerja Atasan Langsung
    if mode in ('all', 'supervisor'):
        pending_sup_idps = EmployeeIDP.objects.filter(
            period=period,
            status__in=('SUBMITTED_TO_SUPERVISOR', 'PERFORMANCE_DIALOG'),
        ).select_related('user', 'supervisor', 'user__profile')

        sup_buckets = {}
        for idp in pending_sup_idps:
            sup = idp.supervisor
            if not sup:
                atasan_nip = getattr(getattr(idp.user, 'profile', None), 'atasan_nip', None)
                if atasan_nip:
                    sup = User.objects.filter(nip=atasan_nip).first()
            if sup:
                sup_buckets.setdefault(sup, []).append(idp.user.full_name or idp.user.username)

        for sup, names in sup_buckets.items():
            title = f"Pengingat Dialog Kinerja IDP Bawahan ({period.year})"
            preview = ', '.join(names[:3]) + (f" (+{len(names) - 3} lainnya)" if len(names) > 3 else "")
            msg = (
                f"Terdapat {len(names)} usulan IDP bawahan menunggu Dialog Kinerja/persetujuan Anda: {preview}. "
                f"Silakan tinjau melalui menu IDP Bawahan (Atasan)."
            )
            res = _send_if_not_recent(sup, title, msg, dry_run=dry_run, cooldown_days=cooldown_days)
            if res == 'sent':
                supervisor_reminded += 1
            elif res == 'recent':
                skipped_recent += 1

    # 2b. Pengingat Aktivasi SKP bagi Pegawai yang sudah APPROVED_CLO namun belum ACTIVE_SKP
    if mode in ('all', 'submission', 'quarterly'):
        pending_skp_idps = EmployeeIDP.objects.filter(
            period=period,
            status='APPROVED_CLO',
        ).select_related('user')
        skp_title = f"Pengingat Aktivasi SKP IDP ({period.year})"
        skp_msg = (
            f"IDP Tahun {period.year} Anda telah disetujui CLO, namun belum ditandai Aktif di SKP. "
            f"Silakan tuangkan Bagian D ke e-Kinerja BKN lalu klik 'Tandai Aktif di SKP' pada menu Peserta IDP agar fitur unggah bukti dan evaluasi triwulanan terbuka."
        )
        for idp in pending_skp_idps:
            res_skp = _send_if_not_recent(idp.user, skp_title, skp_msg, dry_run=dry_run, cooldown_days=cooldown_days)
            if res_skp == 'sent':
                skp_activation_reminded += 1
            elif res_skp == 'recent':
                skipped_recent += 1

    # 3. Pengingat Evaluasi Triwulanan & Penilaian Kirkpatrick L3-L4 (hanya untuk IDP yang sudah ACTIVE_SKP)
    if mode in ('all', 'quarterly'):
        evaluated_idp_ids = set(
            IDPTriwulanEvaluation.objects.filter(
                idp__period=period,
                quarter=target_quarter,
            ).values_list('idp_id', flat=True)
        )
        active_idps = EmployeeIDP.objects.filter(
            period=period,
            status='ACTIVE_SKP',
        ).exclude(id__in=evaluated_idp_ids).select_related('user', 'supervisor', 'user__profile')

        emp_title = f"Pengingat Evaluasi Triwulan {target_quarter} IDP ({period.year})"
        sup_q_buckets = {}
        for idp in active_idps:
            emp_msg = (
                f"Periode Evaluasi Triwulan {target_quarter} Tahun {period.year} telah berjalan. "
                f"Pastikan realisasi pembelajaran, JP, dan bukti sertifikat/kegiatan Anda telah diperbarui pada menu IDP."
            )
            res_emp = _send_if_not_recent(idp.user, emp_title, emp_msg, dry_run=dry_run, cooldown_days=cooldown_days)
            if res_emp == 'sent':
                quarterly_employee_reminded += 1
            elif res_emp == 'recent':
                skipped_recent += 1

            sup = idp.supervisor
            if not sup:
                atasan_nip = getattr(getattr(idp.user, 'profile', None), 'atasan_nip', None)
                if atasan_nip:
                    sup = User.objects.filter(nip=atasan_nip).first()
            if sup:
                sup_q_buckets.setdefault(sup, []).append(idp.user.full_name or idp.user.username)

        sup_q_title = f"Pengingat Penilaian Triwulan {target_quarter} & Kirkpatrick L3-L4 ({period.year})"
        for sup, names in sup_q_buckets.items():
            preview = ', '.join(names[:3]) + (f" (+{len(names) - 3} lainnya)" if len(names) > 3 else "")
            msg = (
                f"Mohon lengkapi Evaluasi Triwulan {target_quarter} serta skor Kirkpatrick Level 3 (Behavior) & Level 4 (Impact) "
                f"untuk {len(names)} pegawai bawahan Anda: {preview}."
            )
            res_sup = _send_if_not_recent(sup, sup_q_title, msg, dry_run=dry_run, cooldown_days=cooldown_days)
            if res_sup == 'sent':
                quarterly_supervisor_reminded += 1
            elif res_sup == 'recent':
                skipped_recent += 1

    summary = {
        'period_year': period.year,
        'quarter': target_quarter,
        'mode': mode,
        'dry_run': dry_run,
        'submission_reminded': submission_reminded,
        'skp_activation_reminded': skp_activation_reminded,
        'supervisor_reminded': supervisor_reminded,
        'quarterly_employee_reminded': quarterly_employee_reminded,
        'quarterly_supervisor_reminded': quarterly_supervisor_reminded,
        'kk_reminded': 0,
        'clo_reminded': 0,
        'evidence_reminded': 0,
        'hcdp_eval_reminded': 0,
        'hcdp_eval_pending_count': 0,
        'skipped_recent': skipped_recent,
    }

    # 4. Pengingat Evaluasi HCDP (Tahap 4 Form 7-9) untuk Pengelola HCDP & CLO (tahun evaluasi berjalan)
    if mode in ('all', 'hcdp_eval'):
        from datetime import date as _eval_date
        from .models import HCDPPeriod, HCDPLearningProgram, HCDPEvaluation

        hcdp_eval_yr = _eval_date.today().year
        hcdp_period = (
            HCDPPeriod.objects.filter(start_year__lte=hcdp_eval_yr, end_year__gte=hcdp_eval_yr).first()
            or HCDPPeriod.objects.order_by('-start_year').first()
        )
        if hcdp_period:
            eval_done_ids = set(
                HCDPEvaluation.objects.filter(evaluation_year=hcdp_eval_yr)
                .values_list('hcdp_program_id', flat=True)
            )
            pending_progs = [
                p for p in HCDPLearningProgram.objects.filter(
                    competency_need__mandate__hcdp_period=hcdp_period
                ).select_related('competency_need')
                if int((p.yearly_targets or {}).get(str(hcdp_eval_yr), 0) or 0) > 0 and p.id not in eval_done_ids
            ]
            summary['hcdp_eval_pending_count'] = len(pending_progs)
            if pending_progs:
                hcdp_managers = (
                    CorpuRoleAssignment.objects.filter(
                        is_active=True,
                        role_type__in=['PENGELOLA_HCDP', 'CLO'],
                    )
                    .select_related('user')
                )
                seen_mgr_ids = set()
                sample_names = ', '.join(p.competency_need.competency_name for p in pending_progs[:3])
                if len(pending_progs) > 3:
                    sample_names += f" (+{len(pending_progs) - 3} lainnya)"
                hcdp_title = f"Pengingat Evaluasi HCDP Form 7–9 ({hcdp_eval_yr})"
                hcdp_msg = (
                    f"Terdapat {len(pending_progs)} Program Pembelajaran HCDP bertarget tahun {hcdp_eval_yr} "
                    f"yang belum dievaluasi pada Tahap 4 (Form 7–9): {sample_names}. "
                    f"Notifikasi ini tetap aktif hingga seluruh evaluasi selesai."
                )
                for ra in hcdp_managers:
                    if not ra.user_id or ra.user_id in seen_mgr_ids:
                        continue
                    seen_mgr_ids.add(ra.user_id)
                    res_h = _send_if_not_recent(ra.user, hcdp_title, hcdp_msg, dry_run=dry_run, cooldown_days=cooldown_days)
                    if res_h == 'sent':
                        summary['hcdp_eval_reminded'] += 1
                    elif res_h == 'recent':
                        summary['skipped_recent'] += 1

    # 5. Pengingat Verifikasi Kelompok Keahlian (KK), Pengesahan CLO, & Pengesahan Bukti Eksternal/RPL
    if mode in ('all', 'corpu_verify'):
        from .models import JobCompetencyStandard

        skj_map = {
            (s.job_title or '').strip().lower(): (s.job_group or '').strip()
            for s in JobCompetencyStandard.objects.filter(is_active=True).exclude(job_group='')
            if (s.job_title or '').strip()
        }

        def _resolve_jg(idp_obj):
            snap = idp_obj.profile_snapshot or {}
            jab = (snap.get('jabatan') or '').strip()
            if not jab and getattr(idp_obj.user, 'profile', None) and idp_obj.user.profile.position:
                jab = (idp_obj.user.profile.position.name or '').strip()
            if not jab:
                return ''
            jab_low = jab.lower()
            if jab_low in skj_map:
                return skj_map[jab_low]
            for title_low, grp in skj_map.items():
                if title_low in jab_low or jab_low in title_low:
                    return grp
            return ''

        def _matches_kk_scope(ra_obj, idp_obj):
            if ra_obj.is_kk_chief or (not ra_obj.expertise_field and not ra_obj.organization_unit_id):
                return True
            if ra_obj.expertise_field and _resolve_jg(idp_obj) == ra_obj.expertise_field:
                return True
            if ra_obj.organization_unit_id and idp_obj.organization_unit_id == ra_obj.organization_unit_id:
                return True
            return False

        kk_assignments = list(
            CorpuRoleAssignment.objects.filter(is_active=True, role_type='KELOMPOK_KEAHLIAN')
            .select_related('user')
        )
        clo_assignments = list(
            CorpuRoleAssignment.objects.filter(is_active=True, role_type__in=['CLO', 'DEWAN_PENGARAH'])
            .select_related('user')
        )

        # 5a. Antrean Verifikasi Kelompok Keahlian (VERIFIED_SUPERVISOR)
        pending_kk_idps = list(
            EmployeeIDP.objects.filter(period=period, status='VERIFIED_SUPERVISOR')
            .select_related('user', 'user__profile__position', 'organization_unit')
        )
        if pending_kk_idps and kk_assignments:
            kk_user_buckets = {}
            for ra in kk_assignments:
                if not ra.user_id:
                    continue
                matched = [
                    (x.id, x.user.full_name or x.user.username)
                    for x in pending_kk_idps
                    if _matches_kk_scope(ra, x)
                ]
                if matched:
                    bucket = kk_user_buckets.setdefault(ra.user, {})
                    for x_id, x_name in matched:
                        bucket[x_id] = x_name

            kk_title = f"Pengingat Verifikasi IDP Kelompok Keahlian ({period.year})"
            for kk_user, idp_map in kk_user_buckets.items():
                names = list(idp_map.values())
                preview = ', '.join(names[:3]) + (f" (+{len(names) - 3} lainnya)" if len(names) > 3 else "")
                kk_msg = (
                    f"Terdapat {len(names)} dokumen IDP Tahun {period.year} yang telah disetujui Atasan Langsung "
                    f"dan menunggu verifikasi Kelompok Keahlian: {preview}. "
                    f"Silakan tinjau pada menu HCDP & Corpu → Verifikasi IDP (Kel. Keahlian & CLO)."
                )
                res_kk = _send_if_not_recent(kk_user, kk_title, kk_msg, dry_run=dry_run, cooldown_days=cooldown_days)
                if res_kk == 'sent':
                    summary['kk_reminded'] += 1
                elif res_kk == 'recent':
                    summary['skipped_recent'] += 1

        # 5b. Antrean Pengesahan CLO (VERIFIED_EXPERT_GROUP)
        pending_clo_idps = list(
            EmployeeIDP.objects.filter(period=period, status='VERIFIED_EXPERT_GROUP')
            .select_related('user')
        )
        if pending_clo_idps and clo_assignments:
            names = [x.user.full_name or x.user.username for x in pending_clo_idps]
            preview = ', '.join(names[:3]) + (f" (+{len(names) - 3} lainnya)" if len(names) > 3 else "")
            clo_title = f"Pengingat Pengesahan Akhir CLO IDP ({period.year})"
            clo_msg = (
                f"Terdapat {len(names)} dokumen IDP Tahun {period.year} yang telah diverifikasi Kelompok Keahlian "
                f"dan menunggu pengesahan akhir CLO: {preview}. "
                f"Silakan selesaikan pada menu HCDP & Corpu → Verifikasi IDP (Kel. Keahlian & CLO)."
            )
            seen_clo_ids = set()
            for ra in clo_assignments:
                if not ra.user_id or ra.user_id in seen_clo_ids:
                    continue
                seen_clo_ids.add(ra.user_id)
                res_clo = _send_if_not_recent(ra.user, clo_title, clo_msg, dry_run=dry_run, cooldown_days=cooldown_days)
                if res_clo == 'sent':
                    summary['clo_reminded'] += 1
                elif res_clo == 'recent':
                    summary['skipped_recent'] += 1

        # 5c. Antrean Pengesahan Bukti Eksternal / RPL (ACTIVE_SKP, evidence_verified=False)
        pending_ev_items = list(
            IDPPlanItem.objects.filter(
                idp__period=period,
                idp__status='ACTIVE_SKP',
                evidence_verified=False,
            ).filter(
                (Q(evidence_file__isnull=False) & ~Q(evidence_file=''))
                | (Q(evidence_url__isnull=False) & ~Q(evidence_url=''))
            ).select_related('idp', 'idp__user', 'idp__user__profile__position', 'idp__organization_unit')
        )
        if pending_ev_items and (kk_assignments or clo_assignments):
            ev_user_buckets = {}
            for ra in clo_assignments:
                if not ra.user_id:
                    continue
                bucket = ev_user_buckets.setdefault(ra.user, {})
                for it in pending_ev_items:
                    bucket[it.idp_id] = it.idp.user.full_name or it.idp.user.username
            for ra in kk_assignments:
                if not ra.user_id:
                    continue
                for it in pending_ev_items:
                    if _matches_kk_scope(ra, it.idp):
                        bucket = ev_user_buckets.setdefault(ra.user, {})
                        bucket[it.idp_id] = it.idp.user.full_name or it.idp.user.username

            ev_title = f"Pengingat Pengesahan Bukti Eksternal / RPL ({period.year})"
            for verifier_user, idp_map in ev_user_buckets.items():
                names = list(idp_map.values())
                preview = ', '.join(names[:3]) + (f" (+{len(names) - 3} lainnya)" if len(names) > 3 else "")
                ev_msg = (
                    f"Terdapat {len(names)} pegawai dengan Bukti Eksternal / RPL Tahun {period.year} "
                    f"yang menunggu pengesahan JP: {preview}. "
                    f"Silakan periksa pada menu HCDP & Corpu → Verifikasi IDP (Kel. Keahlian & CLO)."
                )
                res_ev = _send_if_not_recent(verifier_user, ev_title, ev_msg, dry_run=dry_run, cooldown_days=cooldown_days)
                if res_ev == 'sent':
                    summary['evidence_reminded'] += 1
                elif res_ev == 'recent':
                    summary['skipped_recent'] += 1

    # 6. Pengingat Pemenuhan Target Kompetensi Generik Nasional (SE Kepala LAN No. 9/K.1/HKM.02.2/2025)
    summary['se_lan_reminded'] = 0
    if mode in ('all', 'se_lan_9_2025'):
        priority_50_codes = ('GEN-DIG-01', 'GEN-DIG-02', 'GEN-SIS-01', 'GEN-LAY-01', 'GEN-AKR-01')
        users_with_se_lan = set(
            IDPPlanItem.objects.filter(
                idp__period=period,
                competency__code__in=priority_50_codes,
            ).values_list('idp__user_id', flat=True)
        )
        internal_active = list(
            User.objects.filter(
                Q(is_internal=True) | Q(user_type='INTERNAL'),
                is_active=True,
            )
        )
        se_lan_title = f"Pengingat Target SE LAN 9/2025 ({period.year})"
        unplanned_count = 0
        for u in internal_active:
            if u.id in users_with_se_lan:
                continue
            unplanned_count += 1
            se_lan_msg = (
                f"Sesuai SE Kepala LAN No. 9/K.1/HKM.02.2/2025, instansi menargetkan penguasaan 50% ASN untuk "
                f"Literasi Digital, Layanan Unggul (Prima), dan Anti Korupsi. "
                f"Tambahkan minimal 1 kursus LMS atau RPL MOOC Nasional terkait ke IDP Tahun {period.year} Anda."
            )
            res_se = _send_if_not_recent(u, se_lan_title, se_lan_msg, dry_run=dry_run, cooldown_days=cooldown_days)
            if res_se == 'sent':
                summary['se_lan_reminded'] += 1
            elif res_se == 'recent':
                skipped_recent += 1
                summary['skipped_recent'] = skipped_recent

        if unplanned_count > 0:
            clo_title = f"Ringkasan Akselerasi SE LAN 9/2025 ({period.year})"
            clo_msg = (
                f"Terdapat {unplanned_count} dari {len(internal_active)} ASN aktif yang belum merencanakan "
                f"kompetensi prioritas 50% SE LAN 9/2025 (Literasi Digital / Layanan Unggul / Anti Korupsi) "
                f"pada IDP Tahun {period.year}. Pantau detail unit kerja pada Dashboard HCDP."
            )
            for ra in CorpuRoleAssignment.objects.filter(role_type='CLO', is_active=True).select_related('user'):
                res_clo_se = _send_if_not_recent(ra.user, clo_title, clo_msg, dry_run=dry_run, cooldown_days=cooldown_days)
                if res_clo_se == 'sent':
                    summary['se_lan_reminded'] += 1
                elif res_clo_se == 'recent':
                    skipped_recent += 1
                    summary['skipped_recent'] = skipped_recent

    if not dry_run and actor:
        try:
            ActivityLog.objects.create(
                user=actor,
                activity_type='corpu_governance',
                role_at_time=getattr(actor, 'current_role', None) or 'admin',
                title=f"Pengiriman Pengingat Otomatis IDP & Triwulan {target_quarter} ({period.year})",
                description=(
                    f"Pegawai IDP: {submission_reminded}, Atasan Dialog: {supervisor_reminded}, "
                    f"Triwulan Pegawai: {quarterly_employee_reminded}, Triwulan Atasan: {quarterly_supervisor_reminded}."
                ),
                related_content_id=str(period.id),
                metadata={'corpu_action': 'IDP_REMINDERS_DISPATCHED', **summary},
                is_verified=True,
            )
        except Exception:
            pass

    return summary
