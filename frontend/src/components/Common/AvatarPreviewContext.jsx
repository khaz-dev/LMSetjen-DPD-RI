import React, { createContext, useContext, useState, useCallback, useMemo } from "react";
import { getValidProfileImageUrl } from "../../utils/imageUtils";
import AvatarPreviewModal from "./AvatarPreviewModal";

const AvatarPreviewContext = createContext(null);

/**
 * Checks whether an image URL represents a real, previewable user profile photo
 * (excludes empty values, known placeholders, and generated initials URLs).
 * @param {string} imageUrl
 * @returns {string|null} Validated URL or null
 */
export const getPreviewableAvatarUrl = (imageUrl) => {
  const safeUrl = getValidProfileImageUrl(imageUrl, "");
  if (!safeUrl) return null;

  const lower = safeUrl.toLowerCase();
  if (
    lower.includes("ui-avatars.com") ||
    lower.includes("/images/placeholders/") ||
    lower.includes("default-avatar") ||
    lower.includes("default-user")
  ) {
    return null;
  }

  return safeUrl;
};

export const AvatarPreviewProvider = ({ children }) => {
  const [previewData, setPreviewData] = useState(null);

  const openAvatarPreview = useCallback(
    ({ imageUrl, name = "", role = "", profileUrl = null, onViewProfile = null } = {}) => {
      const safeUrl = getPreviewableAvatarUrl(imageUrl);
      if (!safeUrl) return;

      setPreviewData({
        imageUrl: safeUrl,
        name: name?.trim() || "Pengguna",
        role: role?.trim() || "",
        profileUrl: profileUrl || null,
        onViewProfile: typeof onViewProfile === "function" ? onViewProfile : null,
      });
    },
    []
  );

  const closeAvatarPreview = useCallback(() => {
    setPreviewData(null);
  }, []);

  const getAvatarPreviewProps = useCallback(
    ({ imageUrl, name = "", role = "", profileUrl = null, onViewProfile = null } = {}) => {
      const safeUrl = getPreviewableAvatarUrl(imageUrl);
      if (!safeUrl) return {};

      const trigger = (e) => {
        if (e) e.stopPropagation();
        openAvatarPreview({ imageUrl: safeUrl, name, role, profileUrl, onViewProfile });
      };

      return {
        "data-avatar-preview": "true",
        role: "button",
        tabIndex: 0,
        title: name ? `Lihat foto profil ${name}` : "Lihat foto profil",
        onClick: trigger,
        onKeyDown: (e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            trigger(e);
          }
        },
      };
    },
    [openAvatarPreview]
  );

  const value = useMemo(
    () => ({
      openAvatarPreview,
      closeAvatarPreview,
      getAvatarPreviewProps,
      isPreviewable: getPreviewableAvatarUrl,
    }),
    [openAvatarPreview, closeAvatarPreview, getAvatarPreviewProps]
  );

  return (
    <AvatarPreviewContext.Provider value={value}>
      {children}
      <AvatarPreviewModal previewData={previewData} onClose={closeAvatarPreview} />
    </AvatarPreviewContext.Provider>
  );
};

export const useAvatarPreview = () => {
  const ctx = useContext(AvatarPreviewContext);
  if (!ctx) {
    return {
      openAvatarPreview: () => {},
      closeAvatarPreview: () => {},
      getAvatarPreviewProps: () => ({}),
      isPreviewable: getPreviewableAvatarUrl,
    };
  }
  return ctx;
};

export default AvatarPreviewContext;
