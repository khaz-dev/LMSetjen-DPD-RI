import { describe, it, expect } from "vitest";
import { getPreviewableAvatarUrl } from "../components/Common/AvatarPreviewContext";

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
  });
});
