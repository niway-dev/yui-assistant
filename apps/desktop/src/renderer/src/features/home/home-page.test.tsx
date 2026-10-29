import { DEFAULT_LLM_MODEL_ID, LLM_CATALOG } from "@shared/types";
import { DEFAULT_GEMINI_MODEL_ID } from "@invisible-assistant/overlay-core/reasoning-selection";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import {
  llmCatalogEntry,
  selectionFromReasoningMode,
  type AnswerPreferences,
  type AppSettings,
  type ModelEntry,
  type ReasoningMode,
} from "@shared/types";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS, renderWithProviders } from "@renderer/test/render";
import { HomePage, type HomePageProps } from "./home-page";

/** `renderWithProviders` always renders in `en` — read the engine-option
 * labels through the same catalog the component does, rather than
 * hardcoding English copy a second time, so a future wording change cannot
 * silently pass a stale test. */
const t = messages.en.home;

function requireLlm(id: string): ModelEntry {
  const entry = llmCatalogEntry(id);
  if (!entry) throw new Error(`home-page.test.tsx: catalog is missing "${id}"`);
  return entry;
}

/** Answer preferences for a legacy mode: BYOK for a cloud one, LOCAL on the given catalog id for `local-llama`. */
function answersFor(mode: ReasoningMode): AnswerPreferences {
  return {
    version: 1,
    ...selectionFromReasoningMode(mode, DEFAULT_LLM_MODEL_ID),
    localModelId: DEFAULT_LLM_MODEL_ID,
  };
}

const PRIMARY = {
  id: "1",
  label: "Display 1 (1920×1080)",
  isPrimary: true,
  width: 1920,
  height: 1080,
  name: "Display 1",
  scaleFactor: 1,
  internal: false,
};

const DISPLAY = {
  id: "7",
  label: "Display 2 — Dell U2723",
  isPrimary: false,
  width: 2560,
  height: 1440,
  name: "Dell U2723",
  scaleFactor: 1,
  internal: false,
};

/** `deriveProfileSlug("Acme — renewal call")` — the fake seeds profiles by name only, so this
 * is the real slug `session.start` receives, not a hand-picked one. */
const ACME_SLUG = "acme-renewal-call";

function renderHome(
  props: Partial<HomePageProps> = {},
  options: { captureVisible?: boolean; settings?: AppSettings } = {},
) {
  const onOpenSettings = props.onOpenSettings ?? vi.fn();
  const onOpenHistory = props.onOpenHistory ?? vi.fn();
  const onOpenProfiles = props.onOpenProfiles ?? vi.fn();
  const onOpenSetup = props.onOpenSetup ?? vi.fn();
  renderWithProviders(
    <HomePage
      onOpenSettings={onOpenSettings}
      onOpenHistory={onOpenHistory}
      onOpenProfiles={onOpenProfiles}
      onOpenSetup={onOpenSetup}
    />,
    options.settings ?? DEFAULT_SETTINGS,
    options.captureVisible ?? false,
  );
  return { onOpenSettings, onOpenHistory, onOpenProfiles, onOpenSetup };
}

afterEach(() => vi.restoreAllMocks());

const SLOW_NOTE = messages.en.languageModel.slowNote;

