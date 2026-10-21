/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** `on` turns cloud answers back on in a development build (ADR-0068). */
  readonly VITE_YUI_CLOUD_ANSWERS?: string;
  /** Dev-only tier status override, for example `cloud:available,byok:disabled`. */
  readonly VITE_YUI_ANSWER_TIERS?: string;
}
