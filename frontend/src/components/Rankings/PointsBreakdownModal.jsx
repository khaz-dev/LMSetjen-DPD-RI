import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import UserAvatar from '../Common/UserAvatar';

const PERIOD_OPTIONS = [
  { key: 'lifetime', label: 'Sepanjang Masa' },
  { key: 'yearly', label: 'Tahun Ini' },
  { key: 'monthly', label: 'Bulan Ini' },
];

const getPeriodLabel = (period) => {
  if (period === 'monthly') return 'Bulan Ini';
  if (period === 'yearly') return 'Tahun Ini';
  return 'Sepanjang Masa';
};

/**
 * Shared summary badge configuration per role so all breakdown views stay 100% consistent.
 */
const SUMMARY_CONFIG = {
  student: [
    {
      key: 'course_completion',
      label: (variant) => (variant === 'activity' ? 'Kursus Selesai' : 'Penyelesaian Kursus'),
      icon: 'fas fa-graduation-cap',
      iconColor: (variant) => (variant === 'activity' ? 'text-success' : 'text-primary'),
      formatValue: (item) => `${item?.points || 0} pt`,
    },
    {
      key: 'quiz_score',
      label: () => 'Kuis & Ujian',
      icon: (variant) => (variant === 'activity' ? 'fas fa-trophy' : 'fas fa-clipboard-check'),
      iconColor: (variant) => (variant === 'activity' ? 'text-warning' : 'text-success'),
      formatValue: (item, variant) =>
        variant === 'activity' ? 'Peringkat Kursus' : `${item?.points || 0} pt`,
    },
    {
      key: 'rating_given',
      label: (variant) => (variant === 'activity' ? 'Rating & Ulasan' : 'Ulasan & Rating'),
      icon: 'fas fa-star',
      iconColor: (variant) => (variant === 'activity' ? 'text-info' : 'text-warning'),
      formatValue: (item) => `${item?.points || 0} pt`,
    },
    {
      key: 'platform_testimonial',
      label: () => 'Testimoni Platform',
      icon: 'fas fa-heart',
      iconColor: () => 'text-danger',
      formatValue: (item) => `${item?.points || 0} pt`,
      onlyIfPositive: true,
    },
  ],
  instructor: [
    {
      key: 'course_published',
      label: () => 'Publikasi Kursus',
      icon: 'fas fa-rocket',
      iconColor: () => 'text-success',
      formatValue: (item) => `${item?.points || 0} pt`,
    },
    {
      key: 'student_completion',
      label: () => 'Kelulusan Peserta',
      icon: 'fas fa-graduation-cap',
      iconColor: () => 'text-success',
      formatValue: (item) => `${item?.points || 0} pt`,
    },
    {
      key: 'student_enrollment',
      label: () => 'Peserta Terdaftar',
      icon: 'fas fa-user-graduate',
      iconColor: () => 'text-info',
      formatValue: (item) => `${item?.points || 0} pt`,
    },
    {
      key: 'student_rating',
      label: () => 'Ulasan & Rating',
      icon: 'fas fa-star',
      iconColor: () => 'text-warning',
      formatValue: (item) => `${item?.points || 0} pt`,
    },
    {
      key: 'exam_verification',
      label: () => 'Verifikasi Ujian',
      icon: 'fas fa-shield-halved',
      iconColor: () => 'text-primary',
      formatValue: (item) => `${item?.points || 0} pt`,
    },
    {
      key: 'qa_answer',
      label: () => 'Diskusi Q&A',
      icon: 'fas fa-comments',
      iconColor: () => 'text-info',
      formatValue: (item) => `${item?.points || 0} pt`,
    },
    {
      key: 'platform_testimonial',
      label: () => 'Testimoni Platform',
      icon: 'fas fa-heart',
      iconColor: () => 'text-danger',
      formatValue: (item) => `${item?.points || 0} pt`,
    },
  ],
};

