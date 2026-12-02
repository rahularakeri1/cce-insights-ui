import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import type { KeycloakTokenParsed } from 'keycloak-js';

// Only keycloak-js is stood in for: the real auth module and the real hook are used, so this checks the whole path
// from a renewed token to a re-rendered menu list.
const kc = vi.hoisted(() => ({
  last: undefined as undefined | { tokenParsed?: unknown; onAuthRefreshSuccess?: () => void },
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
    constructor() {
      kc.last = this;
    }
  },
}));

const menuRoles = (...keys: string[]): KeycloakTokenParsed => ({
  resource_access: { 'cce-insights-ui': { roles: keys.map((k) => `menu-${k}`) } },
});

async function signedInHook(token: KeycloakTokenParsed) {
  vi.stubEnv('VITE_AUTH_ENABLED', 'true');
  vi.stubEnv('VITE_MENU_ROLES_CLIENT', '');
  vi.resetModules();
  kc.signInToken = token;
  const { initAuth } = await import('../auth/keycloak');
  await initAuth();
  const { useMenuAccess } = await import('./useMenuAccess');
  let renders = 0;
  const hook = renderHook(() => {
    renders++;
    return useMenuAccess();
  });
  const renewed = (next: KeycloakTokenParsed) =>
    act(() => {
      kc.last!.tokenParsed = next;
      kc.last!.onAuthRefreshSuccess?.();
    });
  const labels = () => {
    const access = hook.result.current;
    return access.mode === 'ready' ? access.items.map((i) => i.label) : access.mode;
  };
  return { hook, renewed, labels, renders: () => renders };
}

describe('useMenuAccess — follows the login token', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('draws the token\'s pages in the fixed order, first page as the landing page', async () => {
    const { hook, labels } = await signedInHook(menuRoles('events', 'facilities'));
    expect(labels()).toEqual(['Facilities', 'Events']);
    expect(hook.result.current).toMatchObject({ allowed: ['/facilities', '/events'], first: '/facilities' });
  });

  it('re-renders with the new pages when the token is renewed', async () => {
    const { renewed, labels } = await signedInHook(menuRoles('dashboard'));
    expect(labels()).toEqual(['Dashboard']);

    renewed(menuRoles('dashboard', 'ingestion'));
    expect(labels()).toEqual(['Dashboard', 'Ingestion']);

    renewed(menuRoles());
    expect(labels()).toBe('none');
  });

  it('a renewal that changes no page does not re-render', async () => {
    const { renewed, renders } = await signedInHook(menuRoles('dashboard', 'events'));
    const before = renders();
    renewed(menuRoles('events', 'dashboard'));
    expect(renders()).toBe(before);
  });

  it('with sign-in off every page is open, whatever is in the token', async () => {
    vi.stubEnv('VITE_AUTH_ENABLED', 'false');
    vi.resetModules();
    const { useMenuAccess } = await import('./useMenuAccess');
    expect(renderHook(() => useMenuAccess()).result.current).toEqual({ mode: 'open' });
  });
});
