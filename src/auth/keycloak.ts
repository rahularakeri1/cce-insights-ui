import Keycloak, { type KeycloakTokenParsed } from 'keycloak-js';

/**
 * Keycloak OIDC integration for the Insights UI.
 *
 * The dashboard's API calls go through the API gateway (`/v1/insights/**`), which requires a
 * valid Bearer token (issuer = the public Keycloak, audience = gateway-service, role
 * INSIGHTS_READ / COMPLIANCE_READ). This module performs the Authorization-Code + PKCE login,
 * exposes the live access token to the API client, and reads the user's Insights pages (menus)
 * from that same token.
 *
 * Config is build-time (VITE_*). When VITE_AUTH_ENABLED !== 'true' the app runs unauthenticated
 * (local dev with the Vite proxy / direct insights-service).
 */
export const authEnabled = import.meta.env.VITE_AUTH_ENABLED === 'true';

/**
 * The access-token claim with the user's Insights menu keys. cce-admin-service copies the menus of all the user's roles
 * onto the user, and the realm's `cce-profile` scope puts them into the token, whatever client the login used.
 */
export const INSIGHTS_MENUS_CLAIM = 'cce_insights_menus';

/** A forced token renewal when the tab comes back into view happens at most this often. */
export const FOCUS_RENEW_MIN_INTERVAL_MS = 30_000;

let keycloak: Keycloak | undefined;

/**
 * The menu keys in a parsed access token: the values of `cce_insights_menus` (a list; a single string counts as one key).
 * Anything that is not a non-empty string is ignored; no claim gives an empty list. Keycloak does not keep the values'
 * order: the sidebar orders them by its own list.
 */
export function menuKeysFromToken(token: KeycloakTokenParsed | undefined): string[] {
  const claim: unknown = token?.[INSIGHTS_MENUS_CLAIM];
  const values: unknown[] = Array.isArray(claim) ? claim : claim === undefined || claim === null ? [] : [claim];
  return values.filter((v): v is string => typeof v === 'string' && v.length > 0);
}

// ---- Token change notifications (for React's useSyncExternalStore) ----

const tokenListeners = new Set<() => void>();

/** Call `listener` after every sign-in and every token renewal. Returns the unsubscribe function. */
export function subscribeToken(listener: () => void): () => void {
  tokenListeners.add(listener);
  return () => {
    tokenListeners.delete(listener);
  };
}

function notifyTokenListeners(): void {
  for (const listener of [...tokenListeners]) listener();
}

let keysReadFrom: KeycloakTokenParsed | undefined;
let keysSignature = '';
let currentKeys: readonly string[] = [];

/**
 * The signed-in user's page keys, from the current access token (empty when auth is off or there is no token).
 * The same array comes back until the set of keys actually changes, so a renewal that changes nothing does not
 * re-render the app.
 */
export function getMenuKeys(): readonly string[] {
  const parsed = keycloak?.tokenParsed;
  if (parsed !== keysReadFrom) {
    keysReadFrom = parsed;
    const next = menuKeysFromToken(parsed);
    const signature = [...next].sort().join('\n');
    if (signature !== keysSignature) {
      keysSignature = signature;
      currentKeys = next;
    }
  }
  return currentKeys;
}

// ---- Login and renewal ----

let lastFocusRenewAt = Number.NEGATIVE_INFINITY;

/**
 * When the tab becomes visible again, renew the token now (`updateToken(-1)` forces it), so a role's menu change
 * shows as soon as the person comes back. At most once per FOCUS_RENEW_MIN_INTERVAL_MS; a failed renewal falls back
 * to a fresh login, like the background interval.
 */
function renewWhenVisible(): void {
  if (document.visibilityState !== 'visible' || !keycloak) return;
  const now = Date.now();
  if (now - lastFocusRenewAt < FOCUS_RENEW_MIN_INTERVAL_MS) return;
  lastFocusRenewAt = now;
  keycloak.updateToken(-1).catch(() => keycloak?.login());
}

export async function initAuth(): Promise<void> {
  if (!authEnabled) return;

  // The UI, Keycloak (/auth) and the gateway (/v1) are served on the SAME domain, so by
  // default derive the Keycloak URL from the current origin (e.g. https://cce.moh.gov.rw/auth).
  // This keeps the built image environment-agnostic — the same image works on UAT and PROD.
  // VITE_KEYCLOAK_URL is only needed as an override (e.g. local dev against a remote Keycloak).
  const keycloakUrl =
    import.meta.env.VITE_KEYCLOAK_URL || `${window.location.origin}/auth`;

  keycloak = new Keycloak({
    url: keycloakUrl,
    realm: import.meta.env.VITE_KEYCLOAK_REALM || 'cce',
    clientId: import.meta.env.VITE_KEYCLOAK_CLIENT_ID || 'cce-insights-ui',
  });

  // A new token may carry different menus: let subscribers (the sidebar, the route guard) re-read them.
  keycloak.onAuthSuccess = notifyTokenListeners;
  keycloak.onAuthRefreshSuccess = notifyTokenListeners;

  await keycloak.init({
    onLoad: 'login-required', // redirect unauthenticated users to the Keycloak login
    pkceMethod: 'S256',
    checkLoginIframe: false,
    // Return to wherever the user was after login.
    redirectUri: window.location.href,
  });

  // Proactively refresh the access token before it expires; fall back to a fresh login.
  setInterval(() => {
    keycloak?.updateToken(70).catch(() => keycloak?.login());
  }, 60_000);

  document.addEventListener('visibilitychange', renewWhenVisible);
}

/** Current access token (undefined when auth is disabled or not yet initialised). */
export function getToken(): string | undefined {
  return keycloak?.token;
}

export function getUsername(): string | undefined {
  return keycloak?.tokenParsed?.preferred_username as string | undefined;
}

/** Where to land after sign-out: the app's own router base ('/' locally, '/insights' when deployed). */
export function logoutRedirectUri(): string {
  const base = import.meta.env.VITE_ROUTER_BASE || '/';
  return window.location.origin + (base.startsWith('/') ? base : '/' + base);
}

export function logout(): void {
  keycloak?.logout({ redirectUri: logoutRedirectUri() });
}
