import { useEffect, useRef, useState } from "react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import type { GeminiKeyVerification } from "@shared/types";
import { Button } from "@renderer/ui/button";
import styles from "./settings.module.css";

/** The four narrow questions the renderer may ask about one stored key; the key itself never crosses back. */
export interface ApiKeyApi {
  hasKey(): Promise<boolean>;
  setKey(apiKey: string): Promise<void>;
  clearKey(): Promise<void>;
  verifyKey(): Promise<GeminiKeyVerification>;
}

export interface ApiKeyRowProps {
  /** Names the row (`api-key-row-<id>`), since two rows share every button label. */
  id: "gemini" | "openai" | "anthropic";
  api: ApiKeyApi;
  titleKey: MessageKey;
  hintKey: MessageKey;
  /** Scrolled into view and focused once, when a link from another screen named this row. */
  focus?: boolean;
  /** Told after Save or Remove lands, so a screen gated on a stored key (the setup wizard) re-reads it. */
  onKeyChange?: (hasKey: boolean) => void;
  /**
   * Cloud answers are "Coming soon" (ADR-0068): the row says so, offers no
   * way to paste or test a key (a test is a real provider call), and keeps
   * Remove for a key saved before, so nobody is stuck with one.
   */
  comingSoon?: boolean;
}

/**
 * One provider's API key: paste and save it, or test and remove a stored one.
 * The verdict of one real call is stated where the key was pasted, because a
 * key can be well-formed and still refused; the provider's own message is
 * shown verbatim on failure. Gemini, OpenAI (ADR-0030) and Anthropic
 * (ADR-0031) each get one.
 */
export function ApiKeyRow({
  id,
  api,
  titleKey,
  hintKey,
  focus = false,
  onKeyChange,
  comingSoon = false,
}: ApiKeyRowProps) {
  const t = useTranslations();
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [draft, setDraft] = useState("");
  /** `"testing"` while the one real call is in flight; the verdict after; `null` until Test is pressed or the key changes. */
  const [verification, setVerification] = useState<"testing" | GeminiKeyVerification | null>(null);
  const revision = useRef(0);
  const rowRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void api.hasKey().then(setHasKey);
  }, [api]);

  useEffect(() => {
    if (!focus || hasKey === null) return;
    rowRef.current?.scrollIntoView({ block: "center" });
    inputRef.current?.focus();
  }, [focus, hasKey]);

  const save = async (): Promise<void> => {
    if (draft.trim().length === 0) return;
    await api.setKey(draft.trim());
    revision.current += 1;
    setDraft("");
    setHasKey(true);
    setVerification(null);
    onKeyChange?.(true);
  };

  const clear = async (): Promise<void> => {
    await api.clearKey();
    revision.current += 1;
    setHasKey(false);
    setVerification(null);
    onKeyChange?.(false);
  };

  const test = async (): Promise<void> => {
    setVerification("testing");
    const current = ++revision.current;
    try {
      const result = await api.verifyKey();
      if (current === revision.current) setVerification(result);
    } catch (error) {
      if (current === revision.current) {
        setVerification({
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        });
      }
    }
  };

  if (comingSoon) {
    return (
      <div
        className={`${styles.row} ${styles.keyRow}`}
        ref={rowRef}
        data-testid={`api-key-row-${id}`}
        data-coming-soon="true"
      >
        <div>
          <div className={styles.label}>{t(titleKey)}</div>
          <p className={styles.hint}>{t("settings.apiKeyComingSoonHint")}</p>
        </div>
        <div className={styles.keyControls}>
          <span className={styles.accelerator}>{t("common.comingSoon")}</span>
          {hasKey && (
            <Button type="button" variant="secondary" onClick={() => void clear()}>
              {t("settings.geminiApiKeyClear")}
            </Button>
          )}
        </div>
      </div>
    );
  }

  // The button and status words are provider-neutral, so both rows share the
  // strings that were first written for the Gemini row.
  return (
    <div
      className={`${styles.row} ${styles.keyRow}`}
      ref={rowRef}
      data-testid={`api-key-row-${id}`}
    >
      <div>
        <div className={styles.label}>{t(titleKey)}</div>
        <p className={styles.hint}>{t(hintKey)}</p>
        {verification === "testing" ? (
          <p className={styles.hint} role="status">
            {t("settings.geminiApiKeyTesting")}
          </p>
        ) : verification?.ok ? (
          <>
            <p className={styles.verifyOk} role="status">
              {t("settings.geminiApiKeyWorks", { model: verification.model })}
            </p>
            {/* A failing fallback does not fail the key: it is used only when the main model fails. */}
            {verification.warnings?.map((warning) => (
              <p
                key={warning.model}
                className={styles.hint}
                role="status"
                aria-description={warning.message}
              >
                {t("settings.geminiApiKeyFallbackWarning", { model: warning.model })}
              </p>
            ))}
          </>
        ) : verification ? (
          <p className={styles.verifyError} role="alert">
            {verification.message}
          </p>
        ) : null}
      </div>
      <div className={styles.keyControls}>
        <span className={styles.accelerator}>
          {hasKey === null
            ? "…"
            : hasKey
              ? t("settings.geminiApiKeySet")
              : t("settings.geminiApiKeyNotSet")}
        </span>
        {hasKey ? (
          <>
            <Button
              type="button"
              variant="secondary"
              disabled={verification === "testing"}
              onClick={() => void test()}
            >
              {t("settings.geminiApiKeyTest")}
            </Button>
            <Button type="button" variant="secondary" onClick={() => void clear()}>
              {t("settings.geminiApiKeyClear")}
            </Button>
          </>
        ) : (
          <>
            <input
              ref={inputRef}
              type="password"
              className={styles.keyInput}
              autoComplete="off"
              spellCheck={false}
              value={draft}
              placeholder={t("settings.geminiApiKeyPlaceholder")}
              aria-label={t(titleKey)}
              onChange={(event) => setDraft(event.target.value)}
            />
            <Button
              type="button"
              variant="secondary"
              disabled={draft.trim().length === 0}
              onClick={() => void save()}
            >
              {t("settings.geminiApiKeySave")}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
