/// <reference types="vite/client" />

// Build-time settings this app reads by name. Vite's own types already accept any VITE_* key; the ones listed here
// get a documented type.
interface ImportMetaEnv {
  /** Keycloak client whose `menu-<key>` client roles hold the Insights pages (default `cce-insights-ui`). */
  readonly VITE_MENU_ROLES_CLIENT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
