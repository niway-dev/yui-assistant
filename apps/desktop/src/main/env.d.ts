/**
 * Build-time variables electron-vite exposes to the main process (only the
 * `MAIN_VITE_` prefix; see `.env.example`).
 */
interface ImportMetaEnv {
  /** The web origin the account adapter talks to; unset means the development default, or none when packaged. */
  readonly MAIN_VITE_WEB_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
