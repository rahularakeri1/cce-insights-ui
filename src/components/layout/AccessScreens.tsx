import { logout } from '../../auth/keycloak';

/** The signed-in user's token holds no Insights page (no key in `cce_insights_menus`): nothing to show, nothing to retry. */
export function NoAccess() {
  return (
    <div role="status" className="mx-auto mt-16 max-w-md rounded-lg border border-gray-200 bg-white p-6 text-center">
      <h1 className="text-lg font-semibold text-gray-900">No access to CCE Insights</h1>
      <p className="mt-2 text-sm text-gray-600">
        Your role doesn't have any Insights pages yet. Ask an administrator to give it some.
      </p>
      <button
        type="button"
        onClick={() => logout()}
        className="mt-4 rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50"
      >
        Sign out
      </button>
    </div>
  );
}
