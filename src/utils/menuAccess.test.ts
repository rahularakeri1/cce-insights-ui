import { describe, expect, it } from 'vitest';
import { GOVERNED_PATHS, INSIGHTS_MENUS, governingPath, isAllowed, menusForKeys } from './menuAccess';
import { isKnownIcon } from './menuIcons';

describe('INSIGHTS_MENUS — the fixed page list', () => {
  it('holds the seven Insights pages, in sidebar order, with their keys and paths', () => {
    expect(INSIGHTS_MENUS.map((m) => [m.key, m.label, m.path])).toEqual([
      ['dashboard', 'Dashboard', '/'],
      ['facilities', 'Facilities', '/facilities'],
      ['compliance', 'Compliance', '/compliance'],
      ['deviations', 'Deviations', '/deviations'],
      ['patients', 'Patients', '/compliance/patients'],
      ['events', 'Events', '/events'],
      ['ingestion', 'Ingestion', '/ingestion'],
    ]);
  });

  it('keys and paths are unique, and every icon can be drawn', () => {
    expect(new Set(INSIGHTS_MENUS.map((m) => m.key)).size).toBe(INSIGHTS_MENUS.length);
    expect(new Set(INSIGHTS_MENUS.map((m) => m.path)).size).toBe(INSIGHTS_MENUS.length);
    for (const m of INSIGHTS_MENUS) expect(isKnownIcon(m.icon), m.icon).toBe(true);
  });

  it('the governed paths are exactly the pages\' paths', () => {
    expect(GOVERNED_PATHS).toEqual(INSIGHTS_MENUS.map((m) => m.path));
  });
});

describe('menusForKeys — which pages a token\'s keys give', () => {
  const labels = (keys: string[]) => menusForKeys(keys).map((m) => m.label);

  it('gives the pages in the fixed order, whatever order the token lists them in', () => {
    expect(labels(['ingestion', 'dashboard', 'events'])).toEqual(['Dashboard', 'Events', 'Ingestion']);
  });

  it('gives all seven for all seven keys', () => {
    expect(labels(['patients', 'ingestion', 'events', 'deviations', 'compliance', 'facilities', 'dashboard'])).toEqual([
      'Dashboard', 'Facilities', 'Compliance', 'Deviations', 'Patients', 'Events', 'Ingestion',
    ]);
  });

  it('ignores keys this app has no page for (e.g. the admin console\'s), and duplicates', () => {
    expect(labels(['admin-users', 'brand-new', 'facilities', 'facilities'])).toEqual(['Facilities']);
  });

  it('is case-sensitive: a key must match exactly', () => {
    expect(labels(['Dashboard', 'DASHBOARD'])).toEqual([]);
  });

  it('no keys, or only unknown ones, gives no pages', () => {
    expect(menusForKeys([])).toEqual([]);
    expect(menusForKeys(['admin-protocols'])).toEqual([]);
  });
});

describe('governingPath — which sidebar menu a page belongs to', () => {
  it('maps each sidebar page to itself', () => {
    for (const p of GOVERNED_PATHS) expect(governingPath(p)).toBe(p);
  });

  it('"/" governs only the exact root, not every page', () => {
    expect(governingPath('/')).toBe('/');
    expect(governingPath('/practitioners')).toBeNull();
    expect(governingPath('/exports')).toBeNull();
  });

  it('a detail page belongs to its parent menu', () => {
    expect(governingPath('/compliance/protocols/abc-123')).toBe('/compliance');
  });

  it('the LONGEST sidebar path wins: patients are Patients, not Compliance', () => {
    expect(governingPath('/compliance/patients')).toBe('/compliance/patients');
    expect(governingPath('/compliance/patients/p-42')).toBe('/compliance/patients');
    expect(governingPath('/compliance')).toBe('/compliance');
  });

  it('does not match on a partial segment', () => {
    expect(governingPath('/eventsfoo')).toBeNull();
    expect(governingPath('/facilitiesX/1')).toBeNull();
    expect(governingPath('/compliance-extra')).toBeNull();
  });

  it('ignores a trailing slash', () => {
    expect(governingPath('/events/')).toBe('/events');
    expect(governingPath('/compliance/patients/')).toBe('/compliance/patients');
  });

  it('pages with no menu entry are ungoverned', () => {
    for (const p of ['/practitioners', '/intelligence', '/exports', '/nowhere']) expect(governingPath(p)).toBeNull();
  });
});

describe('isAllowed', () => {
  const facilityAdmin = ['/'];
  const patientsOnly = ['/compliance/patients'];
  const complianceOnly = ['/compliance'];

  it('lets a user open the pages of the menus they hold', () => {
    expect(isAllowed('/', facilityAdmin)).toBe(true);
    expect(isAllowed('/compliance/patients/p-1', patientsOnly)).toBe(true);
    expect(isAllowed('/compliance/protocols/x', complianceOnly)).toBe(true);
  });

  it('refuses a page whose menu the user lacks', () => {
    expect(isAllowed('/events', facilityAdmin)).toBe(false);
    expect(isAllowed('/facilities', facilityAdmin)).toBe(false);
  });

  it('Compliance does not unlock Patients, and Patients does not unlock Compliance', () => {
    expect(isAllowed('/compliance/patients', complianceOnly)).toBe(false);
    expect(isAllowed('/compliance/patients/p-1', complianceOnly)).toBe(false);
    expect(isAllowed('/compliance', patientsOnly)).toBe(false);
    expect(isAllowed('/compliance/protocols/x', patientsOnly)).toBe(false);
  });

  it('a user without Dashboard cannot open the root', () => {
    expect(isAllowed('/', ['/events'])).toBe(false);
  });

  it('pages with no menu entry stay open to everyone, even a user with one menu', () => {
    for (const p of ['/practitioners', '/intelligence', '/exports']) expect(isAllowed(p, facilityAdmin)).toBe(true);
  });

  it('a user with no menus can open only the ungoverned pages', () => {
    expect(isAllowed('/', [])).toBe(false);
    expect(isAllowed('/exports', [])).toBe(true);
  });
});
