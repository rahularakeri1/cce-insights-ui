import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';

// Shared, hoisted so the vi.mock factories below can use them.
const h = vi.hoisted(() => {
  const state = {
    auth: true,
    username: undefined as string | undefined,
    /** The page keys in the current token (the user's `menu-*` roles without the prefix). */
    keys: [] as readonly string[],
    listeners: new Set<() => void>(),
    logout: undefined as unknown as ReturnType<typeof import('vitest').vi.fn>,
  };
  const stubPage = (text: string) => () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const React = require('react');
    return React.createElement('div', null, text);
  };
  return { state, stubPage };
});
const { state } = h;

vi.mock('./auth/keycloak', () => ({
  get authEnabled() {
    return h.state.auth;
  },
  logout: (...a: unknown[]) => (h.state.logout as unknown as (...x: unknown[]) => void)(...a),
  getToken: () => undefined,
  getUsername: () => h.state.username,
  getMenuKeys: () => h.state.keys,
  subscribeToken: (listener: () => void) => {
    h.state.listeners.add(listener);
    return () => h.state.listeners.delete(listener);
  },
  initAuth: async () => {},
}));
vi.mock('./pages/Dashboard', () => ({ default: h.stubPage('Dashboard page') }));
vi.mock('./pages/ComplianceOverview', () => ({ default: h.stubPage('ComplianceOverview page') }));
vi.mock('./pages/ProtocolAnalytics', () => ({ default: h.stubPage('ProtocolAnalytics page') }));
vi.mock('./pages/PatientList', () => ({ default: h.stubPage('PatientList page') }));
vi.mock('./pages/PatientDetail', () => ({ default: h.stubPage('PatientDetail page') }));
vi.mock('./pages/Deviations', () => ({ default: h.stubPage('Deviations page') }));
vi.mock('./pages/EventVolume', () => ({ default: h.stubPage('EventVolume page') }));
vi.mock('./pages/FacilityAnalytics', () => ({ default: h.stubPage('FacilityAnalytics page') }));
vi.mock('./pages/PractitionerAnalytics', () => ({ default: h.stubPage('PractitionerAnalytics page') }));
vi.mock('./pages/IngestionPipeline', () => ({ default: h.stubPage('IngestionPipeline page') }));
vi.mock('./pages/Exports', () => ({ default: h.stubPage('Exports page') }));
vi.mock('./pages/Intelligence', () => ({ default: h.stubPage('Intelligence page') }));
vi.mock('./components/shared/DistrictFilter', () => ({ DistrictFilter: h.stubPage('district-filter') }));
vi.mock('./components/shared/FacilityFilter', () => ({ FacilityFilter: h.stubPage('facility-filter') }));
vi.mock('./components/shared/DateRangeFilter', () => ({ DateRangeFilter: h.stubPage('date-filter') }));

import { App } from './App';

const ALL_KEYS = ['dashboard', 'facilities', 'compliance', 'deviations', 'patients', 'events', 'ingestion'];
const ALL_LABELS = ['Dashboard', 'Facilities', 'Compliance', 'Deviations', 'Patients', 'Events', 'Ingestion'];

/** The signed-in user's token holds these page keys. */
const user = (keys: string[]) => {
  state.keys = keys;
};
/** Keycloak renewed the token and the new one holds these keys. */
const tokenRenewed = (keys: string[]) =>
  act(() => {
    state.keys = keys;
    for (const listener of [...state.listeners]) listener();
  });

function Where() {
  return <div data-testid="where">{useLocation().pathname}</div>;
}
function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
      <Where />
    </MemoryRouter>,
  );
}
const nav = () => screen.getByRole('navigation', { name: 'Main' });
const links = () => within(nav()).queryAllByRole('link').map((a) => a.textContent);
const where = () => screen.getByTestId('where').textContent;

beforeEach(() => {
  state.username = undefined;
  state.auth = true;
  state.logout = vi.fn();
  state.listeners.clear();
  user([]);
});

