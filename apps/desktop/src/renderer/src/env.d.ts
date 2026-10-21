/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Dev-only tier status override, for example `cloud:available,byok:disabled`. */
  readonly VITE_YUI_ANSWER_TIERS?: string;
}
