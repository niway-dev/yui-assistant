import { useCallback, useEffect, useState, type ComponentType } from "react";
import { useTranslations, type MessageKey } from "@invisible-assistant/i18n";
import type { AnswerVendor, PermissionStatus } from "@shared/types";
import {
  AudioLines,
  CircleUser,
  Cloud,
  Command,
  HardDrive,
  Mic,
  Scale,
  SlidersHorizontal,
  Sparkles,
  type LucideProps,
} from "lucide-react";
import { AccountSettings } from "@renderer/features/account/account-settings";
import { useCaptureVisibility } from "@renderer/app/capture-visibility-context";
import { useSettings } from "@renderer/app/settings-store";
import { AnswersSection, type AnswersFocus, type KeyedProvider } from "./answers-section";
import { AudioSection } from "./audio-section";
import { CloudSyncSettings } from "./cloud-sync-settings";
import { DataSection } from "./data-section";
import { GeneralSection } from "./general-section";
import { NoticesSection } from "./notices-section";
import { ShortcutsSection } from "./shortcuts-section";
import { StatusPill, type StatusPillTone } from "./settings-primitives";
import { TranscriptionSection } from "./transcription-section";
import styles from "./settings.module.css";

/**
 * The page's own section nav, in the order it lists them. One section renders
 * at a time — with this many cards, a single scrolling column buried
 * whatever a person came for.
 */
const SETTINGS_SECTIONS = [
  "general",
  "account",
  "answers",
  "audio",
  "transcript",
  "shortcuts",
  "data",
  "cloudSync",
  "licenses",
] as const;
type SettingsSectionId = (typeof SETTINGS_SECTIONS)[number];

interface SectionMeta {
  label: MessageKey;
  subtitle: MessageKey;
  icon: ComponentType<LucideProps>;
}

/** Nav label, header subtitle and icon per section — `Record` so a new section fails to compile until it gets them. */
const SECTION_META: Record<SettingsSectionId, SectionMeta> = {
  general: {
    label: "settings.sectionGeneral",
    subtitle: "settings.sectionGeneralSubtitle",
    icon: SlidersHorizontal,
  },
  account: {
    label: "settings.sectionAccount",
    subtitle: "settings.sectionAccountSubtitle",
    icon: CircleUser,
  },
  answers: {
    label: "settings.sectionAnswers",
    subtitle: "settings.sectionAnswersSubtitle",
    icon: Sparkles,
  },
  audio: { label: "settings.sectionAudio", subtitle: "settings.sectionAudioSubtitle", icon: Mic },
  transcript: {
    label: "settings.sectionTranscript",
    subtitle: "settings.sectionTranscriptSubtitle",
    icon: AudioLines,
  },
  shortcuts: {
    label: "settings.sectionShortcuts",
    subtitle: "settings.sectionShortcutsSubtitle",
    icon: Command,
  },
  data: {
    label: "settings.sectionData",
    subtitle: "settings.sectionDataSubtitle",
    icon: HardDrive,
  },
  cloudSync: {
    label: "settings.sectionCloudSync",
    subtitle: "settings.sectionCloudSyncSubtitle",
    icon: Cloud,
  },
  licenses: {
    label: "settings.sectionLicenses",
    subtitle: "settings.sectionLicensesSubtitle",
    icon: Scale,
  },
};

/**
 * What another screen can send a person straight to: a row (Home's "Add a
 * key" names the Gemini key row) or a whole section (Home's call tiles open
 * Audio and screen, Answers and General).
 */
export type SettingsSection = AnswersFocus | "general" | "audio" | "answers";

/** The section each link lands on — a row's link must open its section before it can scroll to it. */
const LINK_SECTION: Record<SettingsSection, SettingsSectionId> = {
  geminiKey: "answers",
  openaiKey: "answers",
  anthropicKey: "answers",
  localModel: "answers",
  general: "general",
  audio: "audio",
  answers: "answers",
};

/** The row to focus, when the link named one rather than a section. */
function answersFocusOf(section: SettingsSection | null): AnswersFocus | null {
  return section === null || section === "general" || section === "audio" || section === "answers"
    ? null
    : section;
}

/** Own key vendors, and which stored key each one needs. */
const KEY_FOR_VENDOR: Partial<Record<AnswerVendor, KeyedProvider>> = {
  GEMINI: "gemini",
  OPENAI: "openai",
  ANTHROPIC: "anthropic",
};

