import { SEARCH_CONSOLE_SCOPE } from "./search-console";

/** Minimal Chrome Identity contract, kept injectable so browser behavior can be tested. */
export interface SearchConsoleIdentity {
  getAuthToken(details: {
    interactive: boolean;
    scopes: string[];
  }): Promise<{ token?: string; grantedScopes?: string[] }>;
  removeCachedAuthToken(details: { token: string }): Promise<void>;
}
export interface SearchConsolePermissions {
  request(permissions: { permissions: string[]; origins: string[] }): Promise<boolean>;
}

/** Call connect only from a user gesture. Chrome owns token expiry and its in-memory cache. */
export async function connectSearchConsole(
  clientId: string | undefined,
  identity: SearchConsoleIdentity | undefined,
  permissions: SearchConsolePermissions,
): Promise<string> {
  if (!clientId?.trim())
    throw new Error("Google OAuth client ID is not configured for this build.");
  if (!identity) throw new Error("Google authentication is not supported in this browser.");
  let allowed: boolean;
  try {
    allowed = await permissions.request({
      permissions: ["identity"],
      origins: ["https://www.googleapis.com/*", "https://searchconsole.googleapis.com/*"],
    });
  } catch {
    throw new Error("Google permission request failed.");
  }
  if (!allowed) throw new Error("Google permissions were not granted.");
  let result: { token?: string; grantedScopes?: string[] };
  try {
    result = await identity.getAuthToken({ interactive: true, scopes: [SEARCH_CONSOLE_SCOPE] });
  } catch {
    throw new Error("Google authorization was cancelled or failed.");
  }
  if (!result.token) throw new Error("Google did not return an access token.");
  if (result.grantedScopes && !result.grantedScopes.includes(SEARCH_CONSOLE_SCOPE)) {
    await identity.removeCachedAuthToken({ token: result.token });
    throw new Error("Google did not grant Search Console access.");
  }
  return result.token;
}

/** Removes the local cached token; it does not revoke consent at Google. */
export async function disconnectSearchConsole(
  identity: SearchConsoleIdentity,
  token: string,
): Promise<void> {
  if (token) await identity.removeCachedAuthToken({ token });
}
