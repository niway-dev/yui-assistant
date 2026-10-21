import { useEffect, useState } from "react";
import {
  SUPPORTED_LOCALES,
  isLocale,
  useTranslations,
  type MessageKey,
} from "@invisible-assistant/i18n";
import {
  AUDIO_MODES,
  CLOUD_ANSWERS_AVAILABLE,
  CURRENT_SETUP_VERSION,
  PERMISSION_KINDS,
  REASONING_MODES,
  THEME_PREFERENCES,
  TRANSCRIPTION_MODES,
  isAudioMode,
  isAvailableReasoningMode,
  isImplementedTranscriptionMode,
  isThemePreference,
  isTranscriptionMode,
  type CaptureDisplayOption,
  type PermissionStatus,
  type TranscriptionMode,
} from "@shared/types";
import { AccountSettings } from "@renderer/features/account/account-settings";
import { useCaptureVisibility } from "@renderer/app/capture-visibility-context";
import { useClickThrough } from "@renderer/app/click-through-context";
import { useSettings } from "@renderer/app/settings-store";
import { PERMISSION_STATUS_LABEL_KEY } from "@renderer/features/onboarding/permission-status-label";
import { Button } from "@renderer/ui/button";
import { Card } from "@renderer/ui/card";
import { Select, SelectOption } from "@renderer/ui/select";
import { ApiKeyRow } from "./api-key-row";
import { ANTHROPIC_KEY_API, GEMINI_KEY_API, OPENAI_KEY_API } from "./api-key-apis";
import { LanguageModelSection } from "./language-model-section";
import { TranscriptionEngineSection } from "./transcription-engine-section";
import { ShortcutsSection } from "./shortcuts-section";
import { UpdatesSection } from "@renderer/features/updates/updates-section";
import styles from "./settings.module.css";

/** Message keys, mapped explicitly so a new value fails to compile until translated. */
const LOCALE_LABEL = { en: "language.en", es: "language.es" } as const;
const THEME_LABEL = {
  system: "settings.themeSystem",
  light: "settings.themeLight",
  dark: "settings.themeDark",
} as const;
const AUDIO_MODE_LABEL = {
  system: "settings.audioModeSystem",
  microphone: "settings.audioModeMicrophone",
  both: "settings.audioModeBoth",
} as const;
const PERMISSION_LABEL = {
  microphone: "permissions.microphone",
  screen: "permissions.screen",
} as const;
const TRANSCRIPTION_MODE_LABEL = {
  "local-parakeet": "settings.transcriptionModeLocalParakeet",
  "gemini-live": "settings.transcriptionModeGeminiLive",
} as const satisfies Record<TranscriptionMode, MessageKey>;
const REASONING_MODE_LABEL = {
  gemini: "settings.reasoningModeGemini",
  openai: "settings.reasoningModeOpenai",
  anthropic: "settings.reasoningModeAnthropic",
  "local-llama": "settings.reasoningModeLocalLlama",
} as const;

/**
 * The reasoning-mode options, for the answers and the recap selects alike. A
 * cloud mode is listed but disabled with "Coming soon" until cloud answers ship
 * (ADR-0068), the same way Light theme and `gemini-live` are drawn: a stated
 * constraint, not a missing control. Main refuses one that arrives anyway.
 *
 * A function, not a component: `Select` reads its direct children to draw the
 * list, so the options must be elements it can see, not a component that
 * renders them.
 */
function reasoningModeOptions(t: (key: MessageKey) => string) {
  return REASONING_MODES.map((mode) => {
    const available = isAvailableReasoningMode(mode);
    return (
      <SelectOption key={mode} value={mode} disabled={!available}>
        {available
          ? t(REASONING_MODE_LABEL[mode])
          : `${t(REASONING_MODE_LABEL[mode])} — ${t("common.comingSoon")}`}
      </SelectOption>
    );
  });
}

/** `""` stands for "primary display" (`captureDisplayId: null`) — a select's values are always strings, so `null` needs a real sentinel rather than being unrepresentable. */
const PRIMARY_DISPLAY_VALUE = "";

/**
 * The page's own section nav, in the order it lists them. One group renders
 * at a time — with this many cards, a single scrolling column buried
 * whatever a person came for.
 */
const SETTINGS_GROUPS = [
  "general",
  "account",
  "capture",
  "transcription",
  "reasoning",
  "permissions",
  "shortcuts",
] as const;
type SettingsGroup = (typeof SETTINGS_GROUPS)[number];

/** Nav label per group — `Record` so a new group fails to compile until it gets one. */
const GROUP_LABEL_KEY: Record<SettingsGroup, MessageKey> = {
  general: "settings.groupGeneral",
  account: "settings.groupAccount",
  capture: "settings.groupCapture",
  transcription: "settings.groupTranscription",
  reasoning: "settings.groupReasoning",
  permissions: "settings.groupPermissions",
  shortcuts: "settings.groupShortcuts",
};

