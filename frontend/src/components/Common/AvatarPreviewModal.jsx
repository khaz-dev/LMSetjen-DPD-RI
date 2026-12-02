import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import "./AvatarPreviewModal.css";

const AvatarPreviewModal = ({ previewData, onClose }) => {
  const navigate = useNavigate();
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [previewData?.imageUrl]);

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

  const { imageUrl, name, role, profileUrl, onViewProfile } = previewData;

  const handleViewProfile = () => {
    onClose();
    if (onViewProfile) {
      onViewProfile();
    } else if (profileUrl) {
      navigate(profileUrl);
    }
  };

  return createPortal(
    <div
      className="avatar-preview-backdrop"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Foto profil ${name}`}
    >
      <div
        className="avatar-preview-card"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="avatar-preview-close"
          onClick={onClose}
          aria-label="Tutup pratinjau foto"
          title="Tutup (Esc)"
        >
          <i className="fas fa-times" />
        </button>

        <div className="avatar-preview-image-wrap">
          {!imgError ? (
            <img
              src={imageUrl}
              alt={name}
              className="avatar-preview-image"
              onError={() => setImgError(true)}
            />
          ) : (
            <div className="avatar-preview-error">
              <i className="fas fa-image-slash mb-2" style={{ fontSize: "2rem" }} />
              <span>Foto tidak dapat dimuat</span>
            </div>
          )}
        </div>

        <div className="avatar-preview-footer">
          <div className="avatar-preview-meta">
            <h5 className="avatar-preview-name">{name}</h5>
            {role && <span className="avatar-preview-role">{role}</span>}
          </div>

          {(profileUrl || onViewProfile) && (
            <button
              type="button"
              className="avatar-preview-profile-btn"
              onClick={handleViewProfile}
            >
              <i className="fas fa-user me-2" />
              Lihat Profil
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};

export default AvatarPreviewModal;
