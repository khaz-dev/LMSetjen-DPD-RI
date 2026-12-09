import { getValidProfileImageUrl } from "./imageUtils";

export const AVATAR_PALETTE = [
  { bg: "#0f766e", gradient: "linear-gradient(135deg, #0d9488 0%, #115e59 100%)" },
  { bg: "#1d4ed8", gradient: "linear-gradient(135deg, #2563eb 0%, #1e40af 100%)" },
  { bg: "#4338ca", gradient: "linear-gradient(135deg, #4f46e5 0%, #3730a3 100%)" },
  { bg: "#0369a1", gradient: "linear-gradient(135deg, #0284c7 0%, #075985 100%)" },
  { bg: "#047857", gradient: "linear-gradient(135deg, #059669 0%, #065f46 100%)" },
  { bg: "#6d28d9", gradient: "linear-gradient(135deg, #7c3aed 0%, #5b21b6 100%)" },
  { bg: "#be123c", gradient: "linear-gradient(135deg, #e11d48 0%, #9f1239 100%)" },
  { bg: "#b45309", gradient: "linear-gradient(135deg, #d97706 0%, #92400e 100%)" },
  { bg: "#334155", gradient: "linear-gradient(135deg, #475569 0%, #1e293b 100%)" },
  { bg: "#0e7490", gradient: "linear-gradient(135deg, #0891b2 0%, #155e75 100%)" },
];

export const USER_TYPE_META = {
  INTERNAL: {
    key: "INTERNAL",
    label: "Pegawai Setjen DPD RI",
    shortLabel: "Setjen DPD RI",
    ringColor: "#1d4ed8",
    badgeBg: "#eff6ff",
    badgeText: "#1e40af",
    badgeBorder: "#bfdbfe",
    bannerGradient: "linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%)",
    icon: "fas fa-landmark",
  },
  ASN: {
    key: "ASN",
    label: "ASN",
    shortLabel: "ASN",
    ringColor: "#0f766e",
    badgeBg: "#f0fdfa",
    badgeText: "#115e59",
    badgeBorder: "#99f6e4",
    bannerGradient: "linear-gradient(135deg, #115e59 0%, #0d9488 100%)",
    icon: "fas fa-id-badge",
  },
  UMUM: {
    key: "UMUM",
    label: "Peserta Umum",
    shortLabel: "Peserta Umum",
    ringColor: "#64748b",
    badgeBg: "#f8fafc",
    badgeText: "#475569",
    badgeBorder: "#e2e8f0",
    bannerGradient: "linear-gradient(135deg, #334155 0%, #475569 100%)",
    icon: "fas fa-user",
  },
};

/**
 * Resolves a real user profile photo URL, rejecting empty strings,
 * known static placeholders, and generated ui-avatars URLs.
 * @param {string} imageUrl
 * @returns {string|null}
 */
export const resolveUserAvatarUrl = (imageUrl) => {
  const safeUrl = getValidProfileImageUrl(imageUrl, "");
  if (!safeUrl) return null;

  const lower = safeUrl.toLowerCase();
  if (
    lower.includes("ui-avatars.com") ||
    lower.includes("/images/placeholders/") ||
    lower.includes("default-avatar") ||
    lower.includes("default-instructor") ||
    lower.includes("default-user")
  ) {
    return null;
  }

  return safeUrl;
};

/**
 * Extracts 1-2 uppercase initials from a user's display name.
 * @param {string} name
 * @param {string} fallback
 * @returns {string}
 */
export const getAvatarInitials = (name, fallback = "?") => {
  if (!name || typeof name !== "string") return fallback;
  const cleaned = name
    .trim()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!cleaned) return fallback;

  const parts = cleaned.split(" ").filter(Boolean);
  if (parts.length === 1) {
    return parts[0].charAt(0).toUpperCase();
  }
  return `${parts[0].charAt(0)}${parts[parts.length - 1].charAt(0)}`.toUpperCase();
};

/**
 * Deterministically picks a palette color from a seed (userId or name).
 * @param {string|number} seed
 * @returns {{ bg: string, gradient: string }}
 */
export const getAvatarColor = (seed) => {
  const str = String(seed || "user").trim().toLowerCase() || "user";
  let hash = 0;
  for (let i = 0; i < str.length; i += 1) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[hash % AVATAR_PALETTE.length];
};

/**
 * Returns display metadata for a user_type ('INTERNAL' | 'ASN' | 'UMUM').
 * @param {string} userType
 * @returns {object|null}
 */
export const getUserTypeMeta = (userType) => {
  if (!userType || typeof userType !== "string") return null;
  const key = userType.trim().toUpperCase();
  return USER_TYPE_META[key] || null;
};

/**
 * Computes an adaptive circular preview size (in px) so low-resolution
 * avatars are never stretched/upscaled into a blurry rectangle.
 * Caps upscale to <= 1.25x of natural dimensions, clamped to [128, 200].
 * @param {number} naturalWidth
 * @param {number} naturalHeight
 * @returns {number}
 */
export const computeAdaptivePreviewSize = (naturalWidth, naturalHeight) => {
  if (!naturalWidth || !naturalHeight || naturalWidth <= 0 || naturalHeight <= 0) {
    return 180;
  }
  const minDim = Math.min(naturalWidth, naturalHeight);
  const maxSafeUpscale = Math.round(minDim * 1.25);
  return Math.max(128, Math.min(200, maxSafeUpscale));
};
