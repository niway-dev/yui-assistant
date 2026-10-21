import { useEffect, useRef, useState } from "react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import type { GeminiKeyVerification } from "@shared/types";
import { Button } from "@renderer/ui/button";
import styles from "./api-key-row.module.css";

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
        className={styles.panel}
        ref={rowRef}
        data-testid={`api-key-row-${id}`}
        data-coming-soon="true"
      >
        <div className={styles.title}>{t(titleKey)}</div>
        <div className={styles.actions}>
          <span className={styles.badge}>{t("common.comingSoon")}</span>
          <span className={styles.spacer} />
          {hasKey && (
            <Button type="button" variant="secondary" onClick={() => void clear()}>
              {t("settings.geminiApiKeyClear")}
            </Button>
          )}
        </div>
        <p className={styles.note}>{t("settings.apiKeyComingSoonHint")}</p>
      </div>
    );
  }

  // The button and status words are provider-neutral, so all three rows share
  // the strings that were first written for the Gemini row.
  const badge: { state: "set" | "none" | "testing" | "works" | "loading"; text: string } =
    verification === "testing"
      ? { state: "testing", text: t("settings.geminiApiKeyTesting") }
      : verification?.ok
        ? { state: "works", text: t("settings.geminiApiKeyWorks", { model: verification.model }) }
        : hasKey === null
          ? { state: "loading", text: "…" }
          : hasKey
            ? { state: "set", text: t("settings.geminiApiKeySet") }
            : { state: "none", text: t("settings.geminiApiKeyNotSet") };

  return (
    <div className={styles.panel} ref={rowRef} data-testid={`api-key-row-${id}`}>
      <div className={styles.title}>{t(titleKey)}</div>
      {!hasKey && hasKey !== null && (
        <div className={styles.field}>
          <input
            ref={inputRef}
            type="password"
            className={styles.input}
            autoComplete="off"
            spellCheck={false}
            value={draft}
            placeholder={t("settings.geminiApiKeyPlaceholder")}
            aria-label={t(titleKey)}
            onChange={(event) => setDraft(event.target.value)}
          />
        </div>
      )}
      <div className={styles.actions}>
        <span className={styles.badge} data-state={badge.state} role="status">
          {badge.text}
        </span>
        <span className={styles.spacer} />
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
        ) : hasKey === false ? (
          <Button
            type="button"
            variant="secondary"
            disabled={draft.trim().length === 0}
            onClick={() => void save()}
          >
            {t("settings.geminiApiKeySave")}
          </Button>
        ) : null}
      </div>
      {/* A failing fallback does not fail the key: it is used only when the main model fails. */}
      {verification && verification !== "testing" && verification.ok
        ? verification.warnings?.map((warning) => (
            <p
              key={warning.model}
              className={styles.note}
              role="status"
              aria-description={warning.message}
            >
              {t("settings.geminiApiKeyFallbackWarning", { model: warning.model })}
            </p>
          ))
        : null}
      {verification && verification !== "testing" && !verification.ok && (
        <p className={styles.error} role="alert">
          {verification.message}
        </p>
      )}
      <p className={styles.note}>{t(hintKey)}</p>
    </div>
  );
}
