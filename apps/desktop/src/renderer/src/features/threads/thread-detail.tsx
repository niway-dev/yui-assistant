import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslations } from "@invisible-assistant/i18n";
import { Check, MessageCircle, Pencil } from "lucide-react";
import {
  openCommitmentCount,
  type MeetingThread,
  type SessionSummary,
  type ThreadEdit,
  type ThreadItemKind,
} from "@shared/types";
import { Button } from "@renderer/ui/button";
import { Select } from "@renderer/ui/select";
import { TextField } from "@renderer/ui/text-field";
import styles from "./threads.module.css";

/** How long typing pauses before the preparation draft is saved. */
export const PREPARATION_SAVE_DELAY_MS = 600;

export interface ThreadDetailProps {
  thread: MeetingThread;
  /** The thread's calls, newest first. */
  calls: readonly SessionSummary[];
  /** Every profile a thread can default to: slug and name. The quick call's help is `null`. */
  profiles: readonly { slug: string; name: string }[];
  /** The name shown for the quick call's help (a `null` default profile). */
  quickHelpName: string;
  /** A call's display title, for source links and the source picker. */
  callTitle: (call: SessionSummary) => string;
  /** One call row, drawn by History so the call list looks the same everywhere. */
  renderCall: (call: SessionSummary) => ReactNode;
  onOpenCall: (sessionId: string) => void;
  onContinue: () => void;
}

type SaveState = "idle" | "saving" | "saved" | "error";

/**
 * One thread in History (Claude Design "App 1 Home v2"): its name and default
 * help, Continue thread, its reviewed memory — open commitments with Resolve,
 * decisions, proposals pending review with Accept and Dismiss — the
 * preparation for the next call, and its calls.
 *
 * Every item here was written by a person: Yui does not yet turn summaries
 * into proposals, so nothing appears in this memory without someone adding
 * or accepting it (spec §4, ADR-0045's review principle).
 */
