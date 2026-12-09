import React, { createContext, useContext, useState, useCallback, useMemo } from "react";
import { resolveUserAvatarUrl } from "../../utils/avatarUtils";
import AvatarPreviewModal from "./AvatarPreviewModal";

const AvatarPreviewContext = createContext(null);

/**
 * Checks whether an image URL represents a real, previewable user profile photo
 * (excludes empty values, known placeholders, and generated initials URLs).
 * @param {string} imageUrl
 * @returns {string|null} Validated URL or null
 */
export const getPreviewableAvatarUrl = (imageUrl) => {
  return resolveUserAvatarUrl(imageUrl);
};

export const AvatarPreviewProvider = ({ children }) => {
  const [previewData, setPreviewData] = useState(null);

  const openAvatarPreview = useCallback(
    ({
      imageUrl,
      name = "",
      userId = null,
      role = "",
      userType = "",
      organization = "",
      position = "",
      instansi = "",
      pekerjaan = "",
      location = "",
      profileUrl = null,
      onViewProfile = null,
      onUploadPhoto = null,
      isOwnProfile = false,
      disabled = false,
    } = {}) => {
      if (disabled) return;
      const safeUrl = getPreviewableAvatarUrl(imageUrl);
      const cleanName = typeof name === "string" ? name.trim() : "";
      if (!safeUrl && !cleanName) return;

      setPreviewData({
        imageUrl: safeUrl,
        name: cleanName || "Pengguna",
        userId: userId ?? null,
        role: typeof role === "string" ? role.trim() : "",
        userType: typeof userType === "string" ? userType.trim() : "",
        organization: typeof organization === "string" ? organization.trim() : "",
        position: typeof position === "string" ? position.trim() : "",
        instansi: typeof instansi === "string" ? instansi.trim() : "",
        pekerjaan: typeof pekerjaan === "string" ? pekerjaan.trim() : "",
        location: typeof location === "string" ? location.trim() : "",
        profileUrl: profileUrl || null,
        onViewProfile: typeof onViewProfile === "function" ? onViewProfile : null,
        onUploadPhoto: typeof onUploadPhoto === "function" ? onUploadPhoto : null,
        isOwnProfile: Boolean(isOwnProfile),
      });
    },
    []
  );

  const closeAvatarPreview = useCallback(() => {
    setPreviewData(null);
  }, []);

  const getAvatarPreviewProps = useCallback(
    ({
      imageUrl,
      name = "",
      userId = null,
      role = "",
      userType = "",
      organization = "",
      position = "",
      instansi = "",
      pekerjaan = "",
      location = "",
      profileUrl = null,
      onViewProfile = null,
      onUploadPhoto = null,
      isOwnProfile = false,
      disabled = false,
    } = {}) => {
      if (disabled) return {};
      const safeUrl = getPreviewableAvatarUrl(imageUrl);
      const cleanName = typeof name === "string" ? name.trim() : "";
      if (!safeUrl && !cleanName) return {};

      const trigger = (e) => {
        if (e) e.stopPropagation();
        openAvatarPreview({
          imageUrl: safeUrl,
          name: cleanName,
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
        });
      };

      const label = cleanName
        ? safeUrl
          ? `Lihat foto profil ${cleanName}`
          : `Lihat info profil ${cleanName}`
        : "Lihat foto profil";

      return {
        "data-avatar-preview": "true",
        role: "button",
        tabIndex: 0,
        title: label,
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
