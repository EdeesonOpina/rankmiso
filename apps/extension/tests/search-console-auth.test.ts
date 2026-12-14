import { describe, expect, it, vi } from "vitest";
import { connectSearchConsole, disconnectSearchConsole } from "../src/services/search-console-auth";
import { SEARCH_CONSOLE_SCOPE } from "../src/services/search-console";

describe("Search Console authentication", () => {
  it("requires explicit configuration and permission before requesting a token", async () => {
    const identity = {
      getAuthToken: vi
        .fn()
        .mockResolvedValue({ token: "private", grantedScopes: [SEARCH_CONSOLE_SCOPE] }),
      removeCachedAuthToken: vi.fn(),
    };
    const permissions = { request: vi.fn().mockResolvedValue(true) };
    await expect(connectSearchConsole("", identity, permissions)).rejects.toThrow("not configured");
    expect(permissions.request).not.toHaveBeenCalled();
    expect(await connectSearchConsole("public-client", identity, permissions)).toBe("private");
    expect(identity.getAuthToken).toHaveBeenCalledWith({
      interactive: true,
      scopes: [SEARCH_CONSOLE_SCOPE],
    });
    await disconnectSearchConsole(identity, "private");
    expect(identity.removeCachedAuthToken).toHaveBeenCalledWith({ token: "private" });
  });

  it("handles denied permissions, failed authorization and missing scope without exposing provider errors", async () => {
    const identity = {
      getAuthToken: vi.fn(),
      removeCachedAuthToken: vi.fn().mockResolvedValue(undefined),
    };
    const permissions = { request: vi.fn().mockResolvedValue(false) };
    await expect(connectSearchConsole("client", identity, permissions)).rejects.toThrow(
      "not granted",
    );
    expect(identity.getAuthToken).not.toHaveBeenCalled();
    permissions.request.mockResolvedValue(true);
    identity.getAuthToken.mockRejectedValueOnce(new Error("secret token"));
    await expect(connectSearchConsole("client", identity, permissions)).rejects.toThrow(
      "cancelled or failed",
    );
    identity.getAuthToken.mockResolvedValueOnce({ token: "private", grantedScopes: [] });
    await expect(connectSearchConsole("client", identity, permissions)).rejects.toThrow(
      "did not grant",
    );
    expect(identity.removeCachedAuthToken).toHaveBeenCalledWith({ token: "private" });
  });
  it("sanitizes permission API errors without requesting a token", async () => {
    const identity = { getAuthToken: vi.fn(), removeCachedAuthToken: vi.fn() };
    const permissions = { request: vi.fn().mockRejectedValue(new Error("private browser detail")) };
    await expect(connectSearchConsole("client", identity, permissions)).rejects.toThrow(
      "permission request failed",
    );
    expect(identity.getAuthToken).not.toHaveBeenCalled();
  });
});