const formatDateTime = (isoDate) => {
  if (!isoDate) return '-';
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

/**
 * Reusable Points Breakdown Modal for both Student & Instructor
 * Supports 'rankings' variant (with UserAvatar header & collapsible rules)
 * and 'activity' variant (with lifetime/yearly/rank cards & expanded rules).
 */
const PointsBreakdownModal = ({
  show,
  onClose,
  role = 'student', // 'student' | 'instructor'
  variant = 'rankings', // 'rankings' | 'activity'
  data = null,
  loading = false,
  period = 'lifetime',
  onPeriodChange,
  profile = null,
  fallbackPoints = 0,
}) => {
  const [showRules, setShowRules] = useState(false);

  useEffect(() => {
    if (show) {
      setShowRules(false);
    }
  }, [show, profile?.id, profile?.user_id]);

  useEffect(() => {
    if (!show) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [show, onClose]);

  if (!show || typeof document === 'undefined') {
    return null;
  }

  const isStudent = role === 'student';
  const periodLabel = getPeriodLabel(period);
  const summaryItems = SUMMARY_CONFIG[isStudent ? 'student' : 'instructor'];

  const renderSummaryBadges = (extraClass = '') => (
    <div className="d-flex flex-wrap gap-2">
      {summaryItems.map((cfg) => {
        const item = data?.summary?.[cfg.key];
        if (cfg.onlyIfPositive && !(item?.count > 0)) {
          return null;
        }
        const iconClass = typeof cfg.icon === 'function' ? cfg.icon(variant) : cfg.icon;
        const iconColor = typeof cfg.iconColor === 'function' ? cfg.iconColor(variant) : cfg.iconColor;
        const label = cfg.label(variant);
        const valueText = cfg.formatValue(item, variant);

        return (
          <div
            key={cfg.key}
            className={`badge bg-white text-dark border p-2 d-flex align-items-center gap-1 ${extraClass}`}
          >
            <i className={`${iconClass} ${iconColor}`}></i>
            <span>
              {label}: <strong>{item?.count || 0}</strong> ({valueText})
            </span>
          </div>
        );
      })}
    </div>
  );

  const renderGamificationCard = () => {
    if (!data?.gamification) return null;
    const g = data.gamification;

    return (
      <div
        className="p-3 rounded-3 mb-3 border shadow-xs"
        style={{ background: 'linear-gradient(135deg, #f8fafc 0%, #f0fdfa 100%)', borderColor: '#ccfbf1' }}
      >
        <div className="d-flex align-items-center justify-content-between mb-2">
          <div className="d-flex align-items-center gap-2">
            <span
              className="badge rounded-pill text-white px-3 py-1 shadow-xs"
              style={{
                backgroundColor: g.level_color || '#10b981',
                fontSize: '0.75rem',
                fontWeight: 700,
              }}
            >
              <i className={`${g.level_icon || 'fas fa-seedling'} me-1`}></i>
              Level {g.level}: {g.level_name}
            </span>
            <span className="badge bg-white text-dark border px-2 py-1" style={{ fontSize: '0.72rem' }}>
              {(g.xp ?? 0).toLocaleString('id-ID')} {isStudent ? 'XP' : 'Poin'}
            </span>
          </div>
          {g.streak_days > 0 && (
            <span
              className="badge bg-warning-subtle text-warning-emphasis border border-warning-subtle px-2 py-1"
              style={{ fontSize: '0.72rem' }}
            >
              <i className="fas fa-fire-flame-curved text-danger me-1"></i>
              {g.streak_days} Hari Streak
            </span>
          )}
        </div>

        {/* XP Progress Bar */}
        <div className="mb-2">
          <div className="d-flex justify-content-between text-muted" style={{ fontSize: '0.7rem' }}>
            <span>
              {isStudent ? 'Progres Tingkat ASN' : 'Progres Jenjang Widyaiswara'}: <strong>{g.xp_progress_pct}%</strong>
            </span>
            {g.level < (g.max_level || (isStudent ? 6 : 5)) ? (
              <span>
                Ke <strong>{g.next_level_name}</strong>: tersisa {g.remaining_xp} {isStudent ? 'XP' : 'pt'}
              </span>
            ) : (
              <span className="text-success fw-bold">Tingkat Tertinggi</span>
            )}
          </div>
          <div className="progress mt-1" style={{ height: '6px', borderRadius: '4px', backgroundColor: '#e2e8f0' }}>
            <div
              className="progress-bar progress-bar-striped progress-bar-animated"
              role="progressbar"
              style={{
                width: `${g.xp_progress_pct}%`,
                backgroundColor: g.level_color || '#10b981',
              }}
            ></div>
          </div>
        </div>

        {/* Mini Badges Shelf */}
        {g.badges && (
          <div className="pt-2 border-top">
            <div className="d-flex align-items-center justify-content-between mb-1">
              <small className="fw-bold text-muted text-uppercase" style={{ fontSize: '0.68rem' }}>
                {isStudent ? 'Lencana Prestasi' : 'Lencana Kontribusi'} ({g.unlocked_count}/{g.total_badges} Terbuka):
              </small>
              <small className="text-teal fw-semibold" style={{ fontSize: '0.68rem' }}>
                {isStudent
                  ? `Target 20 JP: ${g.total_jp || 0}/20 JP`
                  : `Kursus Terpublikasi: ${g.total_published_courses || 0}`}
              </small>
            </div>
            <div className="d-flex flex-wrap gap-1">
              {g.badges.map((b) => (
                <span
                  key={b.id}
                  className={`badge d-inline-flex align-items-center gap-1 border px-2 py-1 ${
                    b.is_unlocked ? 'bg-white text-dark shadow-xs' : 'bg-light text-muted opacity-75'
                  }`}
                  style={{ fontSize: '0.68rem' }}
                  title={`${b.title}: ${b.description} (${b.progress})`}
                >
                  <i className={b.icon} style={{ color: b.is_unlocked ? b.color : '#94a3b8' }}></i>
                  <span>{b.title}</span>
                  {b.is_unlocked && <i className="fas fa-check-circle text-success ms-1" style={{ fontSize: '0.6rem' }}></i>}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  };

  if (variant === 'activity') {
    return createPortal(
      <div className="points-modal-overlay" onClick={onClose}>
        <div className="points-modal-card" onClick={(e) => e.stopPropagation()}>
          <div className="points-modal-header">
            <div className="d-flex align-items-center gap-2">
              <div className="act-modal-header-icon">
                <i className="fas fa-award text-warning"></i>
              </div>
              <div>
                <h5 className="mb-0">
                  {isStudent ? 'Rincian Perolehan Poin Peserta' : 'Rincian Perolehan Poin Instruktur'}
                </h5>
                <small className="opacity-75">
                  {isStudent
                    ? 'Transparansi gamifikasi dan riwayat audit perolehan poin belajar'
                    : 'Transparansi gamifikasi dan riwayat audit perolehan poin'}
                </small>
              </div>
            </div>
            <button type="button" className="points-modal-close" onClick={onClose}>
              <i className="fas fa-times"></i>
            </button>
          </div>

          <div className="points-modal-body">
            {/* Period Filter Tabs */}
            {onPeriodChange && (
              <div className="d-flex justify-content-center mb-3">
                <div className="btn-group btn-group-sm rounded-pill p-1 bg-light border" role="group">
                  {PERIOD_OPTIONS.map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      className={`btn btn-sm rounded-pill px-3 py-1 border-0 ${
                        period === tab.key
                          ? `${isStudent ? 'btn-primary' : 'btn-success'} text-white fw-semibold`
                          : 'btn-light text-muted'
                      }`}
                      onClick={() => onPeriodChange(tab.key)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Summary Cards */}
            <div className="row g-2 mb-3">
              <div className="col-6 col-sm-3">
                <div className="act-modal-stat-card">
                  <small className="text-muted d-block mb-1">Sepanjang Masa</small>
                  <h4 className="fw-bold text-teal mb-0">
                    {data?.lifetime_points || 0} <span className="fs-6">pt</span>
                  </h4>
                </div>
              </div>
              <div className="col-6 col-sm-3">
                <div className="act-modal-stat-card">
                  <small className="text-muted d-block mb-1">Tahun Ini</small>
                  <h4 className="fw-bold text-blue mb-0">
                    {data?.yearly_points || 0} <span className="fs-6">pt</span>
                  </h4>
                </div>
              </div>
              <div className="col-6 col-sm-3">
                <div className="act-modal-stat-card">
                  <small className="text-muted d-block mb-1">Bulan Ini</small>
                  <h4 className="fw-bold text-success mb-0">
                    {data?.monthly_points || 0} <span className="fs-6">pt</span>
                  </h4>
                </div>
              </div>
              <div className="col-6 col-sm-3">
                <div className="act-modal-stat-card">
                  <small className="text-muted d-block mb-1">Peringkat</small>
                  <h4 className="fw-bold text-amber mb-0">#{data?.rank_position || '-'}</h4>
                </div>
              </div>
            </div>

            {renderGamificationCard()}

            {/* Category Breakdown Badges */}
            <div className="p-3 bg-light rounded-3 border mb-3">
              <div className="d-flex justify-content-between align-items-center mb-2">
                <small className="fw-bold text-muted text-uppercase" style={{ fontSize: '0.72rem', letterSpacing: '0.5px' }}>
                  Sumber Akumulasi Poin ({periodLabel}):
                </small>
                {loading && (
                  <span
                    className={`spinner-border spinner-border-sm ${isStudent ? 'text-primary' : 'text-success'}`}
                    role="status"
                  ></span>
                )}
              </div>
              {renderSummaryBadges()}
            </div>

            {/* Point History */}
            <h6 className="fw-bold mb-2 small text-dark d-flex align-items-center gap-1">
              <i className="fas fa-history text-teal"></i>
              Riwayat Audit Perolehan Poin
            </h6>
            {data?.history && data.history.length > 0 ? (
              <div className="points-history-list mb-3">
                {data.history.map((h) => (
                  <div key={h.id} className="points-history-item">
                    <div className="badge-points-gold">+{h.points_awarded} pt</div>
                    <div className="flex-grow-1">
                      <div className="d-flex align-items-center gap-2">
                        <span className="fw-bold text-dark small">{h.description}</span>
                        <span className="badge bg-soft-info text-info border" style={{ fontSize: '0.7rem' }}>
                          {h.activity_type_display}
                        </span>
                      </div>
                      <small className="text-muted">{formatDateTime(h.awarded_at)}</small>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-muted small mb-3">Belum ada catatan audit perolehan poin.</p>
            )}

            {/* Point Earning Rules */}
            <h6 className="fw-bold mb-2 small text-dark d-flex align-items-center gap-1">
              <i className="fas fa-book-open text-primary"></i>
              {isStudent ? 'Cara Memperoleh Poin Peserta' : 'Cara Memperoleh Poin Instruktur'}
            </h6>
            <div className="points-rules-list">
              {data?.rules?.map((rule) => (
                <div key={rule.key} className="points-rule-card">
                  <div className="d-flex justify-content-between align-items-center mb-1">
                    <strong className="text-dark small">{rule.title}</strong>
                    <span className="badge bg-success">{rule.points_text}</span>
                  </div>
                  <small className="text-muted">{rule.description}</small>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>,
      document.body
    );
  }

  // Default variant: 'rankings'
  const modalClass = isStudent ? 'modal-student-points-breakdown' : 'modal-instructor-points-breakdown';
  const accentColor = isStudent ? '#1d4ed8' : '#0f766e';
  const defaultRoleLabel = isStudent ? 'Peserta LMS' : 'Instruktur LMS';

  return createPortal(
    <div
      className={`modal fade show d-block ${modalClass}`}
      tabIndex="-1"
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.65)', backdropFilter: 'blur(4px)', zIndex: 10050 }}
      onClick={onClose}
    >
      <div className="modal-dialog modal-dialog-centered modal-dialog-scrollable modal-md" onClick={(e) => e.stopPropagation()}>
        <div className="modal-content rounded-4 shadow-lg border-0 overflow-hidden">
          <div className="modal-header py-3">
            <h5 className="modal-title fw-bold fs-6 mb-0">
              <i className={`fas ${isStudent ? 'fa-trophy' : 'fa-award'} me-2`}></i>
              {isStudent ? 'Rincian Poin Peserta' : 'Rincian Poin Instruktur'}
            </h5>
            <button type="button" className="btn-close btn-close-white" onClick={onClose}></button>
          </div>
          <div className="modal-body p-3 p-md-4">
            {/* Period Filter Tabs */}
            {onPeriodChange && (
              <div className="d-flex justify-content-center mb-3">
                <div className="modal-period-filter-pill d-inline-flex rounded-pill" role="group">
                  {PERIOD_OPTIONS.map((tab) => (
                    <button
                      key={tab.key}
                      type="button"
                      className={`btn btn-sm rounded-pill px-3 py-1 ${
                        period === tab.key
                          ? `modal-filter-btn-active ${isStudent ? 'student-filter-active' : ''}`
                          : 'modal-filter-btn-inactive'
                      }`}
                      onClick={() => onPeriodChange(tab.key)}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Profile Card Header */}
            <div className="d-flex align-items-center gap-3 p-3 bg-light rounded-3 mb-3 border">
              <UserAvatar
                src={profile?.image}
                name={profile?.full_name}
                userId={profile?.id}
                role={profile?.position_name || profile?.organization_unit_name || defaultRoleLabel}
                userType={profile?.user_type}
                organization={profile?.organization_unit_name || profile?.unor_nama}
                position={profile?.position_name}
                instansi={profile?.instansi_asal}
                profileUrl={!isStudent && profile?.teacher_id ? `/instructor-profile/${profile.teacher_id}/` : null}
                size={48}
                className="border"
              />
              <div>
                <h6 className="fw-bold mb-0 text-dark">{profile?.full_name}</h6>
                <small className="text-muted">
                  {profile?.position_name || (isStudent ? profile?.organization_unit_name : null) || defaultRoleLabel}
                </small>
              </div>
              <div className="ms-auto text-end">
                <span className="badge fs-6 px-3 py-2" style={{ backgroundColor: accentColor, color: '#ffffff', fontWeight: 700 }}>
                  {data?.period_points !== undefined ? data.period_points : fallbackPoints} Poin
                </span>
                <small className="d-block text-muted mt-1" style={{ fontSize: '0.72rem' }}>
                  {periodLabel}
                </small>
              </div>
            </div>

            {loading ? (
              <div className="text-center py-4">
                <div className={`spinner-border ${isStudent ? 'text-primary' : 'text-success'}`} role="status">
                  <span className="visually-hidden">Memuat rincian...</span>
                </div>
                <p className="mt-2 text-muted small">
                  Memuat data periode {periodLabel.toLowerCase()}...
                </p>
              </div>
            ) : (
              <>
                {renderGamificationCard()}

                {/* Summary category badges */}
                <div className="p-3 bg-light rounded-3 border mb-3">
                  <small className="fw-bold text-muted d-block mb-2 text-uppercase" style={{ fontSize: '0.72rem' }}>
                    Sumber Perolehan Poin ({periodLabel}):
                  </small>
                  {renderSummaryBadges('shadow-xs')}
                </div>

                {/* Points History / Audit Trail */}
                <h6 className="fw-bold mb-2 small text-dark">
                  <i className={`fas fa-history ${isStudent ? 'text-primary' : 'text-success'} me-2`}></i>
                  Riwayat Aktivitas Perolehan Poin:
                </h6>

                {data?.history && data.history.length > 0 ? (
                  <div
                    className={`list-group list-group-flush mb-2 border rounded-3 points-history-scroll-container ${
                      isStudent ? 'student-scroll' : ''
                    }`}
                    style={{ maxHeight: '240px', overflowY: 'auto', overflowX: 'hidden' }}
                  >
                    {data.history.map((item) => (
                      <div key={item.id} className="list-group-item d-flex align-items-center justify-content-between p-2 px-3">
                        <div className="me-2">
                          <div className="fw-semibold text-dark small">{item.description}</div>
                          <small className="text-muted" style={{ fontSize: '0.72rem' }}>
                            {formatDateTime(item.awarded_at)}
                          </small>
                        </div>
                        <span
                          className={`badge ${
                            isStudent ? 'bg-primary text-white' : 'bg-warning text-dark'
                          } fw-bold px-2 py-1 ms-2 flex-shrink-0`}
                        >
                          +{item.points_awarded} pt
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="alert alert-light border small text-muted mb-2 text-center py-3">
                    <i className="fas fa-info-circle me-1 text-primary"></i>
                    Belum ada aktivitas perolehan poin pada periode {periodLabel.toLowerCase()}.
                  </div>
                )}

                {/* Collapsible Point Earning Rules */}
                {data?.rules && data.rules.length > 0 && (
                  <div className="mt-3 border-top pt-2">
                    <button
                      type="button"
                      className={`btn btn-sm btn-link text-decoration-none p-0 fw-bold ${
                        isStudent ? 'text-primary' : 'text-success'
                      } d-flex align-items-center justify-content-between w-100`}
                      onClick={() => setShowRules((prev) => !prev)}
                    >
                      <span>
                        <i className="fas fa-book-open me-2"></i>
                        {isStudent ? 'Cara Memperoleh Poin Peserta' : 'Cara Memperoleh Poin Instruktur'}
                      </span>
                      <i className={`fas fa-chevron-${showRules ? 'up' : 'down'} small`}></i>
                    </button>
                    {showRules && (
                      <div className="mt-2 d-flex flex-column gap-2">
                        {data.rules.map((rule) => (
                          <div key={rule.key} className="p-2 bg-light rounded-3 border">
                            <div className="d-flex justify-content-between align-items-center mb-1">
                              <strong className="text-dark small">{rule.title}</strong>
                              <span
                                className={`badge ${
                                  isStudent ? 'bg-primary-subtle text-primary' : 'bg-success-subtle text-success'
                                } fw-bold`}
                              >
                                {rule.points_text}
                              </span>
                            </div>
                            <small className="text-muted d-block" style={{ fontSize: '0.74rem' }}>
                              {rule.description}
                            </small>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
          </div>
          <div className="modal-footer bg-light py-2">
            <button type="button" className="btn btn-secondary btn-sm rounded-3 px-3" onClick={onClose}>
              Tutup
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};

export default PointsBreakdownModal;
