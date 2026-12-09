import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { KeycloakTokenParsed } from 'keycloak-js';
import { logoutRedirectUri, menuKeysFromToken } from './keycloak';

// A stand-in for keycloak-js: records each instance so a test can play Keycloak (sign-in, renewal).
interface FakeKeycloak {
  config: { url: string; realm: string; clientId: string };
  token?: string;
  tokenParsed?: KeycloakTokenParsed;
  onAuthSuccess?: () => void;
  onAuthRefreshSuccess?: () => void;
  init: ReturnType<typeof vi.fn>;
  updateToken: ReturnType<typeof vi.fn>;
  login: ReturnType<typeof vi.fn>;
  logout: ReturnType<typeof vi.fn>;
}
const kc = vi.hoisted(() => ({
  instances: [] as unknown[],
  /** What the next sign-in's access token holds. */
  signInToken: undefined as unknown,
}));
vi.mock('keycloak-js', () => ({
  default: class {
    token?: string;
    tokenParsed?: unknown;
    onAuthSuccess?: () => void;
    onAuthRefreshSuccess?: () => void;
    init = vi.fn(async () => {
      this.token = 'access-token';
      this.tokenParsed = kc.signInToken;
      this.onAuthSuccess?.();
      return true;
    });
    updateToken = vi.fn(async () => true);
    login = vi.fn(async () => {});
    logout = vi.fn();
    constructor(public config: unknown) {
      kc.instances.push(this);
    }
  },
}));

const tokenWith = (insightsMenus: string[] | undefined, adminMenus: string[] = ['admin-users']): KeycloakTokenParsed => ({
  preferred_username: 'qwerty',
  realm_access: { roles: ['FACILITY_ADMIN', 'events'] },
  resource_access: { 'cce-insights-ui': { roles: ['menu-ingestion'] } },
  cce_admin_menus: adminMenus,
  ...(insightsMenus === undefined ? {} : { cce_insights_menus: insightsMenus }),
});

describe('logoutRedirectUri', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is the site root when the router base is "/" (local)', () => {
    vi.stubEnv('VITE_ROUTER_BASE', '/');
    expect(logoutRedirectUri()).toBe(window.location.origin + '/');
  });

  it('defaults to the site root when no router base is set', () => {
    vi.stubEnv('VITE_ROUTER_BASE', '');
    expect(logoutRedirectUri()).toBe(window.location.origin + '/');
  });

  it('keeps /insights when deployed under that base', () => {
    vi.stubEnv('VITE_ROUTER_BASE', '/insights');
    expect(logoutRedirectUri()).toBe(window.location.origin + '/insights');
  });
});

describe('menuKeysFromToken — the menu keys in an access token', () => {
  it('takes the values of cce_insights_menus and nothing else (not the admin claim, not roles)', () => {
    expect(menuKeysFromToken(tokenWith(['dashboard', 'facilities']))).toEqual(['dashboard', 'facilities']);
  });

  it('reads a single string as one key', () => {
    expect(menuKeysFromToken({ cce_insights_menus: 'events' })).toEqual(['events']);
  });

  it('gives an empty list for no token or no claim', () => {
    expect(menuKeysFromToken(undefined)).toEqual([]);
    expect(menuKeysFromToken({})).toEqual([]);
    expect(menuKeysFromToken(tokenWith(undefined))).toEqual([]);
    expect(menuKeysFromToken({ cce_insights_menus: null })).toEqual([]);
  });

  it('ignores empty strings and anything that is not a string', () => {
    expect(menuKeysFromToken({ cce_insights_menus: ['', 42, null, 'ingestion'] })).toEqual(['ingestion']);
  });
});