/** A row another screen can send a person straight to — Home's "Add a key" names the Gemini key row. */
export type SettingsSection = "geminiKey" | "openaiKey" | "anthropicKey" | "localModel";

/** The group each linkable row lives in — the link must open it before it can scroll to it. */
const SECTION_GROUP: Record<SettingsSection, SettingsGroup> = {
  geminiKey: "reasoning",
  openaiKey: "reasoning",
  anthropicKey: "reasoning",
  localModel: "reasoning",
};

export interface SettingsPageProps {
  /** Re-triggers the same first-run flow, from Settings (`docs/execution-plan.md` Phase 4). */
  onReplayOnboarding: () => void;
  /** Scrolled into view and focused once, on mount, when a link from another screen named it. */
  focusSection?: SettingsSection | null;
}

export function SettingsPage({ onReplayOnboarding, focusSection = null }: SettingsPageProps) {
  const t = useTranslations();
  const {
    settings,
    setLocale,
    setTheme,
    setAudioMode,
    setCaptureDisplayId,
    setTranscriptionMode,
    setReasoningMode,
    setRecapReasoningMode,
  } = useSettings();
  const { captureVisible, canHide, setCaptureVisible } = useCaptureVisibility();
  const { clickThroughEnabled, setClickThroughEnabled } = useClickThrough();
  const [group, setGroup] = useState<SettingsGroup>(
    focusSection ? SECTION_GROUP[focusSection] : "general",
  );
  const [displays, setDisplays] = useState<CaptureDisplayOption[]>([]);
  const [permissionStatus, setPermissionStatus] = useState<PermissionStatus | null>(null);
  useEffect(() => {
    void window.api.capture.listDisplays().then(setDisplays);
    void window.api.permissions.check().then(setPermissionStatus);
  }, []);

  return (
    <div className={styles.layout}>
      <nav className={styles.groupNav} aria-label={t("settings.groupsNavLabel")}>
        {SETTINGS_GROUPS.map((candidate) => {
          const active = candidate === group;
          return (
            <button
              key={candidate}
              type="button"
              className={[styles.groupNavItem, active && styles.groupNavItemActive]
                .filter(Boolean)
                .join(" ")}
              aria-current={active ? "true" : undefined}
              onClick={() => setGroup(candidate)}
            >
              {t(GROUP_LABEL_KEY[candidate])}
            </button>
          );
        })}
      </nav>

      <div className={styles.groupContent}>
        {group === "general" && (
          <>
            <Card title={t("settings.title")} description={t("settings.description")}>
              {/* NIW2-81: the guided setup is reopened from here, prefilled with
                the saved defaults. Its status reads `setupVersion` — never
                `hasCompletedOnboarding`, which a person who only saw the old
                permission screens (or pressed Skip) also has. */}
              <div className={styles.row} data-testid="setup-status-row">
                <div>
                  <div className={styles.label}>{t("settings.setupStatus")}</div>
                  <p className={styles.hint}>
                    {settings.setupVersion >= CURRENT_SETUP_VERSION
                      ? t("settings.setupStatusDone")
                      : t("settings.setupStatusNotDone")}
                  </p>
                  <p className={styles.hint}>{t("settings.redoOnboardingHint")}</p>
                </div>
                <Button type="button" variant="secondary" onClick={onReplayOnboarding}>
                  {t("settings.redoOnboarding")}
                </Button>
              </div>

              <div className={styles.row}>
                <div>
                  <div className={styles.label}>{t("language.label")}</div>
                  <p className={styles.hint}>{t("settings.languageHint")}</p>
                </div>
                <Select
                  value={settings.locale}
                  aria-label={t("language.label")}
                  onChange={(event) => {
                    const next = event.target.value;
                    if (isLocale(next)) void setLocale(next);
                  }}
                >
                  {SUPPORTED_LOCALES.map((locale) => (
                    <option key={locale} value={locale}>
                      {t(LOCALE_LABEL[locale])}
                    </option>
                  ))}
                </Select>
              </div>

              {/* The control stays, and says why it does not do what it looks like
                it does. The overlay is dark by design (doc §1): a translucent
                light surface is unreadable over a video call, which is the one
                case this product exists for. Better a stated constraint than a
                missing control users hunt for — so Light is drawn, disabled, with
                the reason next to it. What the preference still changes is the OS
                chrome the main process sets from it (`settings.ipc.ts`). */}
              <div className={styles.row}>
                <div>
                  <div className={styles.label}>{t("settings.theme")}</div>
                  <p className={styles.hint}>{t("settings.themeDarkOnly")}</p>
                </div>
                <Select
                  value={settings.theme}
                  aria-label={t("settings.theme")}
                  onChange={(event) => {
                    const next = event.target.value;
                    if (isThemePreference(next)) void setTheme(next);
                  }}
                >
                  {THEME_PREFERENCES.map((theme) => (
                    <option key={theme} value={theme} disabled={theme === "light"}>
                      {theme === "light"
                        ? `${t(THEME_LABEL[theme])} — ${t("settings.themeLightUnavailable")}`
                        : t(THEME_LABEL[theme])}
                    </option>
                  ))}
                </Select>
              </div>

              {/* Manual click-through toggle. The keyboard shortcut that used to
              flip it back was removed (docs/adr/0049-three-global-shortcuts.md);
              the hint says the state is not saved and resets on restart. */}
              <div className={styles.row}>
                <div>
                  <div className={styles.label}>{t("settings.clickThroughTitle")}</div>
                  <p className={styles.hint}>{t("settings.clickThroughHint")}</p>
                </div>
                <input
                  type="checkbox"
                  checked={clickThroughEnabled}
                  aria-label={t("settings.clickThroughTitle")}
                  onChange={(event) => void setClickThroughEnabled(event.target.checked)}
                />
              </div>

              {/* "Visible in screen share" (docs/adr/0066-visible-in-screen-share-is-a-product-mode.md):
              never persisted — this always reads off right after launch,
              whatever a previous session left it as (see
              capture-visibility-context.tsx). The checkbox shows what main
              applied, so on a system that cannot hide it is on and disabled. */}
              <div className={styles.row} data-testid="settings-share-visibility">
                <div>
                  <div className={styles.labelWithBadge}>
                    <span className={styles.label}>{t("settings.shareVisibilityTitle")}</span>
                    {captureVisible && (
                      <span className={styles.onBadge}>{t("settings.shareVisibilityOn")}</span>
                    )}
                  </div>
                  <p className={styles.hint}>
                    {canHide
                      ? t("settings.shareVisibilityHint")
                      : t("settings.shareVisibilityCannotHide")}
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={captureVisible}
                  disabled={!canHide}
                  aria-label={t("settings.shareVisibilityTitle")}
                  onChange={(event) => void setCaptureVisible(event.target.checked)}
                />
              </div>
            </Card>
            <UpdatesSection />
          </>
        )}

        {group === "capture" && (
          <Card title={t("capture.title")} description={t("settings.audioModeHint")}>
            <div className={styles.row}>
              <div>
                <div className={styles.label}>{t("settings.audioMode")}</div>
                <p className={styles.hint}>{t("settings.audioModeHint")}</p>
              </div>
              <Select
                value={settings.audioMode}
                aria-label={t("settings.audioMode")}
                onChange={(event) => {
                  const next = event.target.value;
                  if (isAudioMode(next)) void setAudioMode(next);
                }}
              >
                {AUDIO_MODES.map((mode) => (
                  <option key={mode} value={mode}>
                    {t(AUDIO_MODE_LABEL[mode])}
                  </option>
                ))}
              </Select>
            </div>

            {/* 09-reimplementation-reference.md §3: chosen here, never prompted
              for at session start — there is no session-start flow yet (Phases
              6-9), so this is already the only place this preference is ever
              set; see the Phase 4 entry (https://github.com/csdev19/invisible-assistant/blob/f1b179aa46f89f0cd79d9130a8aebabaea537553/docs/progress.md#phase-4--permissions-capture-and-honest-status) for the explicit note. */}
            <div className={styles.row}>
              <div>
                <div className={styles.label}>{t("settings.captureDisplay")}</div>
                <p className={styles.hint}>{t("settings.captureDisplayHint")}</p>
              </div>
              <Select
                value={settings.captureDisplayId ?? PRIMARY_DISPLAY_VALUE}
                aria-label={t("settings.captureDisplay")}
                onChange={(event) => {
                  const next = event.target.value;
                  void setCaptureDisplayId(next === PRIMARY_DISPLAY_VALUE ? null : next);
                }}
              >
                <option value={PRIMARY_DISPLAY_VALUE}>{t("settings.captureDisplayPrimary")}</option>
                {displays.map((display) => (
                  <option key={display.id} value={display.id}>
                    {display.label}
                  </option>
                ))}
              </Select>
            </div>
          </Card>
        )}

        {group === "transcription" && (
          <>
            {/* docs/execution-plan.md Phase 8; D14: transcription is one of two
              independent axes (reasoning is the other, in its own group).
              `gemini-live` runs nothing, so it is listed but disabled, as on
              Home (owner decision 2026-10-13); a stored value is refused when
              a session starts and reads `down` if one ever runs. */}
            <Card
              title={t("settings.transcriptionSectionTitle")}
              description={t("settings.transcriptionSectionHint")}
            >
              <div className={styles.row}>
                <div>
                  <div className={styles.label}>{t("settings.transcriptionMode")}</div>
                  <p className={styles.hint}>{t("settings.transcriptionModeHint")}</p>
                </div>
                <Select
                  value={settings.transcriptionMode}
                  aria-label={t("settings.transcriptionMode")}
                  onChange={(event) => {
                    const next = event.target.value;
                    if (isTranscriptionMode(next)) void setTranscriptionMode(next);
                  }}
                >
                  {TRANSCRIPTION_MODES.map((mode) => (
                    <option
                      key={mode}
                      value={mode}
                      disabled={!isImplementedTranscriptionMode(mode)}
                    >
                      {t(TRANSCRIPTION_MODE_LABEL[mode])}
                    </option>
                  ))}
                </Select>
              </div>
            </Card>

            <TranscriptionEngineSection />
          </>
        )}

        {group === "reasoning" && (
          <>
            {/* docs/execution-plan.md Phase 8; D14: `local-llama` reasoning
              resolves to a real local provider (Phase 11 —
              `main/reasoning/local-provider.ts`), and the
              `<LanguageModelSection>` below is what makes it reachable — but it
              still refuses with a stated reason until a selected model is both
              verified and on disk (Task 7, deferred), because the shipped
              catalog carries no verified entry yet. So this option stays
              selectable rather than disabled: picking it gets an honest
              refusal, not silence — the session-start screen's own
              `local-llama` option (`home-page.tsx`), by contrast, *is* driven
              by real availability, because starting a session is the one place
              a silent, certain-to-refuse choice would cost a person an entire
              call rather than one ask. */}
            <Card
              title={t("settings.reasoningSectionTitle")}
              description={t("settings.reasoningSectionHint")}
            >
              <div className={styles.row}>
                <div>
                  <div className={styles.label}>{t("settings.reasoningMode")}</div>
                  <p className={styles.hint}>{t("settings.reasoningModeHint")}</p>
                </div>
                <Select
                  value={settings.reasoningMode}
                  aria-label={t("settings.reasoningMode")}
                  onChange={(event) => {
                    const next = event.target.value;
                    if (isAvailableReasoningMode(next)) void setReasoningMode(next);
                  }}
                >
                  {reasoningModeOptions(t)}
                </Select>
              </div>

              <div className={styles.row}>
                <div>
                  <div className={styles.label}>{t("settings.recapReasoningMode")}</div>
                  <p className={styles.hint}>{t("settings.recapReasoningModeHint")}</p>
                </div>
                <Select
                  value={settings.recapReasoningMode}
                  aria-label={t("settings.recapReasoningMode")}
                  onChange={(event) => {
                    const next = event.target.value;
                    if (isAvailableReasoningMode(next)) void setRecapReasoningMode(next);
                  }}
                >
                  {reasoningModeOptions(t)}
                </Select>
              </div>

              {!CLOUD_ANSWERS_AVAILABLE && (
                <p className={styles.hint} data-testid="settings-cloud-coming-soon">
                  {t("settings.reasoningCloudComingSoon")}
                </p>
              )}

              <ApiKeyRow
                id="gemini"
                api={GEMINI_KEY_API}
                titleKey="settings.geminiApiKeyTitle"
                hintKey="settings.geminiApiKeyHint"
                focus={focusSection === "geminiKey"}
                comingSoon={!CLOUD_ANSWERS_AVAILABLE}
              />
              <ApiKeyRow
                id="openai"
                api={OPENAI_KEY_API}
                titleKey="settings.openaiApiKeyTitle"
                hintKey="settings.openaiApiKeyHint"
                focus={focusSection === "openaiKey"}
                comingSoon={!CLOUD_ANSWERS_AVAILABLE}
              />
              <ApiKeyRow
                id="anthropic"
                api={ANTHROPIC_KEY_API}
                titleKey="settings.anthropicApiKeyTitle"
                hintKey="settings.anthropicApiKeyHint"
                focus={focusSection === "anthropicKey"}
                comingSoon={!CLOUD_ANSWERS_AVAILABLE}
              />
            </Card>

            <LanguageModelSection />
          </>
        )}

        {group === "permissions" && (
          <Card
            title={t("settings.permissionsSectionTitle")}
            description={t("settings.permissionsSectionHint")}
          >
            {PERMISSION_KINDS.map((kind) => (
              <div className={styles.row} key={kind}>
                <div className={styles.label}>{t(PERMISSION_LABEL[kind])}</div>
                <span className={styles.accelerator}>
                  {permissionStatus ? t(PERMISSION_STATUS_LABEL_KEY[permissionStatus[kind]]) : "…"}
                </span>
              </div>
            ))}
          </Card>
        )}

        {group === "account" && <AccountSettings />}

        {group === "shortcuts" && <ShortcutsSection />}
      </div>
    </div>
  );
}
