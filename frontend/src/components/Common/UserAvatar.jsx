import React, { useEffect, useState } from "react";
import { useAvatarPreview } from "./AvatarPreviewContext";
import {
  getAvatarColor,
  getAvatarInitials,
  getUserTypeMeta,
  resolveUserAvatarUrl,
} from "../../utils/avatarUtils";
import "./UserAvatar.css";

const SIZE_MAP = {
  xs: 24,
  sm: 32,
  md: 40,
  lg: 56,
  xl: 80,
  "2xl": 112,
};

/**
 * Centralized, consistent circular user avatar component.
 * - Renders validated profile image (`object-fit: cover`, circular).
 * - Automatically falls back to deterministic client-side initials when no
 *   photo exists or if the image fails to load (`onError`).
 * - Integrates with AvatarPreviewContext so both photo and initials avatars
 *   can be clicked to open the circular, informative profile preview modal.
 */
const UserAvatar = ({
  src,
  imageUrl,
  name = "Pengguna",
  userId,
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
  size = 40,
  showTypeRing = false,
  previewable = true,
  className = "",
  style = {},
  imgClassName = "",
  alt,
}) => {
  const { getAvatarPreviewProps } = useAvatarPreview();
  const resolvedSrc = resolveUserAvatarUrl(src ?? imageUrl);
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedSrc]);

  const pixelSize =
    typeof size === "number" ? size : SIZE_MAP[size] || SIZE_MAP.md;

  const hasValidImage = Boolean(resolvedSrc && !imgFailed);
  const initials = getAvatarInitials(name, "?");
  const color = getAvatarColor(userId || name);
  const typeMeta = showTypeRing ? getUserTypeMeta(userType) : null;

  const fontSize = Math.max(10, Math.round(pixelSize * 0.38));

  const previewProps = previewable
    ? getAvatarPreviewProps({
        imageUrl: hasValidImage ? resolvedSrc : null,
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
      })
    : {};

  const ringStyle = typeMeta
    ? {
        boxShadow: `0 0 0 2px ${typeMeta.ringColor}`,
      }
    : {};

  return (
    <div
      className={`user-avatar ${typeMeta ? "user-avatar--ring" : ""} ${className}`.trim()}
      style={{
        width: `${pixelSize}px`,
        height: `${pixelSize}px`,
        ...ringStyle,
        ...style,
      }}
      {...previewProps}
    >
      {hasValidImage ? (
        <img
          src={resolvedSrc}
          alt={alt || name || "Avatar"}
          className={`user-avatar-img ${imgClassName}`.trim()}
          loading="lazy"
          onError={() => setImgFailed(true)}
        />
      ) : (
        <span
          className="user-avatar-initials"
          style={{
            background: color.gradient,
            fontSize: `${fontSize}px`,
          }}
          aria-label={alt || name || "Avatar"}
        >
          {initials}
        </span>
      )}
    </div>
  );
};

export default UserAvatar;
