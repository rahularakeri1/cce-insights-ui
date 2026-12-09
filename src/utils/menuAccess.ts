/**
 * The Insights pages a user may be given, and which page governs which address, for the role-aware sidebar.
 *
 * Keycloak decides WHICH pages a user may see: a console role holds its menu keys (role attribute `cce_menus`), and the
 * token carries the keys of all the user's roles in the claim `cce_insights_menus` (see `auth/keycloak.ts`). This list decides
 * how the pages LOOK: label, path, icon and order are fixed here, in code, and change only with a release.
 * A key in the token that is not in this list is ignored (a page this app doesn't have would be a dead link).
 */
export interface InsightsMenu {
  /** The menu key, as in the token's `cce_insights_menus`. */
  key: string;
  label: string;
  path: string;
  /** A Heroicons outline name drawn by `MenuIcon`. */
  icon: string;
}

/** The Insights pages, in sidebar order (position in this list = position in the sidebar). */
export const INSIGHTS_MENUS: readonly InsightsMenu[] = [
  { key: 'dashboard', label: 'Dashboard', path: '/', icon: 'ChartBarIcon' },
  { key: 'facilities', label: 'Facilities', path: '/facilities', icon: 'BuildingOffice2Icon' },
  { key: 'compliance', label: 'Compliance', path: '/compliance', icon: 'ClipboardDocumentCheckIcon' },
  { key: 'deviations', label: 'Deviations', path: '/deviations', icon: 'ExclamationTriangleIcon' },
  { key: 'patients', label: 'Patients', path: '/compliance/patients', icon: 'ClipboardDocumentCheckIcon' },
  { key: 'events', label: 'Events', path: '/events', icon: 'SignalIcon' },
  { key: 'ingestion', label: 'Ingestion', path: '/ingestion', icon: 'CogIcon' },
];

/** The pages a user holding `keys` may see, in the fixed sidebar order, whatever order the token lists them in. */
export function menusForKeys(keys: readonly string[]): InsightsMenu[] {
  const held = new Set(keys);
  return INSIGHTS_MENUS.filter((m) => held.has(m.key));
}

/**
 * Only the seven sidebar paths are governed. A page belongs to the LONGEST of them that prefixes its path
 * ("/" only matches the exact root), so `/compliance/protocols/:id` belongs to Compliance and
 * `/compliance/patients/:id` to Patients — not to Compliance. A page that no sidebar path prefixes
 * (/practitioners, /intelligence, /exports) has no menu entry and stays open to every signed-in user.
 * This is the soft control (what is shown); the data behind each page is still protected at the gateway.
 */
export const GOVERNED_PATHS: readonly string[] = INSIGHTS_MENUS.map((m) => m.path);

const trim = (p: string) => (p.length > 1 ? p.replace(/\/+$/, '') : p) || '/';

/** The sidebar path whose menu governs `pathname`, or null if no menu governs it (open page). */
export function governingPath(pathname: string): string | null {
  const path = trim(pathname);
  if (path === '/') return '/';
  let best: string | null = null;
  for (const governed of GOVERNED_PATHS) {
    if (governed === '/') continue;
    if ((path === governed || path.startsWith(governed + '/')) && (!best || governed.length > best.length)) {
      best = governed;
    }
  }
  return best;
}

/** May the user (holding menus at `allowedPaths`) open `pathname`? Ungoverned pages are always open. */
export function isAllowed(pathname: string, allowedPaths: readonly string[]): boolean {
  const governing = governingPath(pathname);
  return governing === null || allowedPaths.includes(governing);
}
