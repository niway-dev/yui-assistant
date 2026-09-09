import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { messages } from "@invisible-assistant/i18n";
import { installFakeApi } from "@renderer/test/fake-api";
import { renderWithProviders } from "@renderer/test/render";
import { HomePage } from "./home-page";

/** `renderWithProviders` always renders in `en` — read the engine-option
 * labels through the same catalog the component does, rather than
 * hardcoding English copy a second time, so a future wording change cannot
 * silently pass a stale test. */
const t = messages.en.home;

const DISPLAY = {
  id: "7",
  label: "Display 2 — Dell U2723",
  isPrimary: false,
  width: 2560,
  height: 1440,
};

/** `deriveProfileSlug("Acme — renewal call")` — the fake seeds profiles by name only, so this
 * is the real slug `session.start` receives, not a hand-picked one. */
const ACME_SLUG = "acme-renewal-call";

afterEach(() => vi.restoreAllMocks());

describe("HomePage", () => {
  it("renders the eyebrow, title and description", () => {
    installFakeApi();
    renderWithProviders(<HomePage />);

    expect(screen.getByText("Ready when you are")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Start a session." })).toBeInTheDocument();
    expect(
      screen.getByText(
        "Nothing is captured or written to disk until you press start. These are this session's settings — change them here and they hold for this call only.",
      ),
    ).toBeInTheDocument();
  });

  it("shows 'This Mac' selected and enabled, 'Cloud, your keys' disabled with the not-built note", () => {
    installFakeApi();
    renderWithProviders(<HomePage />);

    const thisMac = screen.getByRole("button", { name: "This Mac" });
    expect(thisMac).toBeEnabled();
    expect(thisMac).toHaveAttribute("aria-pressed", "true");

    const cloud = screen.getByRole("button", { name: /Cloud, your keys/ });
    expect(cloud).toBeDisabled();
    expect(cloud).toHaveAccessibleName(/Not built yet/);
  });

  it("shows Local Whisper enabled and Gemini Live · streaming disabled for the transcript model", () => {
    installFakeApi();
    renderWithProviders(<HomePage />);

    const select = screen.getByLabelText(t.transcriptModel) as HTMLSelectElement;
    const localWhisper = within(select).getByText(t.transcriptLocalWhisper) as HTMLOptionElement;
    const geminiLive = within(select).getByText(
      (_, element) => Boolean(element?.textContent?.includes(t.transcriptGeminiLive)),
      { selector: "option" },
    ) as HTMLOptionElement;

    expect(localWhisper.disabled).toBe(false);
    expect(geminiLive.disabled).toBe(true);
    expect(geminiLive.textContent).toMatch(t.notBuilt);
  });

  it("shows the Gemini option enabled and the local option disabled, with a real reason, when no local model can run", async () => {
    installFakeApi({ llmReasoningAvailable: false });
    renderWithProviders(<HomePage />);

    const select = screen.getByLabelText(t.answerModel) as HTMLSelectElement;
    const gemini = within(select).getByText(t.answerGemini) as HTMLOptionElement;
    await waitFor(() => {
      const local = within(select).getByText(
        (_, element) => Boolean(element?.textContent?.includes(t.answerLocalModel)),
        { selector: "option" },
      ) as HTMLOptionElement;
      expect(local.disabled).toBe(true);
      expect(local.textContent).toMatch(t.answerLocalModelUnavailable);
      // The stale "not built yet" wording is gone — this option is built,
      // just not runnable in this build yet.
      expect(local.textContent).not.toMatch(t.notBuilt);
    });
    expect(gemini.disabled).toBe(false);
  });

  it("enables the local option, with no note, once a local model can actually run", async () => {
    const user = userEvent.setup();
    installFakeApi({ llmReasoningAvailable: true });
    renderWithProviders(<HomePage />);

    const select = screen.getByLabelText(t.answerModel) as HTMLSelectElement;
    await waitFor(() => {
      const local = within(select).getByText(t.answerLocalModel) as HTMLOptionElement;
      expect(local.disabled).toBe(false);
    });

    // Selecting it actually changes the draft — an enabled-but-inert
    // control would be worse than the disabled state it replaces.
    await user.selectOptions(select, t.answerLocalModel);
    expect(select.value).toBe("local-llama");
  });

  it("shows the profile select with its name and the summary counts from profiles.get", async () => {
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
    renderWithProviders(<HomePage />);

    expect(await screen.findByText("Acme — renewal call")).toBeInTheDocument();
    expect(
      await screen.findByText("2 documents · 2 checklist items sent with every question"),
    ).toBeInTheDocument();
  });

  it("switches the draft's audio mode through the segmented control", async () => {
    const user = userEvent.setup();
    installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
    renderWithProviders(<HomePage />);

    const systemButton = await screen.findByRole("button", { name: "System audio only" });
    await user.click(systemButton);

    expect(systemButton).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Both" })).toHaveAttribute("aria-pressed", "false");
  });

  it("lists the seeded display in the screen select", async () => {
    installFakeApi({
      profiles: [{ name: "Acme — renewal call" }],
      displays: [DISPLAY],
    });
    renderWithProviders(<HomePage />);

    const select = await screen.findByLabelText("Screen to capture");
    expect(within(select).getByText("Display 2 — Dell U2723")).toBeInTheDocument();
  });

  it("has exactly one language option, 'Detect automatically'", () => {
    installFakeApi();
    renderWithProviders(<HomePage />);

    const select = screen.getByLabelText("Spoken language") as HTMLSelectElement;
    expect(select.options).toHaveLength(1);
    expect(select.options[0]?.textContent).toBe("Detect automatically");
  });

  it("disables Start and shows the need-a-profile message when there are no profiles", async () => {
    installFakeApi();
    renderWithProviders(<HomePage />);

    await waitFor(() => expect(screen.getByText("Choose a profile to start")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: "Start session" })).toBeDisabled();
  });

  it("never writes the draft back to global settings while editing it", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({ profiles: [{ name: "Acme — renewal call" }] });
    renderWithProviders(<HomePage />);

    const systemButton = await screen.findByRole("button", { name: "System audio only" });
    await user.click(systemButton);

    expect(state.settings.audioMode).toBe("both");
  });

  it("starts a session with the draft's four settings and shows 'Preparing…' while pending", async () => {
    const user = userEvent.setup();
    const state = installFakeApi({
      profiles: [{ name: "Acme — renewal call" }],
      displays: [DISPLAY],
    });
    renderWithProviders(<HomePage />);

    const systemButton = await screen.findByRole("button", { name: "System audio only" });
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
          transcriptionMode: "local-whisper",
          reasoningMode: "gemini",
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
    renderWithProviders(<HomePage />);

    const startButton = await screen.findByRole("button", { name: "Start session" });
    await waitFor(() => expect(startButton).toBeEnabled());
    fireEvent.click(startButton);

    // Verbatim from main — this text is never assembled from a message key.
    expect(await screen.findByText("profile folder is not readable")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Start session" })).toBeEnabled();
  });
});
