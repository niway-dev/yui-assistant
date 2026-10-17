import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { llmCatalogEntry, type AppSettings, type ModelEntry } from "@shared/types";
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

describe("HomePage", () => {
  it("offers a quick call, profile chips and Start, and no capture or engine controls", async () => {
    installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
    renderHome();

    expect(screen.getByRole("heading", { name: t.startTitle })).toBeInTheDocument();
    expect(screen.getByText(t.startDescription)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Quick call/ })).toBeInTheDocument();
    const chips = await screen.findByRole("group", { name: t.startWithProfile });
    expect(
      await within(chips).findByRole("button", { name: "Acme — renewal call" }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(within(chips).getByRole("button", { name: t.newProfileCard })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start session" })).toHaveAttribute(
      "aria-keyshortcuts",
      "Meta+Enter",
    );
    // The defaults live in Settings now (ADR-0018 already wrote them there).
    expect(screen.queryByRole("button", { name: "This Mac" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText(t.transcriptModel)).not.toBeInTheDocument();
    // The Thread field defaults to Not in a thread; with no threads there is
    // no Recent threads list (ADR-0050).
    expect(screen.getByLabelText("Thread")).toHaveValue("");
    expect(screen.queryByRole("heading", { name: "Recent threads" })).not.toBeInTheDocument();
  });

  it("'New profile' opens Profiles on its create form", async () => {
    const user = userEvent.setup();
    installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
    const { onOpenProfiles } = renderHome();

    await user.click(await screen.findByRole("button", { name: t.newProfileCard }));
    expect(onOpenProfiles).toHaveBeenCalledWith({ create: true });
  });

  it("with no profile yet, says so and offers the first one", async () => {
    const user = userEvent.setup();
    installFakeApi();
    const { onOpenProfiles } = renderHome();

    expect(await screen.findByText(t.noProfilesYet)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: t.createFirstProfile }));
    expect(onOpenProfiles).toHaveBeenCalledWith({ create: true });
  });

  it("the Help select and the chips choose the same profile", async () => {
    const user = userEvent.setup();
    installFakeApi({ profiles: [{ name: "Acme — renewal call" }, { name: "Weekly with Tom" }] });
    renderHome();

    const chips = await screen.findByRole("group", { name: t.startWithProfile });
    await user.click(await within(chips).findByRole("button", { name: "Weekly with Tom" }));
    expect(screen.getByLabelText(t.help)).toHaveValue("weekly-with-tom");

    await user.selectOptions(screen.getByLabelText(t.help), "acme-renewal-call");
    expect(within(chips).getByRole("button", { name: "Acme — renewal call" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      screen.getByText("Help: Acme — renewal call · Thread: Not in a thread · Answers: Cloud"),
    ).toBeInTheDocument();
  });

  it("the Quick call card starts a quick call at once, whatever profile is selected", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
    renderHome();

    const card = screen.getByRole("button", { name: /^Quick call/ });
    await waitFor(() => expect(card).toBeEnabled());
    await user.click(card);
    await waitFor(() => expect(state.sessionStarts.at(-1)?.profileSlug).toBe("quick-call"));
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
      await user.selectOptions(screen.getByLabelText(t.help), t.quickCall);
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
      expect(screen.getByText(t.audioSummaryBoth)).toBeInTheDocument();
      expect(screen.getByText(`Answers in cloud · ${t.answerGemini}`)).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: t.changeInSettings }));
      expect(onOpenSettings).toHaveBeenCalledWith();
    });

    it("says a confidential profile keeps answers on this Mac against a cloud default", async () => {
      installFakeApi({ profiles: [{ name: "Acme — renewal call", confidential: true }] });
      renderHome();

      expect(await screen.findByText(t.profileAnswersLocal)).toBeInTheDocument();
      expect(screen.getByText(/^Answers on this Mac/)).toBeInTheDocument();
      // The card says why, not only where.
      expect(screen.getByText(t.answersWhyConfidential)).toBeInTheDocument();
      expect(screen.getByText(new RegExp(t.helpConfidentialHint))).toBeInTheDocument();
    });

    it("points a missing OpenAI key at its own Settings row", async () => {
      const user = userEvent.setup();
      installFakeApi({ openaiHasKey: false });
      const { onOpenSettings } = renderHome(
        {},
        { settings: { ...DEFAULT_SETTINGS, reasoningMode: "openai" } },
      );

      expect(await screen.findByText(t.answerNoOpenaiKey)).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: t.answerAddKey }));
      expect(onOpenSettings).toHaveBeenCalledWith("openaiKey");
    });

    it("says nothing about a key when one is stored", async () => {
      installFakeApi({ geminiHasKey: true });
      renderHome();

      await screen.findByText(t.fromDefaults);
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
          reasoningMode: "gemini",
          localReasoningModelId: DEFAULT_SETTINGS.localReasoningModelId,
        },
      }),
    );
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

      // "Checking…" first, as a quiet line; the reason replaces it as a warning.
      await waitFor(() =>
        expect(screen.getByTestId("home-start-blocked")).toHaveTextContent(
          t.startBlockedMicrophone,
        ),
      );
      expect(screen.getByRole("button", { name: "Start session" })).toBeDisabled();

      const blocked = screen.getByTestId("home-start-blocked");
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
    const LOCAL_SETTINGS: AppSettings = { ...DEFAULT_SETTINGS, reasoningMode: "local-llama" };

    // P2-c (review): the seeded default is not installed. The note says so —
    // the same pattern as the "no Gemini key" note — and Start stays
    // enabled; a session still transcribes even though a local Ask would
    // fail.
    it("with the default local model not installed, the Answers note says so and Start stays enabled", async () => {
      installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        llmModels: [
          { entry: requireLlm(LOCAL_SETTINGS.localReasoningModelId), onDisk: false, ready: false },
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

  describe("capture protection", () => {
    it("promises the window is hidden from screen captures — unless the debug override says otherwise", () => {
      installFakeApi();
      renderHome();
      expect(screen.getByText(t.hiddenFromCapture)).toBeInTheDocument();
    });

    it("tells the truth while the debug override has capture visible", () => {
      installFakeApi({ captureVisible: true });
      renderHome({}, { captureVisible: true });
      expect(screen.getByText(t.visibleToCapture)).toBeInTheDocument();
      expect(screen.queryByText(t.hiddenFromCapture)).not.toBeInTheDocument();
    });
  });
});