describe("HomePage", () => {
  it("asks who the call is with, with New and Start, and no capture or engine controls", async () => {
    installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
    renderHome();

    expect(screen.getByRole("heading", { name: "Who are you meeting?" })).toBeInTheDocument();
    expect(screen.getByText(t.descriptionMany)).toBeInTheDocument();
    await screen.findByRole("button", { name: /^Acme — renewal call/ });
    expect(screen.getByRole("button", { name: t.new })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start session" })).toHaveAttribute(
      "aria-keyshortcuts",
      "Meta+Enter",
    );
    // The defaults live in Settings now (ADR-0018 already wrote them there).
    expect(screen.queryByRole("button", { name: "This Mac" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(t.transcriptModel)).not.toBeInTheDocument();
  });

  describe("the greeting", () => {
    const SIGNED_IN = {
      canKeepSignIn: true,
      state: {
        status: "signed-in" as const,
        user: { email: "ana@example.com", name: "Ana Quispe" },
        entitlements: {
          plan: null,
          cloud: { status: "untracked" as const },
        },
      },
    };

    it("greets the signed-in person by first name, by the time of day", async () => {
      vi.spyOn(Date.prototype, "getHours").mockReturnValue(20);
      installFakeApi({ profiles: [{ name: "Acme — renewal call" }], account: SIGNED_IN });
      renderHome();

      await waitFor(() =>
        expect(screen.getByTestId("home-greeting")).toHaveTextContent("Good evening, Ana."),
      );
    });

    it("greets with the time of day alone while signed out", async () => {
      vi.spyOn(Date.prototype, "getHours").mockReturnValue(9);
      installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
      renderHome();

      await screen.findByRole("button", { name: /^Acme — renewal call/ });
      expect(screen.getByTestId("home-greeting")).toHaveTextContent("Good morning.");
    });
  });

  describe("profile icons", () => {
    it("draws each card's stored icon, the default for one it does not know, and a hint on New profile", async () => {
      installFakeApi({
        profiles: [
          { name: "Interview", icon: "briefcase" },
          { name: "Hand-edited", icon: "unicorn" },
        ],
      });
      renderHome();

      const interview = await screen.findByRole("button", { name: /^Interview/ });
      expect(interview.querySelector("[data-profile-icon]")).toHaveAttribute(
        "data-profile-icon",
        "briefcase",
      );
      const edited = screen.getByRole("button", { name: /^Hand-edited/ });
      expect(edited.querySelector("[data-profile-icon]")).toHaveAttribute(
        "data-profile-icon",
        "folder",
      );
      expect(screen.getByText(t.newProfileCardHint)).toBeInTheDocument();
    });

    it("draws the icon on the list rows too, past three profiles", async () => {
      installFakeApi({
        profiles: [
          { name: "Interview", icon: "briefcase" },
          { name: "Standup" },
          { name: "Study", icon: "graduation-cap" },
          { name: "Sales" },
        ],
      });
      renderHome();

      const study = await screen.findByRole("button", { name: /^Study/ });
      expect(study.querySelector("[data-profile-icon]")).toHaveAttribute(
        "data-profile-icon",
        "graduation-cap",
      );
    });
  });

  it("'New' opens Profiles on its create form", async () => {
    const user = userEvent.setup();
    installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
    const { onOpenProfiles } = renderHome();

    await user.click(screen.getByRole("button", { name: t.new }));
    expect(onOpenProfiles).toHaveBeenCalledWith({ create: true });
  });

  it("explains profile, call and history on demand, and opens it by itself when there is no profile", async () => {
    const user = userEvent.setup();
    installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
    renderHome();

    await screen.findByRole("button", { name: /^Acme — renewal call/ });
    expect(screen.queryByText(t.howHistoryBody)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.howTitle }));
    expect(screen.getByText(t.howHistoryBody)).toBeInTheDocument();
  });

  it("opens the explanation for someone with no profile yet", async () => {
    installFakeApi();
    renderHome();
    expect(await screen.findByText(t.howHistoryBody)).toBeInTheDocument();
  });

  it("starts the call with ⌘⏎", async () => {
    const state = installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
    renderHome();

    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Start session" })).toBeEnabled(),
    );
    fireEvent.keyDown(window, { key: "Enter", metaKey: true });
    await waitFor(() => expect(state.sessionStarts.at(-1)?.profileSlug).toBe(ACME_SLUG));
  });

  describe("what Yui will bring", () => {
    it("lists the selected profile's checklist lines and note names", async () => {
      installFakeApi({
        profiles: [
          {
            name: "Acme — renewal call",
            notes: [
              { filename: "pricing-tiers.md", content: "a" },
              { filename: "security-faq.md", content: "b" },
            ],
            checklistText: "- Ask about budget\n- [ ] Confirm timeline\n\n",
          },
        ],
      });
      renderHome();

      const panel = await screen.findByRole("region", { name: t.bringTitle });
      expect(await within(panel).findByText("Ask about budget")).toBeInTheDocument();
      expect(within(panel).getByText("Confirm timeline")).toBeInTheDocument();
      expect(within(panel).getByText("Checklist · 2")).toBeInTheDocument();
      expect(within(panel).getByText("pricing-tiers.md")).toBeInTheDocument();
      expect(within(panel).getByText("security-faq.md")).toBeInTheDocument();
    });

    it("says so when the profile has neither", async () => {
      installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
      renderHome();

      const panel = await screen.findByRole("region", { name: t.bringTitle });
      expect(await within(panel).findByText(t.noChecklist)).toBeInTheDocument();
      expect(within(panel).getByText(t.noNotes)).toBeInTheDocument();
    });

    it("draws no 'Left open' column while nothing produces those items", async () => {
      installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
      renderHome();

      await screen.findByRole("region", { name: t.bringTitle });
      expect(screen.queryByText(/^Left open/)).not.toBeInTheDocument();
    });

    it("'Edit profile' opens Profiles", async () => {
      const user = userEvent.setup();
      installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
      const { onOpenProfiles } = renderHome();

      await user.click(await screen.findByRole("button", { name: t.editProfile }));
      expect(onOpenProfiles).toHaveBeenCalledWith();
    });

    it("is replaced by the quick call's note when the quick call is picked", async () => {
      const user = userEvent.setup();
      installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
      renderHome();

      await screen.findByRole("region", { name: t.bringTitle });
      await user.click(screen.getByRole("button", { name: /^Quick call/ }));
      expect(screen.getByText(t.quickCallNote)).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: t.bringTitle })).not.toBeInTheDocument();
    });
  });

  describe("what the call runs with", () => {
    it("states the defaults it will use and links to Settings", async () => {
      const user = userEvent.setup();
      installFakeApi({ displays: [PRIMARY, DISPLAY] });
      const { onOpenSettings } = renderHome();

      expect(await screen.findByText("Display 1 (1920×1080)")).toBeInTheDocument();
      expect(screen.getByTestId("home-tile-audio")).toHaveTextContent(
        `${t.audioSummaryBoth} · ${t.audioNotSaving}`,
      );
      expect(screen.getByText(`Gemini · ${DEFAULT_GEMINI_MODEL_ID}`)).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: t.allSettings }));
      expect(onOpenSettings).toHaveBeenCalledWith();
    });

    it("the Audio tile says 'saving' when the saved-audio switch is on", async () => {
      installFakeApi();
      renderHome({}, { settings: { ...DEFAULT_SETTINGS, saveCallAudio: true } });

      await waitFor(() =>
        expect(screen.getByTestId("home-tile-audio")).toHaveTextContent(
          "Mic + call audio · saving",
        ),
      );
      // Red is reserved for "audio is being kept": only the word says it.
      expect(screen.getByTestId("home-tile-audio-saving")).toHaveAttribute("data-saving", "true");
    });

    it("the Audio tile says 'not saving' for a profile set to Never although the global switch is on", async () => {
      installFakeApi({ profiles: [{ name: "Acme — renewal call", audioSaving: "never" }] });
      renderHome({}, { settings: { ...DEFAULT_SETTINGS, saveCallAudio: true } });

      await waitFor(() =>
        expect(screen.getByTestId("home-tile-audio")).toHaveTextContent(
          "Mic + call audio · not saving",
        ),
      );
      expect(screen.getByTestId("home-tile-audio-saving")).toHaveAttribute("data-saving", "false");
    });

    it("next to answers on this Mac, says what local costs", async () => {
      installFakeApi();
      renderHome({}, { settings: { ...DEFAULT_SETTINGS, answers: answersFor("local-llama") } });

      expect(await screen.findByText(/^This Mac · /)).toBeInTheDocument();
      expect(screen.getByTestId("home-local-slow-note")).toHaveTextContent(SLOW_NOTE);
      expect(screen.getByTestId("home-local-slow-note")).not.toHaveTextContent(/coming soon/i);
    });

    it("says nothing about local speed while a call would answer in the cloud", async () => {
      installFakeApi({ geminiHasKey: true });
      renderHome();

      await screen.findByText(t.thisCallUses);
      expect(screen.queryByTestId("home-local-slow-note")).not.toBeInTheDocument();
    });

    it("says a confidential profile keeps answers on this Mac against a cloud default", async () => {
      installFakeApi({ profiles: [{ name: "Acme — renewal call", confidential: true }] });
      renderHome();

      expect(await screen.findByText(t.profileAnswersLocal)).toBeInTheDocument();
      expect(screen.getByText(/^This Mac · /)).toBeInTheDocument();
    });

    it("a stored coming-soon choice reads as this Mac, with no profile chip", async () => {
      installFakeApi();
      renderHome(
        {},
        {
          settings: {
            ...DEFAULT_SETTINGS,
            answers: {
              version: 1,
              tier: "CLOUD",
              vendor: "YUI",
              modelId: "yui-cloud",
              localModelId: DEFAULT_LLM_MODEL_ID,
            },
          },
        },
      );

      expect(await screen.findByText(/^This Mac · /)).toBeInTheDocument();
      expect(screen.queryByText(t.profileAnswersLocal)).toBeNull();
    });

    it("keeps a cloud default in the cloud when the profile only names a local model", async () => {
      // Main resolves it so: a profile's model picks the model inside the mode
      // that applies, and only `confidential` forces this Mac (ADR-0015).
      installFakeApi({
        profiles: [{ name: "Acme — renewal call", model: LLM_CATALOG.models[0]!.id }],
      });
      renderHome();

      expect(await screen.findByText(`Gemini · ${DEFAULT_GEMINI_MODEL_ID}`)).toBeInTheDocument();
      expect(screen.queryByText(t.profileAnswersLocal)).toBeNull();
    });

    it("the Answers tile names Anthropic · claude-sonnet-5-5 for BYOK/ANTHROPIC", async () => {
      installFakeApi({ anthropicHasKey: true });
      renderHome({}, { settings: { ...DEFAULT_SETTINGS, answers: answersFor("anthropic") } });

      expect(await screen.findByText("Anthropic · claude-sonnet-5-5")).toBeInTheDocument();
      expect(screen.queryByText(/coming soon/i)).toBeNull();
    });

    it("warns 'No Anthropic key on this Mac yet' before Start when BYOK/ANTHROPIC has no key", async () => {
      installFakeApi({ anthropicHasKey: false });
      renderHome({}, { settings: { ...DEFAULT_SETTINGS, answers: answersFor("anthropic") } });

      expect(await screen.findByText(t.answerNoAnthropicKey)).toBeInTheDocument();
      expect(t.answerNoAnthropicKey).toMatch(/No Anthropic key on this Mac yet/);
      expect(screen.getByTestId("home-answer-warning")).toBeInTheDocument();
    });

    it("a confidential profile forces the footer to this Mac", async () => {
      installFakeApi({
        anthropicHasKey: false,
        profiles: [{ name: "Acme — renewal call", confidential: true }],
      });
      renderHome({}, { settings: { ...DEFAULT_SETTINGS, answers: answersFor("anthropic") } });

      expect(await screen.findByText(/^This Mac · /)).toBeInTheDocument();
      expect(screen.getByText(t.profileAnswersLocal)).toBeInTheDocument();
      expect(screen.queryByText(/^Gemini · |^OpenAI · |^Anthropic · /)).toBeNull();
      expect(screen.queryByText(t.answerNoAnthropicKey)).toBeNull();
    });

    it("each tile opens the Settings section its default lives in", async () => {
      const user = userEvent.setup();
      installFakeApi();
      const { onOpenSettings } = renderHome();

      await user.click(await screen.findByTestId("home-tile-audio"));
      expect(onOpenSettings).toHaveBeenLastCalledWith("audio");
      await user.click(screen.getByTestId("home-tile-screen"));
      expect(onOpenSettings).toHaveBeenLastCalledWith("audio");
      await user.click(screen.getByTestId("home-tile-answers"));
      expect(onOpenSettings).toHaveBeenLastCalledWith("answers");
      await user.click(screen.getByTestId("home-share-fact"));
      expect(onOpenSettings).toHaveBeenLastCalledWith("general");
    });

    it("the Audio tile turns amber while the microphone permission is missing, and the Screen tile stays ready", async () => {
      installFakeApi({ permissionStatus: { microphone: "denied", screen: "granted" } });
      renderHome();

      await waitFor(() =>
        expect(screen.getByTestId("home-tile-audio")).toHaveAttribute("data-tone", "warn"),
      );
      expect(screen.getByTestId("home-tile-screen")).toHaveAttribute("data-tone", "ok");
    });

    it("the Answers tile turns amber when the chosen vendor has no key", async () => {
      installFakeApi({ openaiHasKey: false });
      renderHome({}, { settings: { ...DEFAULT_SETTINGS, answers: answersFor("openai") } });

      await waitFor(() =>
        expect(screen.getByTestId("home-tile-answers")).toHaveAttribute("data-tone", "warn"),
      );
    });

    it("points a missing OpenAI key at its own Settings row", async () => {
      const user = userEvent.setup();
      installFakeApi({ openaiHasKey: false });
      const { onOpenSettings } = renderHome(
        {},
        { settings: { ...DEFAULT_SETTINGS, answers: answersFor("openai") } },
      );

      expect(await screen.findByText(t.answerNoOpenaiKey)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: t.answerAddKey }));
      expect(onOpenSettings).toHaveBeenCalledWith("openaiKey");
    });

    it("says nothing about a key when one is stored", async () => {
      installFakeApi({ geminiHasKey: true });
      renderHome();

      await screen.findByText(t.thisCallUses);
      await waitFor(() =>
        expect(screen.queryByTestId("home-answer-warning")).not.toBeInTheDocument(),
      );
    });
  });

  it("starts a session with the stored settings and shows 'Preparing…' while pending", async () => {
    const state = installFakeApi({
      profiles: [{ name: "Acme — renewal call" }],
      displays: [DISPLAY],
    });
    renderHome();

    const startButton = await screen.findByRole("button", { name: "Start session" });
    await waitFor(() => expect(startButton).toBeEnabled());
    fireEvent.click(startButton);

    expect(screen.getByText("Preparing…")).toBeInTheDocument();

    await waitFor(() =>
      expect(state.sessionStarts.at(-1)).toEqual({
        profileSlug: ACME_SLUG,
        settings: {
          audioMode: DEFAULT_SETTINGS.audioMode,
          captureDisplayId: "7",
          transcriptionMode: "local-parakeet",
          answers: DEFAULT_SETTINGS.answers,
          saveCallAudio: false,
        },
      }),
    );
  });

  describe("Start solo", () => {
    async function clickStartSolo(): Promise<void> {
      const button = await screen.findByTestId("home-start-solo");
      await waitFor(() => expect(button).toBeEnabled());
      fireEvent.click(button);
    }

    it("starts the selected profile with kind solo", async () => {
      const state = installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        displays: [DISPLAY],
      });
      renderHome();
      expect(await screen.findByTestId("home-start-solo")).toHaveTextContent(t.startSolo);

      await clickStartSolo();

      await waitFor(() =>
        expect(state.sessionStarts.at(-1)).toMatchObject({
          profileSlug: ACME_SLUG,
          settings: { kind: "solo" },
        }),
      );
    });

    it("is disabled while Start is", async () => {
      installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        permissionStatus: { microphone: "denied", screen: "granted" },
      });
      renderHome();

      await screen.findByTestId("home-start-blocked");
      expect(screen.getByTestId("home-start-solo")).toBeDisabled();
    });

    it("asks first while visible in screen share, and Cancel starts nothing", async () => {
      const state = installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        captureVisible: true,
      });
      renderHome({}, { captureVisible: true });

      await clickStartSolo();
      const dialog = screen.getByTestId("visible-start-dialog");
      fireEvent.click(within(dialog).getByRole("button", { name: t.visibleStartCancel }));

      expect(screen.queryByTestId("visible-start-dialog")).not.toBeInTheDocument();
      expect(state.sessionStarts).toEqual([]);
    });

    it("starts solo, not a call, once the visible-start dialog is confirmed", async () => {
      const state = installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        captureVisible: true,
      });
      renderHome({}, { captureVisible: true });

      await clickStartSolo();
      fireEvent.click(screen.getByRole("button", { name: t.visibleStartConfirm }));

      await waitFor(() =>
        expect(state.sessionStarts.at(-1)?.settings).toMatchObject({ kind: "solo" }),
      );
    });

    it("cancelling a solo start does not leak solo into the next Start", async () => {
      const state = installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        captureVisible: true,
      });
      renderHome({}, { captureVisible: true });

      await clickStartSolo();
      const dialog = screen.getByTestId("visible-start-dialog");
      fireEvent.click(within(dialog).getByRole("button", { name: t.visibleStartCancel }));
      expect(state.sessionStarts).toEqual([]);

      const start = await screen.findByRole("button", { name: "Start session" });
      await waitFor(() => expect(start).toBeEnabled());
      fireEvent.click(start);
      fireEvent.click(screen.getByRole("button", { name: t.visibleStartConfirm }));

      await waitFor(() => expect(state.sessionStarts).toHaveLength(1));
      expect(state.sessionStarts.at(-1)?.settings).not.toHaveProperty("kind");
    });

    it("leaves ⌘⏎ on the primary Start: kind call, no kind recorded", async () => {
      const state = installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
      renderHome();
      await waitFor(() => expect(screen.getByTestId("home-start-solo")).toBeEnabled());

      fireEvent.keyDown(window, { key: "Enter", metaKey: true });

      await waitFor(() => expect(state.sessionStarts.at(-1)?.profileSlug).toBe(ACME_SLUG));
      expect(state.sessionStarts.at(-1)?.settings).not.toHaveProperty("kind");
    });
  });

  /**
   * The setup wizard lets a person continue past a missing permission or
   * download because Start waits for real readiness here.
   */
  describe("Start readiness", () => {
    it("disables Start with the reason when a permission is missing, and Fix in setup opens the wizard", async () => {
      const user = userEvent.setup();
      installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        permissionStatus: { microphone: "denied", screen: "granted" },
      });
      const { onOpenSetup } = renderHome();

      const blocked = await screen.findByTestId("home-start-blocked");
      await waitFor(() => expect(blocked).toHaveTextContent(t.startBlockedMicrophone));
      expect(screen.getByRole("button", { name: "Start session" })).toBeDisabled();

      await user.click(within(blocked).getByRole("button", { name: t.fixInSetup }));
      expect(onOpenSetup).toHaveBeenCalledTimes(1);
    });

    it("names the screen permission when only that one is missing, for a quick call too", async () => {
      installFakeApi({ permissionStatus: { microphone: "granted", screen: "not-determined" } });
      renderHome();

      await waitFor(() =>
        expect(screen.getByTestId("home-start-blocked")).toHaveTextContent(t.startBlockedScreen),
      );
      expect(screen.getByRole("button", { name: t.quickCallStart })).toBeDisabled();
    });

    it("disables Start when the transcription model is not on disk", async () => {
      installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        transcriptionEngines: [{ mode: "local-parakeet", installed: false }],
      });
      renderHome();

      await waitFor(() =>
        expect(screen.getByTestId("home-start-blocked")).toHaveTextContent(t.startBlockedModel),
      );
      expect(screen.getByRole("button", { name: "Start session" })).toBeDisabled();
    });

    it("enables Start, with no reason, once permissions and the model are ready", async () => {
      installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
      renderHome();

      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Start session" })).toBeEnabled(),
      );
      expect(screen.queryByTestId("home-start-blocked")).not.toBeInTheDocument();
    });
  });

  /**
   * `SessionProvider.start` catches a failed `session:start` into
   * `useSession().error` rather than throwing (session-context.tsx). Home is
   * the only surface that presses Start, so Home is the only place that
   * message can appear — without this the person presses Start, the button
   * comes back enabled, and nothing anywhere says why nothing happened.
   */
  it("shows main's own reason when starting a session fails, and leaves Start usable", async () => {
    installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
    vi.spyOn(window.api.session, "start").mockRejectedValue(
      new Error("profile folder is not readable"),
    );
    renderHome();

    const startButton = await screen.findByRole("button", { name: "Start session" });
    await waitFor(() => expect(startButton).toBeEnabled());
    fireEvent.click(startButton);

    // Verbatim from main — this text is never assembled from a message key.
    expect(await screen.findByText("profile folder is not readable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start session" })).toBeEnabled();
  });

  /**
   * Owner decision (2026-10-13): a session never starts on `gemini-live`. A
   * draft can still inherit it from a Settings value stored before the option
   * was disabled; Start says why it will not start, instead of starting a
   * session that looks like it listens.
   */
  it("refuses to start a draft whose transcription mode has no engine, with the reason", async () => {
    const state = installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
    renderHome({}, { settings: { ...DEFAULT_SETTINGS, transcriptionMode: "gemini-live" } });

    const startButton = await screen.findByRole("button", { name: "Start session" });
    await waitFor(() => expect(startButton).toBeEnabled());
    fireEvent.click(startButton);

    expect(await screen.findByText(messages.en.home.transcriptNotBuiltRefusal)).toBeInTheDocument();
    expect(state.sessionStarts).toEqual([]);
  });

  describe("the transcription engine", () => {
    it("records no transcription model id, because there is nothing to choose", async () => {
      // The engine ships one checkpoint (ADR-0022), so a new session's record
      // carries the engine and no model id — the field only survives on
      // `SessionSettings` for records written before ADR-0025.
      const api = installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
      renderHome();

      // Profiles load asynchronously and Start stays disabled until one is
      // resolved; a click on the disabled button is silently dropped. Wait
      // for the button itself — the engine select renders before the profile.
      const startButton = await screen.findByRole("button", { name: "Start session" });
      await waitFor(() => expect(startButton).toBeEnabled());
      fireEvent.click(startButton);
      await waitFor(() => expect(api.sessionStarts.at(-1)).toBeDefined());
      expect(api.sessionStarts.at(-1)?.settings).toMatchObject({
        transcriptionMode: "local-parakeet",
      });
      expect(api.sessionStarts.at(-1)?.settings?.transcriptionModelId).toBeUndefined();
    });
  });

  describe("the Gemini key", () => {
    it("with no key, the Answers note says so and 'Add a key' opens Settings on that row", async () => {
      const user = userEvent.setup();
      installFakeApi({ geminiHasKey: false });
      const { onOpenSettings } = renderHome();

      expect(await screen.findByText(t.answerNoKey)).toBeInTheDocument();
      expect(screen.queryByText(t.answerModelHint)).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: t.answerAddKey }));
      expect(onOpenSettings).toHaveBeenCalledWith("geminiKey");
    });
  });

  describe("the local model", () => {
    const LOCAL_SETTINGS: AppSettings = { ...DEFAULT_SETTINGS, answers: answersFor("local-llama") };

    // P2-c (review): the seeded default is not installed. The note says so —
    // the same pattern as the "no Gemini key" note — and Start stays
    // enabled; a session still transcribes even though a local Ask would
    // fail.
    it("with the default local model not installed, the Answers note says so and Start stays enabled", async () => {
      installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        llmModels: [
          { entry: requireLlm(LOCAL_SETTINGS.answers.modelId), onDisk: false, ready: false },
        ],
      });
      renderHome({}, { settings: LOCAL_SETTINGS });

      expect(await screen.findByText(t.answerModelNotInstalled)).toBeInTheDocument();
      expect(screen.queryByText(t.answerModelHint)).not.toBeInTheDocument();
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Start session" })).toBeEnabled(),
      );
    });
  });

  describe("screen-share visibility", () => {
    const share = messages.en.shareVisibility;

    /** ADR-0066: a call started while visible shows in the share from its first second. */
    describe("starting while visible asks first", () => {
      const home = messages.en.home;

      async function clickStart(): Promise<void> {
        const startButton = await screen.findByRole("button", { name: "Start session" });
        await waitFor(() => expect(startButton).toBeEnabled());
        fireEvent.click(startButton);
      }

      it("starts at once, with no extra step, while hidden", async () => {
        const state = installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
        renderHome();

        await clickStart();

        expect(screen.queryByTestId("visible-start-dialog")).not.toBeInTheDocument();
        await waitFor(() => expect(state.sessionStarts.at(-1)?.profileSlug).toBe(ACME_SLUG));
      });

      it("asks before starting while visible, and Cancel starts nothing", async () => {
        const state = installFakeApi({
          profiles: [{ name: "Acme — renewal call" }],
          captureVisible: true,
        });
        renderHome({}, { captureVisible: true });

        await clickStart();

        const dialog = screen.getByTestId("visible-start-dialog");
        expect(dialog).toHaveTextContent(home.visibleStartTitle);
        expect(within(dialog).getByRole("button", { name: home.visibleStartCancel })).toHaveFocus();
        fireEvent.click(within(dialog).getByRole("button", { name: home.visibleStartCancel }));

        expect(screen.queryByTestId("visible-start-dialog")).not.toBeInTheDocument();
        expect(state.sessionStarts).toEqual([]);
        expect(state.captureVisible).toBe(true);
      });

      it("Esc cancels, and ⌘⏎ asks too", async () => {
        const state = installFakeApi({
          profiles: [{ name: "Acme — renewal call" }],
          captureVisible: true,
        });
        renderHome({}, { captureVisible: true });
        await waitFor(() =>
          expect(screen.getByRole("button", { name: "Start session" })).toBeEnabled(),
        );

        fireEvent.keyDown(window, { key: "Enter", metaKey: true });
        expect(screen.getByTestId("visible-start-dialog")).toBeInTheDocument();
        fireEvent.keyDown(window, { key: "Escape" });

        expect(screen.queryByTestId("visible-start-dialog")).not.toBeInTheDocument();
        expect(state.sessionStarts).toEqual([]);
      });

      it("Start visible starts the call and leaves the mode on", async () => {
        const state = installFakeApi({
          profiles: [{ name: "Acme — renewal call" }],
          captureVisible: true,
        });
        renderHome({}, { captureVisible: true });

        await clickStart();
        fireEvent.click(screen.getByRole("button", { name: home.visibleStartConfirm }));

        await waitFor(() => expect(state.sessionStarts.at(-1)?.profileSlug).toBe(ACME_SLUG));
        expect(state.captureVisible).toBe(true);
      });

      it("Hide and start hides the app first, then starts the call", async () => {
        const state = installFakeApi({
          profiles: [{ name: "Acme — renewal call" }],
          captureVisible: true,
        });
        renderHome({}, { captureVisible: true });

        await clickStart();
        fireEvent.click(screen.getByRole("button", { name: home.visibleStartHide }));

        await waitFor(() => expect(state.sessionStarts.at(-1)?.profileSlug).toBe(ACME_SLUG));
        expect(state.captureVisible).toBe(false);
        expect(screen.getByTestId("home-share-fact")).toHaveAttribute("data-share", "hidden");
      });

      it("does not ask where the system cannot hide: there is no mode to turn off", async () => {
        const state = installFakeApi({
          profiles: [{ name: "Acme — renewal call" }],
          canHideFromCapture: false,
        });
        renderWithProviders(
          <HomePage
            onOpenSettings={vi.fn()}
            onOpenHistory={vi.fn()}
            onOpenProfiles={vi.fn()}
            onOpenSetup={vi.fn()}
          />,
          DEFAULT_SETTINGS,
          { visible: true, canHide: false },
        );

        await clickStart();

        expect(screen.queryByTestId("visible-start-dialog")).not.toBeInTheDocument();
        await waitFor(() => expect(state.sessionStarts.at(-1)?.profileSlug).toBe(ACME_SLUG));
      });
    });

    it("says the call is hidden from screen share by default", () => {
      installFakeApi();
      renderHome();
      expect(screen.getByTestId("home-share-fact")).toHaveTextContent(share.hidden);
      expect(screen.getByTestId("home-share-fact")).toHaveAttribute("data-share", "hidden");
    });

    it("tells the truth while the app is visible in screen share", () => {
      installFakeApi({ captureVisible: true });
      renderHome({}, { captureVisible: true });
      expect(screen.getByTestId("home-share-fact")).toHaveTextContent(share.visible);
      expect(screen.getByTestId("home-share-fact")).toHaveAttribute("data-share", "visible");
      expect(screen.queryByText(share.hidden)).not.toBeInTheDocument();
    });
  });

  describe("the one-time call-audio sheet", () => {
    /** Someone who finished setup before the wizard asked about call audio. */
    const UPDATED: AppSettings = {
      ...DEFAULT_SETTINGS,
      hasCompletedOnboarding: true,
      callAudioPromptSeen: false,
    };

    function sheet(): HTMLElement {
      return screen.getByRole("dialog", { name: "New: save call audio" });
    }

    it("meets a person who updated with the facts and the switch on, before anything else", async () => {
      installFakeApi({ settings: { callAudioPromptSeen: false } });
      renderHome({}, { settings: UPDATED });

      const dialog = await screen.findByRole("dialog", { name: "New: save call audio" });
      expect(dialog).toHaveTextContent("New");
      expect(within(dialog).getByTestId("call-audio-facts")).toHaveTextContent(
        /What is saved.*Where.*How long.*What never happens/,
      );
      expect(dialog).toHaveTextContent("your responsibility");
      expect(within(dialog).getByRole("switch", { name: "Save call audio" })).toHaveAttribute(
        "aria-checked",
        "true",
      );
      expect(dialog).toHaveTextContent("Shown once. Change it any time in Privacy and data.");
      expect(within(dialog).getByRole("button", { name: "Not now" })).toBeInTheDocument();
      expect(within(dialog).getByRole("button", { name: "Turn on" })).toBeInTheDocument();
    });

    it("is never shown once the question was answered", async () => {
      installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
      renderHome();

      await screen.findByRole("button", { name: /^Acme — renewal call/ });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("is not shown to someone who already consented in Settings", async () => {
      installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        settings: { callAudioPromptSeen: false, callAudioConsentAcknowledged: true },
      });
      renderHome({}, { settings: { ...UPDATED, callAudioConsentAcknowledged: true } });

      await screen.findByRole("button", { name: /^Acme — renewal call/ });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("Turn on saves audio and records consent in one write, then the tile says saving", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ settings: { callAudioPromptSeen: false } });
      const update = vi.spyOn(window.api.settings, "update");
      renderHome({}, { settings: UPDATED });

      await user.click(
        within(await screen.findByRole("dialog")).getByRole("button", { name: "Turn on" }),
      );

      expect(update).toHaveBeenCalledWith({
        saveCallAudio: true,
        callAudioConsentAcknowledged: true,
        callAudioPromptSeen: true,
      });
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(state.settings.saveCallAudio).toBe(true);
      await waitFor(() =>
        expect(screen.getByTestId("home-tile-audio")).toHaveTextContent("· saving"),
      );
    });

    it("with the switch turned off the primary reads Continue and keeps audio off", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ settings: { callAudioPromptSeen: false } });
      renderHome({}, { settings: UPDATED });
      await screen.findByRole("dialog");

      await user.click(within(sheet()).getByRole("switch", { name: "Save call audio" }));
      expect(within(sheet()).queryByRole("button", { name: "Turn on" })).not.toBeInTheDocument();
      await user.click(within(sheet()).getByRole("button", { name: "Continue" }));

      await waitFor(() => expect(state.settings.callAudioPromptSeen).toBe(true));
      expect(state.settings.saveCallAudio).toBe(false);
      expect(state.settings.callAudioConsentAcknowledged).toBe(false);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });

    it("Not now marks the question seen and nothing else, and the tile says not saving", async () => {
      const user = userEvent.setup();
      installFakeApi({ settings: { callAudioPromptSeen: false } });
      const update = vi.spyOn(window.api.settings, "update");
      renderHome({}, { settings: UPDATED });

      await user.click(
        within(await screen.findByRole("dialog")).getByRole("button", { name: "Not now" }),
      );

      expect(update).toHaveBeenCalledTimes(1);
      expect(update).toHaveBeenCalledWith({ callAudioPromptSeen: true });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.getByTestId("home-tile-audio")).toHaveTextContent("· not saving");
    });

    it("Escape counts as Not now", async () => {
      installFakeApi({ settings: { callAudioPromptSeen: false } });
      const update = vi.spyOn(window.api.settings, "update");
      renderHome({}, { settings: UPDATED });
      await screen.findByRole("dialog");

      fireEvent.keyDown(window, { key: "Escape" });

      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(update).toHaveBeenCalledWith({ callAudioPromptSeen: true });
    });

    it("⌘⏎ does not start a call behind the open sheet", async () => {
      const state = installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        settings: { callAudioPromptSeen: false },
      });
      renderHome({}, { settings: UPDATED });
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Start session" })).toBeEnabled(),
      );
      expect(screen.getByRole("dialog")).toBeInTheDocument();

      fireEvent.keyDown(window, { key: "Enter", metaKey: true });

      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(state.sessionStarts).toHaveLength(0);
    });
  });
});