/** Screen access macOS has not granted (yet): the Audio and screen section needs fixing. */
function screenNeedsFix(status: PermissionStatus | null): boolean {
  return status !== null && (status.screen === "denied" || status.screen === "not-determined");
}

interface NavHint {
  label: MessageKey;
  tone: StatusPillTone;
}

export interface SettingsPageProps {
  /** Re-triggers the same first-run flow, from Settings (`docs/execution-plan.md` Phase 4). */
  onReplayOnboarding: () => void;
  /** Scrolled into view and focused once, on mount, when a link from another screen named it. */
  focusSection?: SettingsSection | null;
}

export function SettingsPage({ onReplayOnboarding, focusSection = null }: SettingsPageProps) {
  const t = useTranslations();
  const { settings } = useSettings();
  const { captureVisible } = useCaptureVisibility();
  const [section, setSection] = useState<SettingsSectionId>(
    focusSection ? LINK_SECTION[focusSection] : "general",
  );
  const [permissionStatus, setPermissionStatus] = useState<PermissionStatus | null>(null);
  /** Whether each cloud provider has a stored key; a provider is absent until its answer arrives. */
  const [hasKey, setHasKey] = useState<Partial<Record<KeyedProvider, boolean>>>({});
  useEffect(() => {
    void window.api.permissions.check().then(setPermissionStatus);
    void Promise.all([
      window.api.credentials.geminiHasKey(),
      window.api.credentials.openaiHasKey(),
      window.api.credentials.anthropicHasKey(),
    ]).then(([gemini, openai, anthropic]) => setHasKey({ gemini, openai, anthropic }));
  }, []);
  const onKeyChange = useCallback((provider: KeyedProvider, stored: boolean) => {
    setHasKey((current) => ({ ...current, [provider]: stored }));
  }, []);

  const neededKey =
    settings.answers.tier === "BYOK" ? KEY_FOR_VENDOR[settings.answers.vendor] : undefined;
  const hints: Partial<Record<SettingsSectionId, NavHint>> = {
    general: captureVisible ? { label: "settings.navHintVisible", tone: "accent" } : undefined,
    answers:
      neededKey && hasKey[neededKey] === false
        ? { label: "settings.navHintKey", tone: "warn" }
        : undefined,
    audio: screenNeedsFix(permissionStatus)
      ? { label: "settings.navHintFix", tone: "warn" }
      : undefined,
  };

  const meta = SECTION_META[section];

  return (
    <div className={styles.layout}>
      <nav className={styles.sectionNav} aria-label={t("settings.groupsNavLabel")}>
        {SETTINGS_SECTIONS.map((candidate) => {
          const active = candidate === section;
          const { icon: Icon, label } = SECTION_META[candidate];
          const hint = hints[candidate];
          return (
            <button
              key={candidate}
              type="button"
              className={styles.sectionNavItem}
              aria-current={active ? "true" : undefined}
              onClick={() => setSection(candidate)}
            >
              <Icon size={15} aria-hidden="true" className={styles.sectionNavIcon} />
              <span className={styles.sectionNavLabel}>{t(label)}</span>
              {hint && <StatusPill tone={hint.tone}>{t(hint.label)}</StatusPill>}
            </button>
          );
        })}
      </nav>

      <div className={styles.sectionScroll}>
        <div className={styles.sectionContent}>
          <header className={styles.sectionHeader}>
            <h1 className={styles.sectionTitle}>{t(meta.label)}</h1>
            <p className={styles.sectionSubtitle}>{t(meta.subtitle)}</p>
          </header>

          {section === "general" && <GeneralSection onReplayOnboarding={onReplayOnboarding} />}
          {section === "account" && <AccountSettings />}
          {section === "answers" && (
            <AnswersSection focus={answersFocusOf(focusSection)} onKeyChange={onKeyChange} />
          )}
          {section === "audio" && <AudioSection permissionStatus={permissionStatus} />}
          {section === "transcript" && <TranscriptionSection />}
          {section === "shortcuts" && <ShortcutsSection />}
          {section === "data" && <DataSection />}
          {section === "cloudSync" && <CloudSyncSettings />}
          {section === "licenses" && <NoticesSection />}
        </div>
      </div>
    </div>
  );
}