describe('with sign-in on (keycloak-js stood in for)', () => {
  let visibility: DocumentVisibilityState = 'visible';
  const addListener = vi.spyOn(document, 'addEventListener');

  /** A fresh copy of the module (its settings are read at load), signed in with `token`. */
  async function signIn(token: KeycloakTokenParsed, env: Record<string, string> = {}) {
    vi.stubEnv('VITE_AUTH_ENABLED', 'true');
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    vi.resetModules();
    kc.signInToken = token;
    const auth = await import('./keycloak');
    const listener = vi.fn();
    auth.subscribeToken(listener);
    await auth.initAuth();
    const keycloak = kc.instances[kc.instances.length - 1] as FakeKeycloak;
    /** Keycloak renewed the token; the new one holds `next`. */
    const renewed = (next: KeycloakTokenParsed) => {
      keycloak.tokenParsed = next;
      keycloak.onAuthRefreshSuccess?.();
    };
    return { auth, keycloak, listener, renewed };
  }

  const tabBecomes = (state: DocumentVisibilityState) => {
    visibility = state;
    document.dispatchEvent(new Event('visibilitychange'));
  };

  beforeEach(() => {
    vi.useFakeTimers();
    visibility = 'visible';
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
    addListener.mockClear();
  });

  afterEach(() => {
    // Each test loads its own copy of the module: drop the copy's tab listener so tests stay independent.
    for (const [type, listener] of addListener.mock.calls) {
      if (type === 'visibilitychange') document.removeEventListener(type, listener as EventListener);
    }
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it('logs in through VITE_KEYCLOAK_CLIENT_ID and reads the menu claim, whatever client the login used', async () => {
    const { auth, keycloak } = await signIn(tokenWith(['events', 'ingestion']), {
      VITE_KEYCLOAK_CLIENT_ID: 'cce-insights-ui-menus',
    });
    expect(keycloak.config.clientId).toBe('cce-insights-ui-menus');
    expect(auth.getMenuKeys()).toEqual(['events', 'ingestion']);
  });

  it('with sign-in off there is no Keycloak and no menu keys', async () => {
    vi.stubEnv('VITE_AUTH_ENABLED', 'false');
    vi.resetModules();
    const before = kc.instances.length;
    const auth = await import('./keycloak');
    await auth.initAuth();
    expect(kc.instances.length).toBe(before);
    expect(auth.getMenuKeys()).toEqual([]);
  });

  it('tells subscribers after sign-in and after every renewal, until they unsubscribe', async () => {
    const { auth, listener, renewed } = await signIn(tokenWith(['dashboard']));
    expect(listener).toHaveBeenCalledTimes(1); // the sign-in

    renewed(tokenWith(['dashboard', 'events']));
    expect(listener).toHaveBeenCalledTimes(2);
    expect(auth.getMenuKeys()).toEqual(['dashboard', 'events']);

    const other = vi.fn();
    const unsubscribe = auth.subscribeToken(other);
    unsubscribe();
    renewed(tokenWith([]));
    expect(other).not.toHaveBeenCalled();
    expect(auth.getMenuKeys()).toEqual([]);
  });

  it('getMenuKeys gives the same array until the keys really change (no needless re-render)', async () => {
    const { auth, renewed } = await signIn(tokenWith(['dashboard', 'events']));
    const first = auth.getMenuKeys();
    expect(auth.getMenuKeys()).toBe(first);

    renewed(tokenWith(['events', 'dashboard'], ['admin-roles']));
    expect(auth.getMenuKeys()).toBe(first);

    renewed(tokenWith(['events']));
    expect(auth.getMenuKeys()).not.toBe(first);
    expect(auth.getMenuKeys()).toEqual(['events']);
  });

  it('still renews every 60 s when the token has under 70 s left', async () => {
    const { keycloak } = await signIn(tokenWith([]));
    expect(keycloak.updateToken).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(keycloak.updateToken).toHaveBeenCalledTimes(1);
    expect(keycloak.updateToken).toHaveBeenCalledWith(70);
  });

  it('forces a renewal when the tab becomes visible again, at most once per 30 s', async () => {
    const { keycloak } = await signIn(tokenWith([]));

    tabBecomes('hidden');
    expect(keycloak.updateToken).not.toHaveBeenCalled();

    tabBecomes('visible');
    expect(keycloak.updateToken).toHaveBeenCalledTimes(1);
    expect(keycloak.updateToken).toHaveBeenLastCalledWith(-1);

    vi.setSystemTime(Date.now() + 29_000);
    tabBecomes('hidden');
    tabBecomes('visible');
    expect(keycloak.updateToken).toHaveBeenCalledTimes(1); // too soon

    vi.setSystemTime(Date.now() + 1_000);
    tabBecomes('visible');
    expect(keycloak.updateToken).toHaveBeenCalledTimes(2);
    expect(keycloak.updateToken).toHaveBeenLastCalledWith(-1);
  });

  it('a failed renewal on focus falls back to a fresh login', async () => {
    const { keycloak } = await signIn(tokenWith([]));
    keycloak.updateToken.mockRejectedValueOnce(new Error('refresh token expired'));

    tabBecomes('visible');
    await vi.waitFor(() => expect(keycloak.login).toHaveBeenCalledTimes(1));
  });
});
