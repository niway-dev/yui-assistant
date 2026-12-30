import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "@invisible-assistant/i18n";
import {
  SPEAKER_NAME_MAX_LENGTH,
  formatSpeakerTextLabel,
  voiceChannel,
  voiceNumber,
  type CallAudioTrack,
  type ResolvedSessionSpeakers,
  type SpeakerTextCopy,
  type VoiceId,
} from "@shared/types";
import styles from "./speaker-popover.module.css";

const PANEL_MARGIN = 8;
const ESTIMATED_WIDTH = 248;

export interface RenameMergePopoverProps {
  kind: "rename";
  anchor: DOMRect;
  voiceId: VoiceId;
  /** Current custom name, or `null` when the voice has none. */
  currentName: string | null;
  resolved: ResolvedSessionSpeakers;
  suggestions: readonly string[];
  onRename: (voiceId: VoiceId, name: string | null) => void;
  onMerge: (from: VoiceId, into: VoiceId) => void;
  onClose: () => void;
}

export interface ReassignPopoverProps {
  kind: "reassign";
  anchor: DOMRect;
  segmentKey: string;
  track: CallAudioTrack;
  currentVoiceId: VoiceId | null;
  resolved: ResolvedSessionSpeakers;
  onReassign: (key: string, voiceId: VoiceId) => void;
  onClose: () => void;
}

export type SpeakerPopoverProps = RenameMergePopoverProps | ReassignPopoverProps;

function clampPosition(anchor: DOMRect): { left: number; top: number } {
  const viewportWidth = typeof window === "undefined" ? 0 : window.innerWidth;
  const rawLeft = Number.isFinite(anchor.left) ? anchor.left : 0;
  const rawTop = Number.isFinite(anchor.bottom) ? anchor.bottom : 0;
  const maxLeft = Math.max(PANEL_MARGIN, viewportWidth - ESTIMATED_WIDTH - PANEL_MARGIN);
  return {
    left: Math.max(PANEL_MARGIN, Math.min(rawLeft, maxLeft)),
    top: Math.max(PANEL_MARGIN, rawTop + 4),
  };
}

function nextVoiceId(track: CallAudioTrack, voices: readonly VoiceId[]): VoiceId {
  const highest = voices.reduce((max, id) => Math.max(max, voiceNumber(id)), 0);
  return `${track}:${highest + 1}`;
}

/**
 * In-DOM speaker popover (ADR-0073, ADR-0096): rename + merge for a turn
 * header, and per-segment reassign for a row. Fixed positioning is clamped to
 * the viewport with an 8 px margin, so jsdom's zero rects still lay out.
 */
export function SpeakerPopover(props: SpeakerPopoverProps) {
  const { anchor, resolved, onClose } = props;
  const t = useTranslations();
  const rootRef = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState(() => clampPosition(anchor));

  useLayoutEffect(() => {
    setPosition(clampPosition(anchor));
  }, [anchor]);

  useEffect(() => {
    const onPointerDown = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) onClose();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [onClose]);

  const copy: Partial<SpeakerTextCopy> = {
    me: t("replay.speakerMe"),
    them: t("replay.speakerThem"),
    numbered: (number: number) => t("speakers.numbered", { number }),
  };

  return createPortal(
    <div
      ref={rootRef}
      className={styles.popover}
      role="dialog"
      aria-label={
        props.kind === "rename" ? t("speakers.renameTitle") : t("speakers.reassignAction")
      }
      style={{ left: position.left, top: position.top }}
    >
      {props.kind === "rename" ? (
        <RenameMergeBody {...props} resolved={resolved} copy={copy} />
      ) : (
        <ReassignBody {...props} resolved={resolved} copy={copy} />
      )}
    </div>,
    document.body,
  );
}

function RenameMergeBody({
  voiceId,
  currentName,
  resolved,
  suggestions,
  onRename,
  onMerge,
  onClose,
  copy,
}: RenameMergePopoverProps & { copy: Partial<SpeakerTextCopy> }) {
  const t = useTranslations();
  const [name, setName] = useState(currentName ?? "");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const save = (value: string): void => {
    const trimmed = value.trim().slice(0, SPEAKER_NAME_MAX_LENGTH);
    onRename(voiceId, trimmed.length > 0 ? trimmed : null);
    onClose();
  };
  const onSubmit = (event: FormEvent): void => {
    event.preventDefault();
    save(name);
  };

  const channel = voiceChannel(voiceId);
  const channelVoices = resolved.voicesByChannel[channel];
  const mergeTargets = channelVoices.filter((other) => other !== voiceId);
  const recent = suggestions.filter((suggestion) => suggestion !== currentName);

  return (
    <>
      <form className={styles.section} onSubmit={onSubmit}>
        <input
          ref={inputRef}
          className={styles.input}
          aria-label={t("speakers.renameTitle")}
          placeholder={t("speakers.renamePlaceholder")}
          maxLength={SPEAKER_NAME_MAX_LENGTH}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.stopPropagation();
              onClose();
            }
          }}
        />
        <div className={styles.actions}>
          {currentName !== null && (
            <button
              type="button"
              className={styles.button}
              onClick={() => {
                onRename(voiceId, null);
                onClose();
              }}
            >
              {t("speakers.renameClear")}
            </button>
          )}
          <span className={styles.spacer} />
          <button type="submit" className={styles.buttonPrimary}>
            {t("speakers.renameSave")}
          </button>
        </div>
      </form>

      {recent.length > 0 && (
        <div className={styles.section}>
          <p className={styles.heading}>{t("speakers.suggestionsHeading")}</p>
          <div className={styles.pills}>
            {recent.map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                className={styles.pill}
                onClick={() => save(suggestion)}
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>
      )}

      {mergeTargets.length > 0 && (
        <div className={styles.section}>
          <p className={styles.heading}>{t("speakers.mergeHeading")}</p>
          <div className={styles.options}>
            {mergeTargets.map((other) => {
              const voice = resolved.resolveVoice(channel, other);
              const label = formatSpeakerTextLabel(voice, copy);
              return (
                <button
                  key={other}
                  type="button"
                  className={styles.option}
                  onClick={() => {
                    onMerge(voiceId, other);
                    onClose();
                  }}
                >
                  <span
                    className={styles.dot}
                    data-speaker-color={voice.colorIndex % 6}
                    aria-hidden="true"
                  />
                  {t("speakers.mergeAction", { name: label })}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

function ReassignBody({
  segmentKey,
  track,
  currentVoiceId,
  resolved,
  onReassign,
  onClose,
  copy,
}: ReassignPopoverProps & { copy: Partial<SpeakerTextCopy> }) {
  const t = useTranslations();
  const voices = resolved.voicesByChannel[track];

  return (
    <div className={styles.options}>
      {voices.map((id) => {
        const voice = resolved.resolveVoice(track, id);
        const label = formatSpeakerTextLabel(voice, copy);
        return (
          <button
            key={id}
            type="button"
            className={styles.option}
            aria-pressed={currentVoiceId === id}
            onClick={() => {
              onReassign(segmentKey, id);
              onClose();
            }}
          >
            <span
              className={styles.dot}
              data-speaker-color={voice.colorIndex % 6}
              aria-hidden="true"
            />
            {label}
          </button>
        );
      })}
      <button
        type="button"
        className={styles.option}
        onClick={() => {
          onReassign(segmentKey, nextVoiceId(track, voices));
          onClose();
        }}
      >
        {t("speakers.newSpeaker")}
      </button>
    </div>
  );
}
