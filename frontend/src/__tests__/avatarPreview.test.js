import { describe, it, expect } from "vitest";
import { getPreviewableAvatarUrl } from "../components/Common/AvatarPreviewContext";
import {
  computeAdaptivePreviewSize,
  getAvatarColor,
  getAvatarInitials,
  getUserTypeMeta,
  resolveUserAvatarUrl,
} from "../utils/avatarUtils";

describe("getPreviewableAvatarUrl", () => {
  it("returns valid uploaded image URLs", () => {
    expect(getPreviewableAvatarUrl("/media/user_profile_images/foto.jpg")).toBe(
      "/media/user_profile_images/foto.jpg"
    );
    expect(getPreviewableAvatarUrl("https://example.com/avatar.png")).toBe(
      "https://example.com/avatar.png"
    );
    expect(getPreviewableAvatarUrl("data:image/png;base64,abc123")).toBe(
      "data:image/png;base64,abc123"
    );
  });

  it("rejects empty, null, placeholder, and ui-avatars URLs", () => {
    expect(getPreviewableAvatarUrl("")).toBeNull();
    expect(getPreviewableAvatarUrl(null)).toBeNull();
    expect(getPreviewableAvatarUrl(undefined)).toBeNull();
    expect(getPreviewableAvatarUrl("default-user.jpg")).toBeNull();
    expect(getPreviewableAvatarUrl("/images/placeholders/default-avatar.svg")).toBeNull();
    expect(getPreviewableAvatarUrl("/images/placeholders/default-instructor.svg")).toBeNull();
    expect(
      getPreviewableAvatarUrl("https://ui-avatars.com/api/?name=Budi&size=96")
    ).toBeNull();
    expect(resolveUserAvatarUrl("default-avatar.jpg")).toBeNull();
  });
});

describe("avatarUtils", () => {
  it("extracts 1-2 uppercase initials from names", () => {
    expect(getAvatarInitials("Budi Santoso")).toBe("BS");
    expect(getAvatarInitials("Siti Rahma Putri")).toBe("SP");
    expect(getAvatarInitials("Admin")).toBe("A");
    expect(getAvatarInitials("")).toBe("?");
    expect(getAvatarInitials(null)).toBe("?");
  });

  it("returns deterministic palette colors for the same seed", () => {
    const first = getAvatarColor("user-42");
    const second = getAvatarColor("user-42");
    expect(first).toEqual(second);
    expect(first.bg).toMatch(/^#[0-9a-f]{6}$/i);
    expect(first.gradient).toContain("linear-gradient");
  });

  it("maps INTERNAL, ASN, and UMUM user types", () => {
    expect(getUserTypeMeta("INTERNAL")?.label).toBe("Pegawai Setjen DPD RI");
    expect(getUserTypeMeta("asn")?.label).toBe("ASN");
    expect(getUserTypeMeta("UMUM")?.label).toBe("Peserta Umum");
    expect(getUserTypeMeta("unknown")).toBeNull();
  });

  it("computes adaptive circular preview size without over-upscaling small images", () => {
    expect(computeAdaptivePreviewSize(80, 80)).toBe(128);
    expect(computeAdaptivePreviewSize(120, 120)).toBe(150);
    expect(computeAdaptivePreviewSize(512, 512)).toBe(200);
    expect(computeAdaptivePreviewSize(0, 0)).toBe(180);
  });
});
