/// <reference types="vite/client" />

// Build-time settings this app reads by name. Vite's own types already accept any VITE_* key; the ones listed here
// get a documented type.
interface ImportMetaEnv {
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
