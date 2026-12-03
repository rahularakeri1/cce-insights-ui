import { Link, NavLink } from 'react-router-dom';
import mohLogo from '../../assets/rwanda-moh-logo-full.png';
import { MenuIcon } from '../../utils/menuIcons';
import { INSIGHTS_MENUS, type InsightsMenu } from '../../utils/menuAccess';

export interface SidebarItem {
  to: string;
  label: string;
  /** A Heroicons outline name (e.g. 'ChartBarIcon'); none or unknown draws a blank of the same size. */
  icon?: string | null;
}

export const toSidebarItem = ({ path, label, icon }: InsightsMenu): SidebarItem => ({ to: path, label, icon });

/** All seven pages of the fixed list, in order: what the sidebar shows when there is no login (local demo). */
export const STATIC_NAV_ITEMS: SidebarItem[] = INSIGHTS_MENUS.map(toSidebarItem);

interface SidebarProps {
  /** The entries to show. Defaults to the fixed list, so it is unchanged wherever no menus are passed. */
  items?: SidebarItem[];
}

export function Sidebar({ items = STATIC_NAV_ITEMS }: SidebarProps = {}) {
  return (
    <aside className="fixed inset-y-0 left-0 z-30 flex w-56 flex-col border-r border-gray-200 bg-white">
      <Link
        to="/"
        className="flex h-[72px] items-center gap-2 border-b border-gray-100 px-4 transition-colors hover:bg-gray-50"
        aria-label="CCE Insights home"
      >
        <img src={mohLogo} alt="Republic of Rwanda — Ministry of Health" className="h-8 w-8 object-contain" />
        <div className="flex flex-col leading-tight">
          <span className="text-sm font-bold text-[#1d5fae]">CCE Insights</span>
          <span className="text-[11px] text-gray-500">MOH Digital Health</span>
        </div>
      </Link>

      <nav className="flex-1 overflow-y-auto px-2 py-3" aria-label="Main">
        <ul className="space-y-0.5">
          {items.map(({ to, label, icon }) => (
            <li key={to}>
              <NavLink
                to={to}
                end={to === '/' || to === '/compliance'}
                className={({ isActive }) =>
                  `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-blue-50 text-blue-700'
                      : 'text-gray-600 hover:bg-gray-50 hover:text-gray-900'
                  }`
                }
              >
                <MenuIcon name={icon} unknown="blank" className="h-[18px] w-[18px]" />
                {label}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </aside>
  );
}
