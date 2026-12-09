import { useSyncExternalStore } from 'react';
import { authEnabled, getMenuKeys, subscribeToken } from '../auth/keycloak';
import { toSidebarItem, type SidebarItem } from '../components/layout/Sidebar';
import { menusForKeys } from '../utils/menuAccess';

/**
 * What the shell should do about the signed-in user's menus. The menus come from the login token (the claim
 * `cce_insights_menus`, see `getMenuKeys`), drawn from the fixed page list in `utils/menuAccess.ts` — no call to any
 * service, so there is nothing to wait for and nothing that can fail:
 *  - open:  auth is off (local demo) — every page
 *  - none:  the token holds no page this app has — "No access"
 *  - ready: draw `items`, let the user open only `allowed` paths, send anything else to `first`
 * Re-evaluated whenever the token is renewed, so a role's menu change shows without a reload.
 */
export type MenuAccess =
  | { mode: 'open' }
  | { mode: 'none' }
  | { mode: 'ready'; items: SidebarItem[]; allowed: string[]; first: string };

export function useMenuAccess(): MenuAccess {
  const keys = useSyncExternalStore(subscribeToken, getMenuKeys);
  if (!authEnabled) return { mode: 'open' };

  const menus = menusForKeys(keys);
  if (menus.length === 0) return { mode: 'none' };
  return {
    mode: 'ready',
    items: menus.map(toSidebarItem),
    allowed: menus.map((m) => m.path),
    first: menus[0].path,
  };
}
