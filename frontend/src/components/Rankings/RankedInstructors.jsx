/**
 * ✨ PHASE 10.1: RankedInstructors Component
 * Displays top 10 instructors ranked by points with filtering by period (lifetime, yearly, monthly)
 * Shown on homepage CTA section
 */

import React, { useState, useEffect } from 'react';
import apiInstance from '../../utils/axios';
import Toast from '../../views/plugin/Toast';
import UserAvatar from '../Common/UserAvatar';
import PointsBreakdownModal from './PointsBreakdownModal';
import './Rankings.css';

const RankedInstructors = ({ maxResults = 5 }) => {
  const [instructors, setInstructors] = useState([]);
  const [loading, setLoading] = useState(false);
  const [period, setPeriod] = useState('lifetime');
  const [brokenImages, setBrokenImages] = useState({});

  /**
   * Fetch ranked instructors from API
   */
  const fetchRankedInstructors = async (selectedPeriod = 'lifetime') => {
    try {
      setLoading(true);
      const endpoint = `/rankings/instructors/${selectedPeriod}/`;
      const response = await apiInstance.get(endpoint);
      
      // Take only first maxResults items
      if (response.data && Array.isArray(response.data)) {
        setInstructors(response.data.slice(0, maxResults));
      } else if (response.data && response.data.results) {
        setInstructors(response.data.results.slice(0, maxResults));
      }
    } catch (error) {
      console.error('Error fetching ranked instructors:', error);
      // Only show error toast for actual server errors (5xx), not for 404s or empty results
      if (error.response?.status >= 500) {
        Toast().fire({
          icon: 'error',
          title: 'Error',
          text: 'Gagal memuat daftar instruktur terbaik'
        });
      }
      setInstructors([]);
    } finally {
      setLoading(false);
    }
  };

  /**
   * Effect hook to fetch data when period changes
   */
  useEffect(() => {
    fetchRankedInstructors(period);
  }, [period]);

  /**
   * Handle period filter change
   */
  const handlePeriodChange = (newPeriod) => {
    setPeriod(newPeriod);
  };

  const [selectedInstructor, setSelectedInstructor] = useState(null);
  const [breakdownData, setBreakdownData] = useState(null);
  const [loadingBreakdown, setLoadingBreakdown] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [modalPeriod, setModalPeriod] = useState('lifetime');

  /**
   * Fetch breakdown data for an instructor with a specific period filter
   */
  const fetchBreakdown = async (instructor, targetPeriod) => {
    setLoadingBreakdown(true);
    try {
      const userId = instructor.user_id || instructor.user?.id || '';
      const teacherId = instructor.teacher_id || instructor.id || '';
      const response = await apiInstance.get(
        `/instructor/points-breakdown/?user_id=${userId}&teacher_id=${teacherId}&period=${targetPeriod}`
      );
      if (response.data) {
        setBreakdownData(response.data);
      }
    } catch (err) {
      console.error('Error fetching breakdown:', err);
    } finally {
      setLoadingBreakdown(false);
    }
  };

  /**
   * Handle opening breakdown modal for an instructor
   */
  const handleOpenBreakdown = (instructor) => {
    setSelectedInstructor(instructor);
    setBreakdownData(null);
    setModalPeriod(period);
    setShowModal(true);
    fetchBreakdown(instructor, period);
  };

  /**
   * Handle changing period filter inside breakdown modal
   */
  const handleModalPeriodChange = (newPeriod) => {
    setModalPeriod(newPeriod);
    if (selectedInstructor) {
      fetchBreakdown(selectedInstructor, newPeriod);
    }
  };

  /**
   * Handle broken image - show gradient fallback
   */
  const handleImageError = (instructorId) => {
    setBrokenImages(prev => ({ ...prev, [instructorId]: true }));
  };

  /**
   * Get points value based on current period or API returned points
   */
  const getPoints = (instructor, targetPeriod = period) => {
    if (!instructor) return 0;
    if (targetPeriod === 'monthly') return instructor?.monthly_points ?? 0;
    if (targetPeriod === 'yearly') return instructor?.yearly_points ?? 0;
    if (targetPeriod === 'lifetime') return instructor?.lifetime_points ?? 0;
    if (instructor?.points !== undefined && instructor?.points !== null) {
      return instructor.points;
    }
    return instructor?.lifetime_points ?? 0;
  };

  return (
    <div className="ranked-instructors-widget card h-100 shadow-sm">
      {/* Header */}
      <div className="card-header bg-gradient-success text-white d-flex justify-content-between align-items-center">
        <h5 className="mb-0 d-flex align-items-center gap-2">
          <i className="fas fa-chalkboard-user"></i>
          <span>Instruktur Terbaik</span>
        </h5>
        <span className="badge bg-white text-success fw-bold">Top {instructors.length > 0 ? instructors.length : maxResults}</span>
      </div>

      {/* Filter Buttons */}
      <div className="ranking-filters p-2 px-3 border-bottom">
        <div className="btn-group d-flex gap-1" role="group">
          {['lifetime', 'yearly', 'monthly'].map((p) => (
            <button
              key={p}
              className={`btn btn-sm flex-fill ${
                period === p 
                  ? 'btn-success' 
                  : 'btn-outline-secondary'
              }`}
              onClick={() => handlePeriodChange(p)}
            >
              {p === 'lifetime' && 'Sepanjang Masa'}
              {p === 'yearly' && 'Tahun Ini'}
              {p === 'monthly' && 'Bulan Ini'}
            </button>
          ))}
        </div>
      </div>

      {/* Loading State */}
      {loading && (
        <div className="card-body text-center py-3">
          <div className="spinner-border spinner-border-sm text-success" role="status">
            <span className="visually-hidden">Loading...</span>
          </div>
          <p className="mt-1 text-muted small mb-0">Memuat peringkat...</p>
        </div>
      )}

      {/* Empty State */}
      {!loading && instructors.length === 0 && (
        <div className="card-body text-center py-3 empty-state-compact">
          <i className="fas fa-inbox text-muted mb-1" style={{ fontSize: '1.4rem' }}></i>
          <p className="text-muted mb-0 small">
            {period === 'monthly'
              ? 'Belum ada data untuk bulan ini'
              : period === 'yearly'
              ? 'Belum ada data untuk tahun ini'
              : 'Belum ada data instruktur'}
          </p>
        </div>
      )}

      {/* Rankings List */}
      {!loading && instructors.length > 0 && (
        <div className="rankings-list">
          {instructors.map((instructor, index) => (
            <div
              key={instructor.id}
              className={`ranking-item d-flex align-items-center top-${instructor.rank_position} ${
                index < instructors.length - 1 ? 'border-bottom' : ''
              }`}
            >
              {/* Rank Badge & Avatar */}
              <div className="rank-badge-avatar-group d-flex align-items-center">
                <div className={`badge-rank-pill rank-${instructor.rank_position}`}>
                  {instructor.rank_position === 1 ? (
                    <i className="fas fa-crown text-warning" title="Peringkat 1"></i>
                  ) : (
                    instructor.rank
                  )}
                </div>
                <div className="rank-avatar-box">
                  <UserAvatar
                    src={instructor.image}
                    name={instructor.full_name}
                    userId={instructor.id}
                    role={instructor.position_name || 'Instruktur LMS'}
                    userType={instructor.user_type}
                    organization={instructor.organization_unit_name || instructor.unor_nama}
                    position={instructor.position_name}
                    instansi={instructor.instansi_asal}
                    profileUrl={instructor.teacher_id ? `/instructor-profile/${instructor.teacher_id}/` : null}
                    size={42}
                    className="ranking-avatar"
                  />
                </div>
              </div>

              {/* Instructor Info */}
              <div className="ranking-info flex-grow-1 min-w-0 ms-2">
                <div className="d-flex align-items-center gap-1 mb-0 flex-wrap">
                  <h6 className="mb-0 text-truncate" title={instructor.full_name}>
                    {instructor.full_name}
                  </h6>
                  {instructor.manta_level_name && (
                    <span
                      className="badge rounded-pill text-white flex-shrink-0"
                      style={{
                        backgroundColor: instructor.manta_level_color || '#0ea5e9',
                        fontSize: '0.64rem',
                        padding: '2px 7px',
                        fontWeight: 600
                      }}
                      title={`Jenjang Widyaiswara: Level ${instructor.manta_level || 1} (${instructor.manta_level_name})`}
                    >
                      <i className={`${instructor.manta_level_icon || 'fas fa-chalkboard-user'} me-1`}></i>
                      {instructor.manta_level_name}
                    </span>
                  )}
                </div>
                <small className="text-muted d-block text-truncate">
                  {instructor.position_name || instructor.organization_unit_name || instructor.country || '—'}
                </small>
              </div>

              {/* Points Display - Interactive with Click to View Breakdown */}
              <div 
                className="ranking-points text-end"
                style={{ cursor: 'pointer' }}
                onClick={() => handleOpenBreakdown(instructor)}
                title="Klik untuk melihat darimana poin ini diperoleh"
              >
                <div className="points-value d-flex align-items-center justify-content-end gap-1">
                  <span>{getPoints(instructor)}</span>
                  <i className="fas fa-circle-info text-success ms-1" style={{ fontSize: '0.8rem' }}></i>
                </div>
                <small className="points-label text-muted d-block">
                  poin • <span className="text-success fw-bold">rincian</span>
                </small>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Footer */}
      <div className="card-footer bg-light py-2 px-3 text-center">
        <small className="text-muted d-block" style={{ fontSize: '0.74rem' }}>
          <i className="fas fa-info-circle me-1"></i>
          Poin diakumulasikan dari kursus, peserta aktif, ulasan & testimoni terverifikasi
        </small>
      </div>

      {/* Modal Rincian Perolehan Poin */}
      <PointsBreakdownModal
        show={showModal}
        onClose={() => setShowModal(false)}
        role="instructor"
        variant="rankings"
        data={breakdownData}
        loading={loadingBreakdown}
        period={modalPeriod}
        onPeriodChange={handleModalPeriodChange}
        profile={selectedInstructor}
        fallbackPoints={getPoints(selectedInstructor, modalPeriod)}
      />
    </div>
  );
};

export default React.memo(RankedInstructors);