describe('App — sidebar from the token\'s menu roles', () => {
  it('SUPER_ADMIN (all seven keys) sees them all, in the fixed order, and the page', async () => {
    user([...ALL_KEYS].reverse());
    renderAt('/');
    expect(links()).toEqual(ALL_LABELS);
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
    expect(screen.getByText('district-filter')).toBeInTheDocument();
  });

  it('FACILITY_ADMIN (dashboard, facilities) sees only those two', async () => {
    user(['facilities', 'dashboard']);
    renderAt('/');
    expect(links()).toEqual(['Dashboard', 'Facilities']);
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
  });

  it('labels, paths and icons come from the fixed list in code', () => {
    user(['events', 'dashboard']);
    renderAt('/');
    const items = within(nav()).getAllByRole('link');
    expect(items.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Dashboard', '/'],
      ['Events', '/events'],
    ]);
    expect(items.every((a) => a.querySelector('svg') !== null)).toBe(true);
  });

  it('typing a page the user has no menu for redirects to their first allowed page', async () => {
    user(['dashboard']);
    renderAt('/events');
    expect(where()).toBe('/');
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
    expect(screen.queryByText('EventVolume page')).not.toBeInTheDocument();
  });

  it('an unknown address (e.g. /insights locally) goes to the first allowed page, not a blank screen', async () => {
    user(['dashboard', 'facilities']);
    renderAt('/insights');
    expect(where()).toBe('/');
    expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
  });

  it('a user without Dashboard who opens the root lands on their first menu', async () => {
    user(['ingestion', 'events']);
    renderAt('/');
    expect(where()).toBe('/events');
    expect(await screen.findByText('EventVolume page')).toBeInTheDocument();
  });

  it('Patients does not unlock Compliance, and Compliance does not unlock Patients', async () => {
    user(['patients']);
    const first = renderAt('/compliance');
    expect(where()).toBe('/compliance/patients');
    first.unmount();

    user(['compliance']);
    renderAt('/compliance/patients/p-1');
    expect(where()).toBe('/compliance');
  });

  it('a detail page follows its parent menu', async () => {
    user(['compliance']);
    renderAt('/compliance/protocols/abc');
    expect(where()).toBe('/compliance/protocols/abc');
    expect(await screen.findByText('ProtocolAnalytics page')).toBeInTheDocument();
  });

  it('pages with no menu entry stay open to a user with a single menu', async () => {
    user(['dashboard']);
    for (const [path, text] of [
      ['/practitioners', 'PractitionerAnalytics page'],
      ['/intelligence', 'Intelligence page'],
      ['/exports', 'Exports page'],
    ] as const) {
      const r = renderAt(path);
      expect(where()).toBe(path);
      expect(await screen.findByText(text)).toBeInTheDocument();
      r.unmount();
    }
  });

  it('a key this app has no page for is not shown and never becomes the redirect target', async () => {
    user(['brand-new', 'events']);
    renderAt('/');
    expect(links()).toEqual(['Events']);
    expect(where()).toBe('/events');
  });

  describe('when the token is renewed', () => {
    it('a menu added to the role appears without a reload', () => {
      user(['dashboard']);
      renderAt('/');
      expect(links()).toEqual(['Dashboard']);

      tokenRenewed(['dashboard', 'events']);
      expect(links()).toEqual(['Dashboard', 'Events']);
    });

    it('a menu removed from the role disappears, and the user is moved off that page', async () => {
      user(['dashboard', 'events']);
      renderAt('/events');
      expect(await screen.findByText('EventVolume page')).toBeInTheDocument();

      tokenRenewed(['dashboard']);
      expect(links()).toEqual(['Dashboard']);
      expect(where()).toBe('/');
      expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
    });

    it('losing every menu shows "No access"; getting one back shows the page again', async () => {
      user(['dashboard']);
      renderAt('/');
      tokenRenewed([]);
      expect(screen.getByRole('heading', { name: /No access to CCE Insights/ })).toBeInTheDocument();
      expect(links()).toEqual([]);

      tokenRenewed(['dashboard']);
      expect(screen.queryByRole('heading', { name: /No access to CCE Insights/ })).not.toBeInTheDocument();
      expect(await screen.findByText('Dashboard page')).toBeInTheDocument();
    });

    it('stops listening once the app is gone', () => {
      user(['dashboard']);
      const r = renderAt('/');
      expect(state.listeners.size).toBeGreaterThan(0);
      r.unmount();
      expect(state.listeners.size).toBe(0);
    });
  });

  describe('who is signed in', () => {
    it('shows the username beside Sign out, on a normal page', () => {
      state.username = 'qwerty';
      user(['dashboard']);
      renderAt('/');
      expect(screen.getByText('qwerty')).toBeInTheDocument();
      expect(screen.getByText(/Signed in as/)).toBeInTheDocument();
    });

    it('still shows it when the user has no menus, so it is clear which account has no access', () => {
      state.username = 'qwerty';
      user([]);
      renderAt('/');
      expect(screen.getByText('qwerty')).toBeInTheDocument();
    });

    it('shows nothing when the token has no username', () => {
      state.username = undefined;
      user(['dashboard']);
      renderAt('/');
      expect(screen.queryByText(/Signed in as/)).not.toBeInTheDocument();
    });

    it('shows nothing when sign-in is off (local demo), whatever a leftover token says', () => {
      state.auth = false;
      state.username = 'qwerty';
      renderAt('/');
      expect(screen.queryByText(/Signed in as/)).not.toBeInTheDocument();
    });
  });

  describe('when there is nothing to show', () => {
    it('a token with no menu key gets "No access" with Sign out, no entries and no data page or filters', async () => {
      user([]);
      renderAt('/');
      expect(screen.getByRole('heading', { name: /No access to CCE Insights/ })).toBeInTheDocument();
      expect(links()).toEqual([]);
      expect(screen.queryByText('Dashboard page')).not.toBeInTheDocument();
      expect(screen.queryByText('district-filter')).not.toBeInTheDocument();

      const inScreen = within(screen.getByRole('status')).getByRole('button', { name: 'Sign out' });
      fireEvent.click(inScreen);
      expect(state.logout).toHaveBeenCalled();
    });

    it('only keys this app has no page for (e.g. the admin console\'s) also means no access', async () => {
      user(['admin-users', 'admin-roles']);
      renderAt('/');
      expect(screen.getByRole('heading', { name: /No access to CCE Insights/ })).toBeInTheDocument();
    });

    it('there is no loading or error state: nothing is fetched', () => {
      user(['dashboard']);
      renderAt('/');
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
    });
  });

  describe('auth off (local demo): unchanged', () => {
    it('shows all seven links and every page, ignoring any menu keys', async () => {
      state.auth = false;
      user(['dashboard']); // would restrict the user if auth were on
      renderAt('/events');
      expect(links()).toEqual(ALL_LABELS);
      expect(where()).toBe('/events');
      expect(await screen.findByText('EventVolume page')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
    });
  });

  it('shows Sign out in the header whenever auth is on', async () => {
    user(ALL_KEYS);
    renderAt('/');
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });
});
