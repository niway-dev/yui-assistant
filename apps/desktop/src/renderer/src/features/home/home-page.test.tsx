import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import {
  llmCatalogEntry,
  PARAKEET_CATALOG,
  type AppSettings,
  type ModelEntry,
  type SessionSummary,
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

const MINUTE = 60_000;

/** Three finished sessions, newest first as `listHistory` returns them; one belongs to a profile that no longer exists. */
const SESSIONS: SessionSummary[] = [
  {
    sessionId: "s-acme",
    profileSlug: ACME_SLUG,
    startedAt: Date.UTC(2026, 8, 3, 12),
    endedAt: Date.UTC(2026, 8, 3, 12) + 42 * MINUTE,
    digest: { status: "complete", attempts: 1 },
  },
  {
    sessionId: "s-hiring",
    profileSlug: "hiring-staff-engineer",
    startedAt: Date.UTC(2026, 8, 2, 12),
    endedAt: Date.UTC(2026, 8, 2, 12) + 55 * MINUTE,
    digest: { status: "complete", attempts: 1 },
  },
  {
    sessionId: "s-old",
    profileSlug: ACME_SLUG,
    startedAt: Date.UTC(2026, 8, 1, 12),
    endedAt: Date.UTC(2026, 8, 1, 12) + 10 * MINUTE,
    digest: { status: "complete", attempts: 1 },
  },
];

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
  it("puts the title, the consequence line and Start in the header, ahead of every setting", async () => {
    installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
    renderHome();

    expect(screen.getByRole("heading", { name: "Who are you meeting?" })).toBeInTheDocument();
    expect(screen.getByText(t.descriptionMany)).toBeInTheDocument();
    await screen.findByRole("button", { name: /^Acme — renewal call/ });

    // Start is reachable without scrolling past configuration: it precedes
    // the first control in document order.
    const start = screen.getByRole("button", { name: "Start session" });
    const firstControl = screen.getByRole("button", { name: "This Mac" });
    expect(start.compareDocumentPosition(firstControl) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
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

  describe("Answers run on", () => {
    it("shows 'Cloud, your keys' selected and enabled when Answers is Gemini, with the cloud note", () => {
      installFakeApi();
      renderHome();

      const cloud = screen.getByRole("button", { name: "Cloud, your keys" });
      expect(cloud).toBeEnabled();
      expect(cloud).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByText(t.cloudHint)).toBeInTheDocument();
      expect(screen.queryByText(t.thisMacHint)).not.toBeInTheDocument();

      const thisMac = screen.getByRole("button", { name: "This Mac" });
      expect(thisMac).toBeEnabled();
      expect(thisMac).toHaveAttribute("aria-pressed", "false");
    });

    it("selecting 'This Mac' writes reasoningMode local-llama and swaps the Answers list to local models", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
      renderHome();

      await user.click(screen.getByRole("button", { name: "This Mac" }));

      await waitFor(() => expect(state.settings.reasoningMode).toBe("local-llama"));
      expect(screen.getByRole("button", { name: "This Mac" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(screen.getByText(t.thisMacHint)).toBeInTheDocument();

      const select = screen.getByLabelText(t.answerModel) as HTMLSelectElement;
      expect(within(select).queryByText(t.answerGemini)).not.toBeInTheDocument();
    });

    it("selecting 'Cloud, your keys' writes reasoningMode gemini and swaps the Answers list to Gemini", async () => {
      const user = userEvent.setup();
      const LOCAL: AppSettings = { ...DEFAULT_SETTINGS, reasoningMode: "local-llama" };
      const state = installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        settings: LOCAL,
      });
      renderHome({}, { settings: LOCAL });

      await user.click(screen.getByRole("button", { name: "Cloud, your keys" }));

      await waitFor(() => expect(state.settings.reasoningMode).toBe("gemini"));
      expect(screen.getByRole("button", { name: "Cloud, your keys" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(screen.getByText(t.cloudHint)).toBeInTheDocument();

      const select = screen.getByLabelText(t.answerModel) as HTMLSelectElement;
      // The Cloud side offers every cloud provider (ADR-0030, ADR-0031),
      // keeping Gemini selected because that is what Cloud wrote.
      expect(within(select).getAllByRole("option")).toHaveLength(3);
      expect(within(select).getByText(t.answerGemini)).toBeInTheDocument();
      expect(within(select).getByText(t.answerOpenai)).toBeInTheDocument();
      expect(within(select).getByText(t.answerAnthropic)).toBeInTheDocument();
      expect(select.value).toBe("gemini");
    });

    it("picking OpenAI on the Cloud side writes reasoningMode openai and points a missing key at Settings", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ geminiHasKey: true, openaiHasKey: false });
      const { onOpenSettings } = renderHome(
        {},
        { settings: { ...DEFAULT_SETTINGS, reasoningMode: "gemini" } },
      );

      const select = (await screen.findByLabelText(t.answerModel)) as HTMLSelectElement;
      await user.selectOptions(select, "openai");

      await waitFor(() => expect(state.settings.reasoningMode).toBe("openai"));
      await user.click(await screen.findByRole("button", { name: t.answerAddKey }));
      expect(onOpenSettings).toHaveBeenCalledWith("openaiKey");
    });

    it("picking Anthropic on the Cloud side writes reasoningMode anthropic and points a missing key at Settings", async () => {
      const user = userEvent.setup();
      const state = installFakeApi({ geminiHasKey: true, anthropicHasKey: false });
      const { onOpenSettings } = renderHome(
        {},
        { settings: { ...DEFAULT_SETTINGS, reasoningMode: "gemini" } },
      );

      const select = (await screen.findByLabelText(t.answerModel)) as HTMLSelectElement;
      await user.selectOptions(select, "anthropic");

      await waitFor(() => expect(state.settings.reasoningMode).toBe("anthropic"));
      expect(screen.getByText(t.answerNoAnthropicKey, { exact: false })).toBeInTheDocument();
      await user.click(await screen.findByRole("button", { name: t.answerAddKey }));
      expect(onOpenSettings).toHaveBeenCalledWith("anthropicKey");
    });

    it("says nothing about a key when Anthropic is picked and one is stored", async () => {
      installFakeApi({ anthropicHasKey: true });
      renderHome({}, { settings: { ...DEFAULT_SETTINGS, reasoningMode: "anthropic" } });

      const select = (await screen.findByLabelText(t.answerModel)) as HTMLSelectElement;
      expect(select.value).toBe("anthropic");
      await waitFor(() =>
        expect(screen.queryByRole("button", { name: t.answerAddKey })).not.toBeInTheDocument(),
      );
    });

    // P2-b/ADR-0015: a profile's own local `model:` override beats the
    // session's choice, so picking Cloud on this profile could never
    // actually run in the cloud — Cloud stays reachable in the UI only when
    // it could honestly do something.
    it("disables Cloud with the profile's reason when the profile forces a local model, even while Cloud is the current choice", async () => {
      installFakeApi({
        profiles: [{ name: "Acme — renewal call", model: "qwen3.5-9b-instruct" }],
      });
      renderHome();

      const cloud = await screen.findByRole("button", { name: /Cloud, your keys/ });
      // The profile resolves asynchronously (`useProfiles`), so the
      // override — and the disabled state it drives — arrives a tick after
      // the button itself first renders.
      await waitFor(() => expect(cloud).toBeDisabled());
      expect(cloud).toHaveAccessibleName(new RegExp(t.cloudProfileOverride));

      const thisMac = screen.getByRole("button", { name: "This Mac" });
      expect(thisMac).toBeEnabled();
    });

    // D13: `resolveReasoningMode` forces a confidential profile local with no
    // `model:` override at all, so Cloud must not look reachable for it either.
    it("disables Cloud with the confidentiality reason when the profile is confidential", async () => {
      installFakeApi({
        profiles: [{ name: "Acme — renewal call", confidential: true }],
      });
      renderHome();

      const cloud = await screen.findByRole("button", { name: /Cloud, your keys/ });
      await waitFor(() => expect(cloud).toBeDisabled());
      expect(cloud).toHaveAccessibleName(new RegExp(t.cloudProfileConfidential));
    });
  });

  it("offers every engine-and-model pair, with Gemini Live drawn but disabled", async () => {
    installFakeApi();
    renderHome();

    const select = (await screen.findByLabelText(t.transcriptModel)) as HTMLSelectElement;
    const labels = within(select)
      .getAllByRole("option")
      .map((option) => option.textContent ?? "");
    expect(labels).toEqual(["Local model (Parakeet)", `${t.transcriptGeminiLive} — ${t.notBuilt}`]);

    const geminiLive = within(select).getByRole("option", {
      name: `${t.transcriptGeminiLive} — ${t.notBuilt}`,
    }) as HTMLOptionElement;
    expect(geminiLive.disabled).toBe(true);
    // The default is the Settings model, and its note is catalog fact: size,
    // language coverage, what it does.
    expect(select.value).toBe("local-parakeet");
    // The checkpoint leads the note: it is the answer to "which local model",
    // which the label deliberately no longer carries. It ends by stating
    // transcription is always local — there is no cloud transcription
    // engine to imply otherwise (ADR-0025).
    expect(
      screen.getByText(/parakeet-tdt-0\.6b-v3 · 639 MB · 25 languages · Always on this Mac/),
    ).toBeInTheDocument();
  });

  it("says a model is not installed inside its own option, rather than hiding it", async () => {
    installFakeApi({ transcriptionEngines: [{ mode: "local-parakeet", installed: false }] });
    renderHome();

    const select = (await screen.findByLabelText(t.transcriptModel)) as HTMLSelectElement;
    await waitFor(() =>
      expect(
        within(select).getByRole("option", {
          name: `Local model (Parakeet) — ${t.transcriptNotInstalled}`,
        }),
      ).toBeInTheDocument(),
    );
  });

  it("offers the transcription model's download right under the choice, and clears the warning once it lands", async () => {
    const fake = installFakeApi({
      transcriptionEngines: [{ mode: "local-parakeet", installed: false }],
    });
    renderHome();

    fireEvent.click(await screen.findByRole("button", { name: "Download" }));

    const select = screen.getByLabelText(t.transcriptModel) as HTMLSelectElement;
    await waitFor(() =>
      expect(
        within(select).getByRole("option", { name: "Local model (Parakeet)" }),
      ).toBeInTheDocument(),
    );
    expect(fake.transcriptionModelDownloadCalls).toEqual([PARAKEET_CATALOG.id]);
    expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
  });

  it("lists each verified local model by name and tier, keeping a not-installed one selectable", async () => {
    const LOCAL: AppSettings = { ...DEFAULT_SETTINGS, reasoningMode: "local-llama" };
    installFakeApi({
      geminiHasKey: true,
      settings: LOCAL,
      llmModels: [
        { entry: requireLlm("qwen3.5-4b-instruct"), onDisk: true, ready: true },
        { entry: requireLlm("qwen3.5-9b-instruct"), onDisk: false, ready: false },
        { entry: requireLlm("llama-3.1-8b-instruct"), onDisk: false, ready: false },
      ],
    });
    renderHome({}, { settings: LOCAL });

    const select = screen.getByLabelText(t.answerModel) as HTMLSelectElement;
    const balanced = (await within(select).findByText(
      "This Mac · qwen3.5-4b-instruct · Balanced",
    )) as HTMLOptionElement;
    const heavy = within(select).getByText(
      "This Mac · qwen3.5-9b-instruct · Heavy — not installed",
    ) as HTMLOptionElement;

    // Answers run on This Mac, so the list is local models only — no Gemini
    // option to disagree with the row above it.
    expect(within(select).queryByText(t.answerGemini)).not.toBeInTheDocument();
    expect(balanced.disabled).toBe(false);
    // Not installed, but still selectable — picking it surfaces the
    // download panel below instead of refusing the choice.
    expect(heavy.disabled).toBe(false);
    // An unverified entry cannot run at all, so Home does not offer it.
    expect(within(select).queryByText(/llama-3\.1/)).not.toBeInTheDocument();
    expect(screen.getByText(t.answerModelHint)).toBeInTheDocument();
  });

  it("starts the session with the local model picked on Home, and remembers it", async () => {
    const user = userEvent.setup();
    const LOCAL: AppSettings = { ...DEFAULT_SETTINGS, reasoningMode: "local-llama" };
    const state = installFakeApi({
      profiles: [{ name: "Acme — renewal call" }],
      displays: [DISPLAY],
      settings: LOCAL,
      llmModels: [
        { entry: requireLlm("qwen3.5-2b-instruct"), onDisk: true, ready: true },
        { entry: requireLlm("qwen3.5-4b-instruct"), onDisk: true, ready: true },
      ],
    });
    renderHome({}, { settings: LOCAL });

    const select = screen.getByLabelText(t.answerModel) as HTMLSelectElement;
    await within(select).findByText("This Mac · qwen3.5-2b-instruct · Light");
    await user.selectOptions(select, "local:qwen3.5-2b-instruct");
    expect(select.value).toBe("local:qwen3.5-2b-instruct");

    fireEvent.click(await screen.findByRole("button", { name: "Start session" }));

    await waitFor(() =>
      expect(state.sessionStarts.at(-1)?.settings).toMatchObject({
        reasoningMode: "local-llama",
        localReasoningModelId: "qwen3.5-2b-instruct",
      }),
    );
    // ADR-0018: the choice is stored, so the next session — and the digest,
    // which reads stored settings — start from it too.
    await waitFor(() => expect(state.settings.localReasoningModelId).toBe("qwen3.5-2b-instruct"));
    expect(state.settings.reasoningMode).toBe("local-llama");
  });

  it("shows the selected profile's summary counts from profiles.get", async () => {
    installFakeApi({
      profiles: [
        {
          name: "Acme — renewal call",
          notes: [
            { filename: "notes-1.md", content: "a" },
            { filename: "notes-2.md", content: "b" },
          ],
          checklistText: "- Ask about budget\n- Confirm timeline\n\n",
        },
      ],
    });
    renderHome();

    expect(await screen.findByText("2 notes · 2 checklist items")).toBeInTheDocument();
  });

  it("switches the draft's audio mode through the segmented control", async () => {
    const user = userEvent.setup();
    installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
    renderHome();

    const systemButton = await screen.findByRole("button", { name: "System" });
    await user.click(systemButton);

    expect(systemButton).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Both" })).toHaveAttribute("aria-pressed", "false");
  });

  /**
   * The design's warning-copy rule: no red "may cause unexpected behavior"
   * under the audio row. A consequence, stated plainly, and only while it
   * applies.
   */
  it("states the consequence of microphone-only audio, and only then", async () => {
    const user = userEvent.setup();
    installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
    renderHome();

    expect(screen.queryByText(t.audioMicrophoneNote)).not.toBeInTheDocument();

    await user.click(await screen.findByRole("button", { name: /^Microphone/ }));
    expect(screen.getByText(t.audioMicrophoneNote)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Both" }));
    expect(screen.queryByText(t.audioMicrophoneNote)).not.toBeInTheDocument();
  });

  it("lists the seeded display in the screen select", async () => {
    installFakeApi({
      profiles: [{ name: "Acme — renewal call" }],
      displays: [DISPLAY],
    });
    renderHome();

    const select = await screen.findByLabelText("Screen to capture");
    expect(within(select).getByText("Display 2 — Dell U2723")).toBeInTheDocument();
  });

  it("has one language option, and it says the engine decides", () => {
    // It read "English" until ADR-0025: that was Whisper's pinned language,
    // and the only engine left takes no language argument at all.
    installFakeApi();
    renderHome();

    const select = screen.getByLabelText("Spoken language") as HTMLSelectElement;
    expect(select.options).toHaveLength(1);
    expect(select.options[0]?.textContent).toBe(t.languageAutomatic);
    expect(select.value).toBe("auto");
  });

  it("'Change defaults' leaves for Settings instead of editing anything here", async () => {
    const user = userEvent.setup();
    installFakeApi();
    const { onOpenSettings } = renderHome();

    await user.click(screen.getByRole("button", { name: "Change defaults" }));

    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  /**
   * The rule, stated once here because it governs every control on this card
   * (ADR-0018): editing Home edits the stored settings. It used to edit a
   * private copy that was discarded with the window, which meant the same
   * choices were re-made before every session and the stored values — the
   * ones unattended jobs like the post-session digest resolve against —
   * stayed on something nobody had picked.
   */
  it("remembers what was edited here, so the next session starts with it", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
    renderHome();

    const systemButton = await screen.findByRole("button", { name: "System" });
    await user.click(systemButton);

    await waitFor(() => expect(state.settings.audioMode).toBe("system"));
  });

  it("starts a session with the draft's settings and shows 'Preparing…' while pending", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      profiles: [{ name: "Acme — renewal call" }],
      displays: [DISPLAY],
    });
    renderHome();

    const systemButton = await screen.findByRole("button", { name: "System" });
    await user.click(systemButton);

    const startButton = screen.getByRole("button", { name: "Start session" });
    fireEvent.click(startButton);

    expect(screen.getByText("Preparing…")).toBeInTheDocument();

    await waitFor(() =>
      expect(state.sessionStarts.at(-1)).toEqual({
        profileSlug: ACME_SLUG,
        settings: {
          audioMode: "system",
          captureDisplayId: "7",
          transcriptionMode: "local-parakeet",
          reasoningMode: "gemini",
          localReasoningModelId: DEFAULT_SETTINGS.localReasoningModelId,
        },
      }),
    );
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
    it("carries the chosen engine into session:start, and remembers it", async () => {
      // Start needs a profile; the fake seeds none by default.
      const api = installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
      renderHome();

      const select = (await screen.findByLabelText(t.transcriptModel)) as HTMLSelectElement;
      await userEvent.selectOptions(select, "local-parakeet");

      fireEvent.click(await screen.findByRole("button", { name: "Start session" }));
      await waitFor(() =>
        expect(api.sessionStarts.at(-1)?.settings).toMatchObject({
          transcriptionMode: "local-parakeet",
        }),
      );
      // And it is remembered — this is the choice that kept resetting.
      await waitFor(() => expect(api.settings.transcriptionMode).toBe("local-parakeet"));
    });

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

    it("says the language is the engine's to detect, not the app's to lock", async () => {
      installFakeApi();
      renderHome();

      const select = (await screen.findByLabelText(t.transcriptModel)) as HTMLSelectElement;
      await userEvent.selectOptions(select, "local-parakeet");

      // The app pins English for Whisper; Parakeet takes no language at all,
      // so claiming a lock it does not honour would be the lie.
      expect(
        screen.getByText(
          "parakeet-tdt-0.6b-v3 detects the language itself, across the 25 it knows.",
        ),
      ).toBeInTheDocument();
      expect((screen.getByLabelText(t.language) as HTMLSelectElement).value).toBe("auto");
    });
  });

  describe("pick up where you left off", () => {
    it("shows the two most recent finished sessions, named by profile, with date and length", async () => {
      installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        sessionHistory: SESSIONS,
      });
      renderHome();

      const acme = await screen.findByRole("button", { name: /Acme — renewal call.*42 min/ });
      expect(acme).toHaveTextContent("Sep 3 · 42 min");

      // A session whose profile is gone still shows, under its slug.
      const hiring = screen.getByRole("button", { name: /hiring-staff-engineer/ });
      expect(hiring).toHaveTextContent("Sep 2 · 55 min");

      // The third is behind "All".
      expect(screen.queryByText(/Sep 1/)).not.toBeInTheDocument();
    });

    it("opens a card's session in History, and 'All' opens History plain", async () => {
      const user = userEvent.setup();
      installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        sessionHistory: SESSIONS,
      });
      const { onOpenHistory } = renderHome();

      await user.click(await screen.findByRole("button", { name: /Acme — renewal call.*42 min/ }));
      expect(onOpenHistory).toHaveBeenLastCalledWith("s-acme");

      await user.click(screen.getByRole("button", { name: "All" }));
      expect(onOpenHistory).toHaveBeenLastCalledWith();
    });

    it("says so when there is nothing to pick up yet", async () => {
      installFakeApi();
      renderHome();

      expect(await screen.findByText(t.resumeEmpty)).toBeInTheDocument();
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

    it("with a key, the Answers note is the ordinary one and there is no link", async () => {
      installFakeApi({ geminiHasKey: true });
      renderHome();

      expect(await screen.findByText(t.answerModelHint)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: t.answerAddKey })).not.toBeInTheDocument();
    });

    it("'Change defaults' opens Settings with no row named", async () => {
      const user = userEvent.setup();
      installFakeApi();
      const { onOpenSettings } = renderHome();

      await user.click(screen.getByRole("button", { name: "Change defaults" }));
      expect(onOpenSettings).toHaveBeenCalledWith();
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

    // Roadmap §1 — the not-installed model gains a real Download affordance
    // instead of only naming the problem.
    describe("the download panel", () => {
      const MODEL = requireLlm(LOCAL_SETTINGS.localReasoningModelId);
      const ABUNDANT_DISK_CHECK = {
        requiredBytes: MODEL.verified ? MODEL.bytes : 0,
        freeBytes: 400_000 * 1024 * 1024,
        fits: true,
      };
      const SCARCE_DISK_CHECK = {
        requiredBytes: MODEL.verified ? MODEL.bytes : 0,
        freeBytes: 10 * 1024 * 1024,
        fits: false,
      };

      it("shows the size, the space needed, and an enabled Download button", async () => {
        installFakeApi({
          profiles: [{ name: "Acme — renewal call" }],
          llmModels: [
            { entry: MODEL, onDisk: false, ready: false, diskCheck: ABUNDANT_DISK_CHECK },
          ],
        });
        renderHome({}, { settings: LOCAL_SETTINGS });

        expect(await screen.findByRole("button", { name: "Download" })).toBeEnabled();
        expect(screen.getByText(/^Needs .* free$/)).toBeInTheDocument();
      });

      it("downloads on click, and the model becomes ready without restarting the app", async () => {
        const user = userEvent.setup();
        const state = installFakeApi({
          profiles: [{ name: "Acme — renewal call" }],
          llmModels: [
            { entry: MODEL, onDisk: false, ready: false, diskCheck: ABUNDANT_DISK_CHECK },
          ],
        });
        renderHome({}, { settings: LOCAL_SETTINGS });

        await user.click(await screen.findByRole("button", { name: "Download" }));

        expect(state.llmModelDownloadCalls).toEqual([MODEL.id]);
        await waitFor(() =>
          expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument(),
        );
        expect(screen.queryByText(t.answerModelNotInstalled)).not.toBeInTheDocument();
        const select = screen.getByLabelText(t.answerModel) as HTMLSelectElement;
        expect(within(select).queryByText(t.answerLocalNotReady)).not.toBeInTheDocument();
      });

      it("shows progress and Cancel while downloading", async () => {
        installFakeApi({
          profiles: [{ name: "Acme — renewal call" }],
          llmModels: [
            {
              entry: MODEL,
              onDisk: false,
              ready: false,
              progress: {
                modelId: MODEL.id,
                receivedBytes: 1 * 1024 * 1024 * 1024,
                totalBytes: MODEL.verified ? MODEL.bytes : 0,
              },
            },
          ],
        });
        renderHome({}, { settings: LOCAL_SETTINGS });

        expect(await screen.findByRole("button", { name: "Cancel" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
      });

      it("disables Download with the reason when there is not enough free disk space", async () => {
        installFakeApi({
          profiles: [{ name: "Acme — renewal call" }],
          llmModels: [{ entry: MODEL, onDisk: false, ready: false, diskCheck: SCARCE_DISK_CHECK }],
        });
        renderHome({}, { settings: LOCAL_SETTINGS });

        const downloadButton = await screen.findByRole("button", { name: "Download" });
        expect(downloadButton).toBeDisabled();
        expect(downloadButton).toHaveAttribute("title", expect.stringContaining("Needs"));
      });

      it("says the engine is missing, offering no Download, when weights are on disk but the engine is not", async () => {
        installFakeApi({
          profiles: [{ name: "Acme — renewal call" }],
          llmModels: [{ entry: MODEL, onDisk: true, ready: false, engineReady: false }],
        });
        renderHome({}, { settings: LOCAL_SETTINGS });

        expect(
          await screen.findByText(
            "The local engine is missing. Run bun run setup:local from the repository root to install it.",
          ),
        ).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Download" })).not.toBeInTheDocument();
      });
    });

    // P2-c: a settings record stored before `localReasoningModelId` existed
    // has `reasoningMode: "local-llama"` with no id at all — the draft must
    // fall back to the catalog default so the select still shows a local
    // option, never Gemini, while the draft says local.
    it("with reasoningMode local-llama and no stored model id, the draft falls back to the catalog default", async () => {
      const legacySettings = {
        ...LOCAL_SETTINGS,
        localReasoningModelId: undefined,
      } as unknown as AppSettings;
      installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        llmModels: [
          { entry: requireLlm(DEFAULT_SETTINGS.localReasoningModelId), onDisk: true, ready: true },
        ],
      });
      renderHome({}, { settings: legacySettings });

      const select = (await screen.findByLabelText(t.answerModel)) as HTMLSelectElement;
      expect(select.value).toBe(`local:${DEFAULT_SETTINGS.localReasoningModelId}`);
    });

    // P2-c: a draft model id that names a real catalog entry but is not
    // among the runnable options (unverified, or simply absent from
    // llmModels.list()) still gets its own option — disabled, with the
    // not-installed wording — so the select never silently substitutes a
    // different model than the one the draft actually says.
    it("renders the draft's own selection disabled when it is not among the runnable options", async () => {
      installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        llmModels: [],
      });
      renderHome({}, { settings: LOCAL_SETTINGS });

      const select = (await screen.findByLabelText(t.answerModel)) as HTMLSelectElement;
      const option = within(select).getByText(
        new RegExp(`${LOCAL_SETTINGS.localReasoningModelId}.*${t.answerLocalNotReady}`),
      ) as HTMLOptionElement;
      expect(option.disabled).toBe(true);
      expect(select.value).toBe(`local:${LOCAL_SETTINGS.localReasoningModelId}`);
    });

    // P2-b (review): ADR-0015 "Model precedence" — a profile's own `model:`
    // override (D12) beats the session's Home choice. Surfaced here so a
    // person is never surprised that a different model actually answered.
    it("when the profile pins a local model, the Answers note says so instead of the ordinary hint", async () => {
      installFakeApi({
        profiles: [{ name: "Acme — renewal call", model: "qwen3.5-9b-instruct" }],
        llmModels: [
          { entry: requireLlm(LOCAL_SETTINGS.localReasoningModelId), onDisk: true, ready: true },
        ],
      });
      renderHome({}, { settings: LOCAL_SETTINGS });

      expect(
        await screen.findByText(
          t.answerModelProfileOverride.replace("{model}", "qwen3.5-9b-instruct"),
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(t.answerModelHint)).not.toBeInTheDocument();
    });

    // The override only means anything for a local session — an ordinary
    // Gemini profile carrying a `model:` override that happens to also be
    // parseable is a false trigger this test guards against.
    it("does not show the profile-override note while the draft answers with Gemini", async () => {
      installFakeApi({
        profiles: [{ name: "Acme — renewal call", model: "qwen3.5-9b-instruct" }],
      });
      renderHome();

      await screen.findByText(t.answerModelHint);
      expect(
        screen.queryByText(t.answerModelProfileOverride.replace("{model}", "qwen3.5-9b-instruct")),
      ).not.toBeInTheDocument();
    });
  });

  describe("confirmations", () => {
    it("names the display the session will open on, following the Screen select live", async () => {
      const user = userEvent.setup();
      installFakeApi({
        profiles: [{ name: "Acme — renewal call" }],
        displays: [PRIMARY, DISPLAY],
      });
      renderHome();

      expect(await screen.findByText("Opens on Display 1 (1920×1080)")).toBeInTheDocument();

      await user.selectOptions(screen.getByLabelText("Screen to capture"), "7");

      expect(screen.getByText("Opens on Display 2 — Dell U2723")).toBeInTheDocument();
    });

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
