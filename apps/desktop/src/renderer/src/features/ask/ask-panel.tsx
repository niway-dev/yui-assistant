import { useState, type Ref } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { useProfiles } from "@renderer/features/profiles/use-profiles";
import { Button } from "@renderer/ui/button";
import { Select } from "@renderer/ui/select";
import { TextField } from "@renderer/ui/text-field";
import styles from "./ask-panel.module.css";
import { useAsk } from "./use-ask";

/**
 * D15: "a single entry point for asking." Composes the profile list
 * (`useProfiles`, already Phase 6's own hook) with `useAsk`'s live streaming
 * state. On a real `done`, this component's own transient preview is
 * irrelevant almost immediately — the main process has already appended a
 * completed `ask` event to the session log and broadcast it exactly like a
 * manual screenshot does, so the real answer appears in `<ThreadView>` via
 * `useThreadEvents()`'s existing broadcast subscription. This panel never
 * writes to the thread itself.
 */
export interface AskPanelProps {
  /** Phase 9: true while no session is active — an Ask that completed would otherwise fail to persist its answer (`SessionManager.eventLog.append` requires an active session), so this panel refuses to submit rather than surface that as a confusing late error. */
  disabled?: boolean;
  /** Already-translated prompt for the question field — the session panel names the surface it asks about; the base app's own wording is the default. */
  placeholder?: string;
  /** The question field itself, for an owner that focuses it — the session panel does, when the widget's Ask is pressed. */
  composerRef?: Ref<HTMLInputElement>;
}

export function AskPanel({ disabled = false, placeholder, composerRef }: AskPanelProps = {}) {
  const t = useTranslations();
  const { profiles } = useProfiles();
  const { state, ask, resolvePending } = useAsk();
  const [profileSlug, setProfileSlug] = useState<string>("");
  const [question, setQuestion] = useState("");

  const effectiveSlug = profileSlug || profiles[0]?.slug || "";
  const isAsking = state.status === "streaming" || state.status === "context-incomplete";

  const submit = (): void => {
    if (disabled || !effectiveSlug || question.trim().length === 0 || isAsking) return;
    ask(effectiveSlug, question.trim());
    setQuestion("");
  };

  return (
    <section className={styles.panel}>
      <div className={styles.row}>
        <Select
          aria-label={t("ask.profileLabel")}
          value={effectiveSlug}
          onChange={(event) => setProfileSlug(event.target.value)}
          disabled={disabled || profiles.length === 0}
        >
          {profiles.map((profile) => (
            <option key={profile.slug} value={profile.slug}>
              {profile.name}
              {profile.confidential ? ` (${t("profiles.confidentialBadge")})` : ""}
            </option>
          ))}
        </Select>
        <TextField
          ref={composerRef}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              submit();
            }
          }}
          placeholder={placeholder ?? t("ask.questionPlaceholder")}
          disabled={disabled || profiles.length === 0}
        />
        <Button
          type="button"
          variant="primary"
          disabled={disabled || isAsking || !effectiveSlug || question.trim().length === 0}
          onClick={submit}
        >
          {isAsking ? t("ask.asking") : t("ask.submit")}
        </Button>
      </div>

      {state.status === "streaming" && state.toolCalls.length > 0 && (
        <p className={styles.notice}>{t("ask.toolCallNotice")}</p>
      )}
      {state.status === "streaming" && state.text.length > 0 && (
        <p className={styles.preview} data-testid="ask-preview">
          {state.text}
        </p>
      )}
      {state.status === "refused" && state.message && (
        <p className={styles.refused}>{t("ask.refused", { reason: state.message })}</p>
      )}
      {state.status === "error" && state.message && (
        <p className={styles.error}>{t("ask.error", { message: state.message })}</p>
      )}
      {state.status === "context-incomplete" && (
        <div className={styles.notice} role="alert">
          <p>
            {t("ask.contextIncomplete", {
              count: state.pendingSegments,
              reason: state.message ?? "",
            })}
          </p>
          <Button type="button" variant="secondary" onClick={() => resolvePending("wait")}>
            {t("ask.keepWaiting")}
          </Button>
          <Button type="button" variant="primary" onClick={() => resolvePending("proceed")}>
            {t("ask.answerNow")}
          </Button>
          <Button type="button" variant="secondary" onClick={() => resolvePending("cancel")}>
            {t("ask.cancel")}
          </Button>
        </div>
      )}
      {state.status === "cancelled" && <p className={styles.notice}>{t("ask.cancelled")}</p>}
    </section>
  );
}
