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

const tokenWith = (resourceAccess: Record<string, string[]>): KeycloakTokenParsed => ({
  preferred_username: 'qwerty',
  realm_access: { roles: ['FACILITY_ADMIN', 'menu-should-not-count'] },
  resource_access: Object.fromEntries(Object.entries(resourceAccess).map(([c, roles]) => [c, { roles }])),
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

describe('menuKeysFromToken — the page keys in an access token', () => {
  it('keeps only the client\'s roles that start with "menu-", without the prefix', () => {
    const token = tokenWith({
      'cce-insights-ui': ['menu-dashboard', 'uma_protection', 'menu-facilities', 'INSIGHTS_READ'],
      'cce-admin-ui': ['menu-admin-users'],
    });
    expect(menuKeysFromToken(token, 'cce-insights-ui')).toEqual(['dashboard', 'facilities']);
  });

  it('reads only the client it is given: other clients\' and realm roles never count', () => {
    const token = tokenWith({ 'cce-insights-ui': ['menu-dashboard'], 'cce-admin-ui': ['menu-admin-users'] });
    expect(menuKeysFromToken(token, 'cce-admin-ui')).toEqual(['admin-users']);
    expect(menuKeysFromToken(token, 'cce-insights-ui-menus')).toEqual([]);
  });

  it('defaults to the cce-insights-ui client', () => {
    expect(menuKeysFromToken(tokenWith({ 'cce-insights-ui': ['menu-events'] }))).toEqual(['events']);
  });

  it('a missing claim gives an empty list, never an error', () => {
    expect(menuKeysFromToken(undefined)).toEqual([]);
    expect(menuKeysFromToken({})).toEqual([]);
    expect(menuKeysFromToken({ resource_access: {} })).toEqual([]);
    expect(menuKeysFromToken({ resource_access: { 'cce-insights-ui': {} as never } })).toEqual([]);
    expect(menuKeysFromToken({ resource_access: { 'cce-insights-ui': { roles: 'menu-dashboard' as never } } })).toEqual([]);
  });

  it('ignores a bare "menu-", a different case and anything that is not a string', () => {
    const token = { resource_access: { 'cce-insights-ui': { roles: ['menu-', 'Menu-dashboard', 'MENU-events', 42, null, 'menu-ingestion'] as never } } };
    expect(menuKeysFromToken(token)).toEqual(['ingestion']);
  });
});

describe('MENU_ROLES_CLIENT', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('is cce-insights-ui unless VITE_MENU_ROLES_CLIENT says otherwise', async () => {
    vi.stubEnv('VITE_MENU_ROLES_CLIENT', '');
    vi.resetModules();
    expect((await import('./keycloak')).MENU_ROLES_CLIENT).toBe('cce-insights-ui');

    vi.stubEnv('VITE_MENU_ROLES_CLIENT', 'cce-insights-ui-menus');
    vi.resetModules();
    expect((await import('./keycloak')).MENU_ROLES_CLIENT).toBe('cce-insights-ui-menus');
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

  it('logs in through VITE_KEYCLOAK_CLIENT_ID but reads the menus of VITE_MENU_ROLES_CLIENT', async () => {
    const { auth, keycloak } = await signIn(
      tokenWith({ 'cce-insights-ui': ['menu-dashboard'], 'cce-insights-ui-menus': ['menu-events', 'menu-ingestion'] }),
      { VITE_KEYCLOAK_CLIENT_ID: 'cce-insights-ui-menus', VITE_MENU_ROLES_CLIENT: 'cce-insights-ui-menus' },
    );
    expect(keycloak.config.clientId).toBe('cce-insights-ui-menus');
    expect(auth.getMenuKeys()).toEqual(['events', 'ingestion']);
  });

  it('by default reads cce-insights-ui\'s menu roles, whatever client the login used', async () => {
    const { auth } = await signIn(tokenWith({ 'cce-insights-ui': ['menu-dashboard', 'menu-facilities'] }), {
      VITE_KEYCLOAK_CLIENT_ID: 'cce-insights-ui-menus',
      VITE_MENU_ROLES_CLIENT: '',
    });
    expect(auth.getMenuKeys()).toEqual(['dashboard', 'facilities']);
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
    const { auth, listener, renewed } = await signIn(tokenWith({ 'cce-insights-ui': ['menu-dashboard'] }));
    expect(listener).toHaveBeenCalledTimes(1); // the sign-in

    renewed(tokenWith({ 'cce-insights-ui': ['menu-dashboard', 'menu-events'] }));
    expect(listener).toHaveBeenCalledTimes(2);
    expect(auth.getMenuKeys()).toEqual(['dashboard', 'events']);

    const other = vi.fn();
    const unsubscribe = auth.subscribeToken(other);
    unsubscribe();
    renewed(tokenWith({ 'cce-insights-ui': [] }));
    expect(other).not.toHaveBeenCalled();
    expect(auth.getMenuKeys()).toEqual([]);
  });

  it('getMenuKeys gives the same array until the keys really change (no needless re-render)', async () => {
    const { auth, renewed } = await signIn(tokenWith({ 'cce-insights-ui': ['menu-dashboard', 'menu-events'] }));
    const first = auth.getMenuKeys();
    expect(auth.getMenuKeys()).toBe(first);

    renewed(tokenWith({ 'cce-insights-ui': ['menu-events', 'menu-dashboard', 'offline_access'] }));
    expect(auth.getMenuKeys()).toBe(first);

    renewed(tokenWith({ 'cce-insights-ui': ['menu-events'] }));
    expect(auth.getMenuKeys()).not.toBe(first);
    expect(auth.getMenuKeys()).toEqual(['events']);
  });

  it('still renews every 60 s when the token has under 70 s left', async () => {
    const { keycloak } = await signIn(tokenWith({}));
    expect(keycloak.updateToken).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(keycloak.updateToken).toHaveBeenCalledTimes(1);
    expect(keycloak.updateToken).toHaveBeenCalledWith(70);
  });

  it('forces a renewal when the tab becomes visible again, at most once per 30 s', async () => {
    const { keycloak } = await signIn(tokenWith({}));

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
    const { keycloak } = await signIn(tokenWith({}));
    keycloak.updateToken.mockRejectedValueOnce(new Error('refresh token expired'));

    tabBecomes('visible');
    await vi.waitFor(() => expect(keycloak.login).toHaveBeenCalledTimes(1));
  });
});
