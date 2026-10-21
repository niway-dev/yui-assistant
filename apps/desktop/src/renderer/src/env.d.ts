/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** `on` turns cloud answers back on in a development build (ADR-0068). */
  readonly VITE_YUI_CLOUD_ANSWERS?: string;
}
