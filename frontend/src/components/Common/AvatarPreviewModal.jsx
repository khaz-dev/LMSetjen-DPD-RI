import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import {
  computeAdaptivePreviewSize,
  getAvatarColor,
  getAvatarInitials,
  getUserTypeMeta,
} from "../../utils/avatarUtils";
import "./AvatarPreviewModal.css";

const AvatarPreviewModal = ({ previewData, onClose }) => {
  const navigate = useNavigate();
  const [imgError, setImgError] = useState(false);
  const [circleSize, setCircleSize] = useState(180);

  useEffect(() => {
    setImgError(false);
    setCircleSize(180);
  }, [previewData?.imageUrl, previewData?.name]);

  useEffect(() => {
    if (!previewData) return;

    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        onClose();
      }
    };

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [previewData, onClose]);

  if (!previewData) return null;

  const {
    imageUrl,
    name,
    userId,
    role,
    userType,
    organization,
    position,
    instansi,
    pekerjaan,
    location,
    profileUrl,
    onViewProfile,
    onUploadPhoto,
    isOwnProfile,
  } = previewData;

  const hasPhoto = Boolean(imageUrl && !imgError);
  const initials = getAvatarInitials(name, "?");
  const avatarColor = getAvatarColor(userId || name);
  const typeMeta = getUserTypeMeta(userType);

  const bannerGradient = typeMeta?.bannerGradient || avatarColor.gradient;

  const handleImageLoad = (e) => {
    const { naturalWidth, naturalHeight } = e.currentTarget;
    setCircleSize(computeAdaptivePreviewSize(naturalWidth, naturalHeight));
  };

  const handleViewProfile = () => {
    onClose();
    if (onViewProfile) {
      onViewProfile();
    } else if (profileUrl) {
      navigate(profileUrl);
    }
  };

  const handleUploadPhoto = () => {
    onClose();
    if (onUploadPhoto) {
      onUploadPhoto();
    } else if (profileUrl) {
      navigate(profileUrl);
    }
  };

  // Build contextual info items tailored to INTERNAL / ASN / UMUM
  const infoItems = [];
  if (typeMeta?.key === "INTERNAL") {
    if (organization) infoItems.push({ icon: "fas fa-sitemap", text: organization });
    if (position) infoItems.push({ icon: "fas fa-briefcase", text: position });
  } else if (typeMeta?.key === "ASN") {
    if (instansi) infoItems.push({ icon: "fas fa-building", text: instansi });
    if (organization && organization !== instansi) {
      infoItems.push({ icon: "fas fa-sitemap", text: organization });
    }
    if (position) infoItems.push({ icon: "fas fa-briefcase", text: position });
  } else {
    if (organization && organization !== instansi) {
      infoItems.push({ icon: "fas fa-sitemap", text: organization });
    }
    if (position) infoItems.push({ icon: "fas fa-briefcase", text: position });
    if (pekerjaan && pekerjaan !== position) {
      infoItems.push({ icon: "fas fa-briefcase", text: pekerjaan });
    }
    if (instansi) infoItems.push({ icon: "fas fa-building", text: instansi });
    if (location) infoItems.push({ icon: "fas fa-map-marker-alt", text: location });
  }

  const effectiveSize = hasPhoto ? circleSize : 156;
  const initialsFontSize = Math.round(effectiveSize * 0.36);

  return createPortal(
    <div
      className="avatar-preview-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Profil ${name}`}
    >
      <div
        className="avatar-preview-card"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="avatar-preview-close"
          onClick={onClose}
          aria-label="Tutup pratinjau profil"
          title="Tutup (Esc)"
        >
          <i className="fas fa-times" />
        </button>

        {/* Soft ambient header banner */}
        <div
          className="avatar-preview-banner"
          style={{ background: bannerGradient }}
        >
          {hasPhoto && (
            <div
              className="avatar-preview-banner-blur"
              style={{ backgroundImage: `url(${imageUrl})` }}
              aria-hidden="true"
            />
          )}
        </div>

        {/* Circular Avatar Showcase (anti-stretch, anti-blur) */}
        <div className="avatar-preview-circle-stage">
          <div
            className="avatar-preview-circle-frame"
            style={{
              width: `${effectiveSize}px`,
              height: `${effectiveSize}px`,
            }}
          >
            {hasPhoto ? (
              <img
                src={imageUrl}
                alt={name}
                className="avatar-preview-circle-img"
                onLoad={handleImageLoad}
                onError={() => setImgError(true)}
              />
            ) : (
              <div
                className="avatar-preview-circle-initials"
                style={{
                  background: avatarColor.gradient,
                  fontSize: `${initialsFontSize}px`,
                }}
              >
                {initials}
              </div>
            )}
          </div>

          {!hasPhoto && (
            <span className="avatar-preview-no-photo-hint">
              <i className="fas fa-camera-retro me-1" />
              {imgError ? "Foto gagal dimuat" : "Belum mengunggah foto profil"}
            </span>
          )}
        </div>

        {/* Informative Profile Details */}
        <div className="avatar-preview-body">
          <h5 className="avatar-preview-name">{name}</h5>

          {(typeMeta || role) && (
            <div className="avatar-preview-badges">
              {typeMeta && (
                <span
                  className="avatar-preview-badge avatar-preview-badge--type"
                  style={{
                    backgroundColor: typeMeta.badgeBg,
                    color: typeMeta.badgeText,
                    borderColor: typeMeta.badgeBorder,
                  }}
                >
                  <i className={`${typeMeta.icon} me-1`} />
                  {typeMeta.label}
                </span>
              )}
              {role && (
                <span className="avatar-preview-badge avatar-preview-badge--role">
                  {role}
                </span>
              )}
            </div>
          )}

          {infoItems.length > 0 && (
            <div className="avatar-preview-info-list">
              {infoItems.map((item, idx) => (
                <div key={idx} className="avatar-preview-info-item">
                  <i className={`${item.icon} avatar-preview-info-icon`} />
                  <span>{item.text}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Action Footer */}
        {(profileUrl || onViewProfile || (isOwnProfile && onUploadPhoto)) && (
          <div className="avatar-preview-footer">
            {isOwnProfile && (onUploadPhoto || profileUrl) && (
              <button
                type="button"
                className="avatar-preview-btn avatar-preview-btn--secondary"
                onClick={handleUploadPhoto}
              >
                <i className="fas fa-camera me-2" />
                {hasPhoto ? "Ubah Foto" : "Unggah Foto"}
              </button>
            )}

            {(profileUrl || onViewProfile) && (
              <button
                type="button"
                className="avatar-preview-btn avatar-preview-btn--primary"
                onClick={handleViewProfile}
              >
                <i className="fas fa-user me-2" />
                Lihat Profil
              </button>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};

export default AvatarPreviewModal;