export function ThreadDetail({
  thread,
  calls,
  profiles,
  quickHelpName,
  callTitle,
  renderCall,
  onOpenCall,
  onContinue,
}: ThreadDetailProps) {
  const t = useTranslations();
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(thread.name);
  const [error, setError] = useState<string | null>(null);
  const [undo, setUndo] = useState<{ itemId: string; text: string } | null>(null);

  const edit = async (change: ThreadEdit): Promise<boolean> => {
    setError(null);
    const result = await window.api.meetingThreads.edit(thread.id, change);
    if (!result.ok) setError(result.error.message);
    return result.ok;
  };

  const callById = new Map(calls.map((call) => [call.sessionId, call]));
  const source = (sessionId: string | null): ReactNode => {
    const call = sessionId ? callById.get(sessionId) : undefined;
    if (!call) return null;
    return (
      <button
        type="button"
        className={styles.sourceLink}
        onClick={() => onOpenCall(call.sessionId)}
      >
        {callTitle(call)}
      </button>
    );
  };

  // A deleted profile still names itself by its slug rather than passing for the quick call.
  const defaultHelpName = thread.defaultProfileSlug
    ? (profiles.find((profile) => profile.slug === thread.defaultProfileSlug)?.name ??
      thread.defaultProfileSlug)
    : quickHelpName;
  const open = thread.commitments.filter((item) => item.status === "open");

  const saveName = async (): Promise<void> => {
    if (nameDraft.trim() === "" || nameDraft.trim() === thread.name) {
      setRenaming(false);
      setNameDraft(thread.name);
      return;
    }
    if (await edit({ type: "rename", name: nameDraft })) setRenaming(false);
  };

  return (
    <div className={styles.detail}>
      <header className={styles.detailHeader}>
        <div className={styles.detailHeading}>
          {renaming ? (
            <TextField
              className={styles.renameInput}
              aria-label={t("threads.threadName")}
              value={nameDraft}
              autoFocus
              onChange={(event) => setNameDraft(event.target.value)}
              onBlur={() => void saveName()}
              onKeyDown={(event) => {
                if (event.key === "Enter") void saveName();
                if (event.key === "Escape") {
                  setNameDraft(thread.name);
                  setRenaming(false);
                }
              }}
            />
          ) : (
            <h2 className={styles.detailTitle}>
              {thread.name}
              <button
                type="button"
                className={styles.iconButton}
                aria-label={t("threads.rename")}
                onClick={() => {
                  setNameDraft(thread.name);
                  setRenaming(true);
                }}
              >
                <Pencil aria-hidden="true" />
              </button>
            </h2>
          )}
          <p className={styles.detailMeta}>
            {t("threads.detailMeta", {
              count: calls.length,
              help: defaultHelpName,
              open: openCommitmentCount(thread),
            })}
          </p>
        </div>
        <Button type="button" variant="primary" onClick={onContinue}>
          {t("threads.continueThread")}
        </Button>
      </header>

      <div className={styles.defaultHelp}>
        <label className={styles.inlineLabel} htmlFor={`thread-help-${thread.id}`}>
          {t("threads.defaultHelp")}
        </label>
        <Select
          id={`thread-help-${thread.id}`}
          className={styles.inlineSelect}
          value={thread.defaultProfileSlug ?? ""}
          onChange={(event) =>
            void edit({ type: "set-default-profile", profileSlug: event.target.value || null })
          }
        >
          <option value="">{quickHelpName}</option>
          {profiles.map((profile) => (
            <option key={profile.slug} value={profile.slug}>
              {profile.name}
            </option>
          ))}
        </Select>
      </div>

      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      <div className={styles.memory}>
        <section className={styles.card} data-tone="warn" aria-labelledby="thread-open-heading">
          <h3 id="thread-open-heading" className={styles.cardKicker} data-tone="warn">
            {t("threads.openCommitments")}
          </h3>
          {open.length === 0 ? (
            <p className={styles.empty}>{t("threads.nothingOpen")}</p>
          ) : (
            <ul className={styles.items}>
              {open.map((item) => (
                <li key={item.id} className={styles.item}>
                  <span className={styles.itemDot} aria-hidden="true" />
                  <span className={styles.itemBody}>
                    <span>{item.text}</span>
                    {source(item.sourceSessionId)}
                  </span>
                  <Button
                    type="button"
                    variant="secondary"
                    className={styles.smallButton}
                    onClick={() =>
                      void edit({ type: "resolve-commitment", itemId: item.id }).then((ok) => {
                        if (ok) setUndo({ itemId: item.id, text: item.text });
                      })
                    }
                  >
                    {t("threads.resolve")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {undo && (
            <p className={styles.undo} role="status">
              {t("threads.resolvedNote", { text: undo.text })}
              <button
                type="button"
                className={styles.linkButton}
                onClick={() =>
                  void edit({ type: "reopen-commitment", itemId: undo.itemId }).then(() =>
                    setUndo(null),
                  )
                }
              >
                {t("threads.undo")}
              </button>
            </p>
          )}
          <ItemAdder kind="commitment" calls={calls} callTitle={callTitle} onAdd={edit} />
        </section>

        <div className={styles.memoryColumn}>
          <section className={styles.card} aria-labelledby="thread-decisions-heading">
            <h3 id="thread-decisions-heading" className={styles.cardKicker} data-tone="success">
              {t("threads.decisions")}
            </h3>
            {thread.decisions.length === 0 ? (
              <p className={styles.empty}>{t("threads.noDecisions")}</p>
            ) : (
              <ul className={styles.items}>
                {thread.decisions.map((item) => (
                  <li key={item.id} className={styles.item}>
                    <Check className={styles.itemIcon} data-tone="success" aria-hidden="true" />
                    <span className={styles.itemBody}>
                      <span>{item.text}</span>
                      {source(item.sourceSessionId)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <ItemAdder kind="decision" calls={calls} callTitle={callTitle} onAdd={edit} />
          </section>

          <section className={styles.card} aria-labelledby="thread-proposals-heading">
            <h3 id="thread-proposals-heading" className={styles.cardKicker}>
              {t("threads.proposals")}
            </h3>
            {thread.proposals.length === 0 ? (
              <p className={styles.empty}>{t("threads.noProposals")}</p>
            ) : (
              <ul className={styles.items}>
                {thread.proposals.map((item) => (
                  <li key={item.id} className={styles.item}>
                    <MessageCircle className={styles.itemIcon} aria-hidden="true" />
                    <span className={styles.itemBody}>
                      <span>{item.text}</span>
                      {source(item.sourceSessionId)}
                    </span>
                    <span className={styles.itemActions}>
                      <Button
                        type="button"
                        variant="secondary"
                        className={styles.smallButton}
                        aria-label={t("threads.acceptNamed", { text: item.text })}
                        onClick={() => void edit({ type: "accept-proposal", itemId: item.id })}
                      >
                        {t("threads.accept")}
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        className={styles.smallButton}
                        aria-label={t("threads.dismissNamed", { text: item.text })}
                        onClick={() => void edit({ type: "dismiss-proposal", itemId: item.id })}
                      >
                        {t("threads.dismiss")}
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <ItemAdder kind="proposal" calls={calls} callTitle={callTitle} onAdd={edit} />
          </section>
        </div>
      </div>

      <PreparationEditor key={thread.id} thread={thread} />

      <h3 className={styles.sectionKicker}>{t("threads.calls")}</h3>
      {calls.length === 0 ? (
        <p className={styles.empty}>{t("threads.noCalls")}</p>
      ) : (
        <ul className={styles.callList}>{calls.map((call) => renderCall(call))}</ul>
      )}
    </div>
  );
}

const ADD_LABEL_KEYS = {
  commitment: "threads.addCommitment",
  decision: "threads.addDecision",
  proposal: "threads.addProposal",
} as const satisfies Record<ThreadItemKind, string>;

/** One line to add an item by hand, with the call it came from when there is one. */
function ItemAdder({
  kind,
  calls,
  callTitle,
  onAdd,
}: {
  kind: ThreadItemKind;
  calls: readonly SessionSummary[];
  callTitle: (call: SessionSummary) => string;
  onAdd: (change: ThreadEdit) => Promise<boolean>;
}) {
  const t = useTranslations();
  const [text, setText] = useState("");
  const [sourceSessionId, setSourceSessionId] = useState("");
  const label = t(ADD_LABEL_KEYS[kind]);

  const add = async (): Promise<void> => {
    if (text.trim() === "") return;
    const ok = await onAdd({
      type: "add-item",
      kind,
      text,
      sourceSessionId: sourceSessionId || null,
    });
    if (ok) setText("");
  };

  return (
    <div className={styles.adder}>
      <TextField
        className={styles.adderInput}
        aria-label={label}
        placeholder={label}
        value={text}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") void add();
        }}
      />
      {calls.length > 0 && (
        <Select
          className={styles.adderSource}
          aria-label={t("threads.fromCall")}
          value={sourceSessionId}
          onChange={(event) => setSourceSessionId(event.target.value)}
        >
          <option value="">{t("threads.noSourceCall")}</option>
          {calls.map((call) => (
            <option key={call.sessionId} value={call.sessionId}>
              {callTitle(call)}
            </option>
          ))}
        </Select>
      )}
      <Button
        type="button"
        variant="secondary"
        className={styles.smallButton}
        disabled={text.trim() === ""}
        onClick={() => void add()}
      >
        {t("threads.add")}
      </Button>
    </div>
  );
}

/**
 * The preparation draft, autosaved a moment after typing stops. "Saved" only
 * after main confirmed the write; a failed write says so and keeps the text.
 */
function PreparationEditor({ thread }: { thread: MeetingThread }) {
  const t = useTranslations();
  const [draft, setDraft] = useState(thread.preparation);
  const [state, setState] = useState<SaveState>("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);
  /** Text typed but not yet sent, so leaving the thread mid-pause still saves it. */
  const pending = useRef<string | null>(null);

  // The draft can change elsewhere — it moves into a call at Start. Follow
  // it unless this editor holds unsaved typing.
  useEffect(() => {
    if (!dirty.current) setDraft(thread.preparation);
  }, [thread.preparation]);

  const threadId = thread.id;
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (pending.current !== null) {
        void window.api.meetingThreads.edit(threadId, {
          type: "set-preparation",
          text: pending.current,
        });
      }
    },
    [threadId],
  );

  const save = async (text: string): Promise<void> => {
    pending.current = null;
    setState("saving");
    const result = await window.api.meetingThreads.edit(thread.id, {
      type: "set-preparation",
      text,
    });
    dirty.current = false;
    setState(result.ok ? "saved" : "error");
  };

  const onChange = (text: string): void => {
    setDraft(text);
    dirty.current = true;
    setState("saving");
    pending.current = text;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(text), PREPARATION_SAVE_DELAY_MS);
  };

  const badge =
    state === "saving"
      ? t("threads.saving")
      : state === "error"
        ? t("threads.notSaved")
        : draft.trim() === ""
          ? t("threads.empty")
          : t("threads.saved");

  return (
    <section className={styles.preparation} aria-labelledby="thread-prep-heading">
      <div className={styles.preparationHead}>
        <h3 id="thread-prep-heading" className={styles.cardKicker}>
          {t("threads.preparation")}
        </h3>
        <span className={styles.badge} data-state={state} role="status">
          {badge}
        </span>
        {state === "error" && (
          <button type="button" className={styles.linkButton} onClick={() => void save(draft)}>
            {t("threads.retry")}
          </button>
        )}
      </div>
      <textarea
        className={styles.textarea}
        rows={2}
        aria-label={t("threads.preparation")}
        placeholder={t("threads.preparationPlaceholder")}
        value={draft}
        onChange={(event) => onChange(event.target.value)}
      />
    </section>
  );
}
