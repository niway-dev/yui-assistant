/**
 * Build-time variables electron-vite exposes to the main process (`MAIN_VITE_`
 * for main alone, `VITE_` for main and the renderer; see `.env.example`).
 */
interface ImportMetaEnv {
  readonly DEV: boolean;
  /** `on` turns cloud answers back on in a development build (ADR-0068). */
  readonly VITE_YUI_CLOUD_ANSWERS?: string;
  /** Dev-only tier status override, for example `cloud:available,byok:disabled`. */
  readonly VITE_YUI_ANSWER_TIERS?: string;
  /** The web origin the account adapter talks to; unset means the development default, or none when packaged. */
  readonly MAIN_VITE_WEB_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
