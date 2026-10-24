import { BadgeCheck, CircleAlert, CircleX, KeyRound, Lock, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import type { GeminiKeyVerification } from "@shared/types";
import { Button } from "@renderer/ui/button";
import { StatusPill, type StatusPillTone } from "./settings-primitives";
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
  /** What the provider's keys start with; named in the placeholder and checked, advisorily, on the draft. */
  keyPrefix: string;
  /** Scrolled into view and focused once, when a link from another screen named this row. */
  focus?: boolean;
  /** Told after Save or Remove lands, so a screen gated on a stored key (the setup wizard) re-reads it. */
  onKeyChange?: (hasKey: boolean) => void;
}

/** Drawn in place of the key, which never crosses back from main. */
const MASKED_KEY = "••••••••••••••••";

/**
 * One provider's API key. Without a key: paste and save it. With one: a
 * saved-key card that can be tested, replaced or removed, the key itself
 * never shown. The verdict of one real call is stated where the key lives,
 * because a key can be well-formed and still refused; the provider's own
 * message is shown verbatim on failure. Gemini, OpenAI (ADR-0030) and
 * Anthropic (ADR-0031) each get one.
 */
export function ApiKeyRow({
  id,
  api,
  titleKey,
  hintKey,
  keyPrefix,
  focus = false,
  onKeyChange,
}: ApiKeyRowProps) {
  const t = useTranslations();
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [draft, setDraft] = useState("");
  /** True while "Replace" has opened the field over a stored key. */
  const [replacing, setReplacing] = useState(false);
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
    setReplacing(false);
    setHasKey(true);
    setVerification(null);
    onKeyChange?.(true);
  };

  const clear = async (): Promise<void> => {
    await api.clearKey();
    revision.current += 1;
    setReplacing(false);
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

  const editing = hasKey === false || replacing;
  const trimmed = draft.trim();
  /** Advisory only: a key that does not start as expected still saves, since providers change formats. */
  const formatHint = trimmed.length > 4 && !trimmed.startsWith(keyPrefix);

  // The button and status words are provider-neutral, so all three rows share
  // the strings that were first written for the Gemini row.
  const badge: { tone: StatusPillTone; icon?: typeof Lock; text: string } =
    hasKey === null
      ? { tone: "neutral", text: "…" }
      : !hasKey
        ? { tone: "neutral", text: t("settings.geminiApiKeyNotSet") }
        : verification === "testing"
          ? { tone: "neutral", text: t("settings.geminiApiKeyTesting") }
          : verification === null
            ? { tone: "ok", icon: Lock, text: t("settings.geminiApiKeySet") }
            : verification.ok
              ? { tone: "ok", icon: BadgeCheck, text: t("settings.apiKeyVerified") }
              : { tone: "danger", icon: CircleX, text: t("settings.apiKeyRejected") };
  const BadgeIcon = badge.icon;

  return (
    <div className={styles.panel} ref={rowRef} data-testid={`api-key-row-${id}`}>
      <div className={styles.head}>
        <span className={styles.title}>{t(titleKey)}</span>
        <StatusPill tone={badge.tone}>
          {BadgeIcon && <BadgeIcon size={11} aria-hidden="true" />}
          {badge.text}
        </StatusPill>
      </div>

      {editing && (
        <>
          <div className={styles.field}>
            <input
              ref={inputRef}
              type="password"
              className={styles.input}
              autoComplete="off"
              spellCheck={false}
              value={draft}
              placeholder={t("settings.apiKeyPlaceholder", { prefix: keyPrefix })}
              aria-label={t(titleKey)}
              onChange={(event) => setDraft(event.target.value)}
            />
            <Button
              type="button"
              variant="primary"
              disabled={trimmed.length === 0}
              onClick={() => void save()}
            >
              {replacing ? t("settings.apiKeySaveNew") : t("settings.geminiApiKeySave")}
            </Button>
            {replacing && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setReplacing(false);
                  setDraft("");
                }}
              >
                {t("common.cancel")}
              </Button>
            )}
          </div>
          {formatHint && (
            <p className={styles.formatHint} role="note">
              <CircleAlert size={12} aria-hidden="true" />
              {t("settings.apiKeyFormatHint", { prefix: keyPrefix })}
            </p>
          )}
        </>
      )}

      {hasKey && !replacing && (
        <div className={styles.saved} data-testid={`api-key-saved-${id}`}>
          <span className={styles.keyTile} aria-hidden="true">
            <KeyRound size={15} />
          </span>
          <div className={styles.savedText}>
            <div className={styles.masked} aria-hidden="true">
              {MASKED_KEY}
            </div>
            <div className={styles.savedMeta}>{t("settings.apiKeyHidden")}</div>
          </div>
          <Button
            type="button"
            variant="secondary"
            disabled={verification === "testing"}
            onClick={() => void test()}
          >
            {verification === "testing"
              ? t("settings.geminiApiKeyTesting")
              : t("settings.geminiApiKeyTest")}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setReplacing(true);
              setDraft("");
              setVerification(null);
            }}
          >
            {t("settings.apiKeyReplace")}
          </Button>
          <Button
            type="button"
            variant="ghost"
            iconOnly
            className={styles.remove}
            aria-label={t("settings.geminiApiKeyClear")}
            onClick={() => void clear()}
          >
            <Trash2 size={14} aria-hidden="true" />
          </Button>
        </div>
      )}

      {verification && verification !== "testing" && verification.ok && (
        <p className={styles.works} role="status">
          <BadgeCheck size={13} aria-hidden="true" />
          {t("settings.geminiApiKeyWorks", { model: verification.model })}
        </p>
      )}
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
          <CircleAlert size={13} aria-hidden="true" />
          {verification.message}
        </p>
      )}
      <p className={styles.note}>{t(hintKey)}</p>
    </div>
  );
}
