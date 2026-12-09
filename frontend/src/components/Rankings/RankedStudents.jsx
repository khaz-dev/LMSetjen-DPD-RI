/**
 * ✨ PHASE 10.1: RankedStudents Component
 * Displays top students ranked by points with filtering by period (lifetime, yearly, monthly)
 * and interactive detailed Points Breakdown modal.
 * Shown on homepage CTA section & rankings page
 */

import React, { useState, useEffect } from 'react';
import apiInstance from '../../utils/axios';
import Toast from '../../views/plugin/Toast';
import UserAvatar from '../Common/UserAvatar';
import PointsBreakdownModal from './PointsBreakdownModal';
import './Rankings.css';

const RankedStudents = ({ maxResults = 5 }) => {
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(false);
  const [period, setPeriod] = useState('lifetime');
  const [brokenImages, setBrokenImages] = useState({});

  // Modal State for Rincian Poin Siswa
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [breakdownData, setBreakdownData] = useState(null);
  const [loadingBreakdown, setLoadingBreakdown] = useState(false);
  const [showModal, setShowModal] = useState(false);
  const [modalPeriod, setModalPeriod] = useState('lifetime');

  /**
   * Fetch ranked students from API
   */
  const fetchRankedStudents = async (selectedPeriod = 'lifetime') => {
    try {
      setLoading(true);
      const endpoint = `/rankings/students/${selectedPeriod}/`;
      const response = await apiInstance.get(endpoint);
      
      // Take only first maxResults items
      if (response.data && Array.isArray(response.data)) {
        setStudents(response.data.slice(0, maxResults));
      } else if (response.data && response.data.results) {
        setStudents(response.data.results.slice(0, maxResults));
      }
    } catch (error) {
      console.error('Error fetching ranked students:', error);
      // Only show error toast for actual server errors (5xx), not for 404s or empty results
      if (error.response?.status >= 500) {
        Toast().fire({
          icon: 'error',
          title: 'Error',
          text: 'Gagal memuat daftar peserta terbaik'
        });
      }
      setStudents([]);
    } finally {
      setLoading(false);
    }
  };

  /**
   * Fetch breakdown data for a student with a specific period filter
   */
  const fetchBreakdown = async (student, targetPeriod) => {
    setLoadingBreakdown(true);
    try {
      const userId = student.user_id || student.user?.id || '';
      const studentId = student.id || student.student_id || '';
      const response = await apiInstance.get(
        `/student/points-breakdown/?user_id=${userId}&student_id=${studentId}&period=${targetPeriod}`
      );
      if (response.data) {
        setBreakdownData(response.data);
      }
    } catch (err) {
      console.error('Error fetching student breakdown:', err);
    } finally {
      setLoadingBreakdown(false);
    }
  };

  /**
   * Handle opening breakdown modal for a student
   */
  const handleOpenBreakdown = (student) => {
    setSelectedStudent(student);
    setBreakdownData(null);
    setModalPeriod(period);
    setShowModal(true);
    fetchBreakdown(student, period);
  };

  /**
   * Handle changing period filter inside breakdown modal
   */
  const handleModalPeriodChange = (newPeriod) => {
    setModalPeriod(newPeriod);
    if (selectedStudent) {
      fetchBreakdown(selectedStudent, newPeriod);
    }
  };

  /**
   * Effect hook to fetch data when period changes
   */
  useEffect(() => {
    fetchRankedStudents(period);
  }, [period]);

  /**
   * Handle period filter change
   */
  const handlePeriodChange = (newPeriod) => {
    setPeriod(newPeriod);
  };

  /**
   * Handle broken image - show gradient fallback
   */
  const handleImageError = (studentId) => {
    setBrokenImages(prev => ({ ...prev, [studentId]: true }));
  };

  /**
   * Get points value based on current period or API returned points
   */
  const getPoints = (student, targetPeriod = period) => {
    if (!student) return 0;
    if (targetPeriod === 'monthly') return student?.monthly_points ?? 0;
    if (targetPeriod === 'yearly') return student?.yearly_points ?? 0;
    if (targetPeriod === 'lifetime') return student?.lifetime_points ?? 0;
    if (student?.points !== undefined && student?.points !== null) {
      return student.points;
    }
    return student?.lifetime_points ?? 0;
  };

  return (
    <div className="ranked-students-widget card h-100 shadow-sm">
      {/* Header */}
      <div className="card-header bg-gradient-primary text-white d-flex justify-content-between align-items-center">
        <h5 className="mb-0 d-flex align-items-center gap-2">
          <i className="fas fa-graduation-cap"></i>
          <span>Peserta Terbaik</span>
        </h5>
        <span className="badge bg-white text-primary fw-bold">Top {students.length > 0 ? students.length : maxResults}</span>
      </div>

      {/* Filter Buttons */}
      <div className="ranking-filters p-2 px-3 border-bottom">
        <div className="btn-group d-flex gap-1" role="group">
          {['lifetime', 'yearly', 'monthly'].map((p) => (
            <button
              key={p}
              className={`btn btn-sm flex-fill ${
                period === p 
                  ? 'btn-primary' 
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
          <div className="spinner-border spinner-border-sm text-primary" role="status">
            <span className="visually-hidden">Loading...</span>
          </div>
          <p className="mt-1 text-muted small mb-0">Memuat peringkat...</p>
        </div>
      )}

      {/* Empty State */}
      {!loading && students.length === 0 && (
        <div className="card-body text-center py-3 empty-state-compact">
          <i className="fas fa-inbox text-muted mb-1" style={{ fontSize: '1.4rem' }}></i>
          <p className="text-muted mb-0 small">
            {period === 'monthly'
              ? 'Belum ada data untuk bulan ini'
              : period === 'yearly'
              ? 'Belum ada data untuk tahun ini'
              : 'Belum ada data peserta'}
          </p>
        </div>
      )}

      {/* Rankings List */}
      {!loading && students.length > 0 && (
        <div className="rankings-list">
          {students.map((student, index) => (
            <div
              key={student.id}
              className={`ranking-item d-flex align-items-center top-${student.rank_position} ${
                index < students.length - 1 ? 'border-bottom' : ''
              }`}
            >
              {/* Rank Badge & Avatar */}
              <div className="rank-badge-avatar-group d-flex align-items-center">
                <div className={`badge-rank-pill rank-${student.rank_position}`}>
                  {student.rank_position === 1 ? (
                    <i className="fas fa-crown text-warning" title="Peringkat 1"></i>
                  ) : (
                    student.rank
                  )}
                </div>
                <div className="rank-avatar-box">
                  <UserAvatar
                    src={student.image}
                    name={student.full_name}
                    userId={student.id}
                    role={student.position_name || student.organization_unit_name || 'Peserta LMS'}
                    userType={student.user_type}
                    organization={student.organization_unit_name || student.unor_nama}
                    position={student.position_name}
                    instansi={student.instansi_asal}
                    size={42}
                    className="ranking-avatar"
                  />
                </div>
              </div>

              {/* Student Info */}
              <div className="ranking-info flex-grow-1 min-w-0 ms-2">
                <div className="d-flex align-items-center gap-1 mb-0 flex-wrap">
                  <h6 className="mb-0 text-truncate" title={student.full_name}>
                    {student.full_name}
                  </h6>
                  {student.manta_level_name && (
                    <span 
                      className="badge rounded-pill text-white flex-shrink-0" 
                      style={{ 
                        backgroundColor: student.manta_level_color || '#10b981', 
                        fontSize: '0.64rem',
                        padding: '2px 7px',
                        fontWeight: 600
                      }}
                      title={`Tingkat Kompetensi ASN: Level ${student.manta_level || 1} (${student.manta_level_name})`}
                    >
                      <i className={`${student.manta_level_icon || 'fas fa-seedling'} me-1`}></i>
                      {student.manta_level_name}
                    </span>
                  )}
                </div>
                <small className="text-muted d-block text-truncate">
                  {student.position_name || student.organization_unit_name || student.country || '—'}
                </small>
              </div>

              {/* Points Display - Interactive with Click to View Breakdown */}
              <div 
                className="ranking-points text-end"
                style={{ cursor: 'pointer' }}
                onClick={() => handleOpenBreakdown(student)}
                title="Klik untuk melihat darimana poin ini diperoleh"
              >
                <div className="points-value d-flex align-items-center justify-content-end gap-1">
                  <span>{getPoints(student)}</span>
                  <i className="fas fa-circle-info text-primary ms-1" style={{ fontSize: '0.8rem' }}></i>
                </div>
                <small className="points-label text-muted d-block">
                  poin • <span className="text-primary fw-bold">rincian</span>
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
          Poin diakumulasikan dari penyelesaian kursus, kelulusan kuis, forum & keaktifan belajar
        </small>
      </div>

      {/* Modal Rincian Perolehan Poin Siswa */}
      <PointsBreakdownModal
        show={showModal}
        onClose={() => setShowModal(false)}
        role="student"
        variant="rankings"
        data={breakdownData}
        loading={loadingBreakdown}
        period={modalPeriod}
        onPeriodChange={handleModalPeriodChange}
        profile={selectedStudent}
        fallbackPoints={getPoints(selectedStudent, modalPeriod)}
      />
    </div>
  );
};

export default React.memo(RankedStudents);
