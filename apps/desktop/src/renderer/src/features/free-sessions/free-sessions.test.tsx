import type { ReactElement } from "react";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { messages, type Locale } from "@invisible-assistant/i18n";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AccountSnapshot, FreeSessionsView, SessionSummary } from "@shared/types";
import type { AskThreadRow } from "@invisible-assistant/overlay-core/thread-view";
import { AccountSettings } from "@renderer/features/account/account-settings";
import { AskPanel } from "@renderer/features/ask/ask-panel";
import { HistoryPage } from "@renderer/features/history/history-page";
import { HomePage } from "@renderer/features/home/home-page";
import { RecapCard } from "@renderer/features/replay/recap-card";
import { AskBubble } from "@renderer/features/thread/ask-bubble";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS, renderWithProviders } from "@renderer/test/render";
import { FreeSessionsGate } from "./free-sessions-gate";
import { FreeSessionsRefusal } from "./free-sessions-refusal";
import { FreeSessionsNotice, resetFreeSessionsNoticeForTests } from "./free-sessions-notice";
import { openFreeSessionsGate, resetFreeSessionsGateForTests } from "./gate-store";
import { HomeFreeSessions, resetHomeFreeSessionsCardForTests } from "./home-free-sessions";

const LOCALES: readonly Locale[] = ["en", "es"];
const SIGNED_OUT: AccountSnapshot = {
  canKeepSignIn: true,
  state: { status: "signed-out", lastFailure: null },
};
const SIGNED_IN: AccountSnapshot = {
  canKeepSignIn: true,
  state: {
    status: "signed-in",
    user: { email: "ana@example.com", name: "Ana" },
    entitlements: { plan: null, cloud: { status: "untracked" } },
  },
};

function view(overrides: Partial<FreeSessionsView> = {}): FreeSessionsView {
  return {
    local: { used: 0, included: 3 },
    account: null,
    enforcement: "soft",
    next: "open",
    canSignIn: true,
    ...overrides,
  };
}

function renderIn(locale: Locale, ui: ReactElement) {
  return renderWithProviders(ui, { ...DEFAULT_SETTINGS, locale }, false);
}

function homeProps() {
  return {
    onOpenSettings: vi.fn(),
    onOpenHistory: vi.fn(),
    onOpenProfiles: vi.fn(),
    onOpenSetup: vi.fn(),
  };
}

const FAILED_SESSION: SessionSummary = {
  sessionId: "s-failed",
  profileSlug: "interview",
  startedAt: 1_700_000_000_000,
  endedAt: 1_700_000_600_000,
  digest: { status: "failed", attempts: 3, lastError: "boom" },
};

beforeEach(() => {
  resetFreeSessionsGateForTests();
  resetFreeSessionsNoticeForTests();
  resetHomeFreeSessionsCardForTests();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Home free sessions", () => {
  it.each(LOCALES)("shows the local line signed out (%s)", async (locale) => {
    installFakeApi({
      profiles: [{ name: "Acme" }],
      freeSessions: view({ local: { used: 1, included: 3 } }),
    });
    renderIn(locale, <HomePage {...homeProps()} />);

    expect(await screen.findByTestId("home-free-sessions")).toHaveTextContent(
      messages[locale].freeSessions.homeLeftLocal.replace("{left}", "2"),
    );
    expect(screen.queryByTestId("free-sessions-card")).not.toBeInTheDocument();
  });

  it.each(LOCALES)(
    "shows the account line once the local sessions are spent (%s)",
    async (locale) => {
      installFakeApi({
        profiles: [{ name: "Acme" }],
        account: SIGNED_IN,
        freeSessions: view({
          local: { used: 3, included: 3 },
          account: { used: 1, included: 5 },
          next: "open",
        }),
      });
      renderIn(locale, <HomePage {...homeProps()} />);

      expect(await screen.findByTestId("home-free-sessions")).toHaveTextContent(
        messages[locale].freeSessions.homeLeftAccount.replace("{left}", "4"),
      );
      expect(screen.queryByTestId("free-sessions-card")).not.toBeInTheDocument();
    },
  );

  it.each(LOCALES)(
    "shows the sign-in card once after the third local session, and closes for the launch (%s)",
    async (locale) => {
      const user = userEvent.setup();
      const copy = messages[locale].freeSessions;
      const state = installFakeApi({
        profiles: [{ name: "Acme" }],
        freeSessions: view({
          local: { used: 3, included: 3 },
          next: "sign-in-required",
        }),
      });
      const first = renderIn(locale, <HomePage {...homeProps()} />);

      const card = await screen.findByTestId("free-sessions-card");
      expect(card).toHaveTextContent(copy.cardTitle);
      expect(card).toHaveTextContent(copy.gateBody);
      await user.click(within(card).getByRole("button", { name: copy.signInAction }));
      expect(state.accountCalls).toEqual(["startSignIn"]);

      await user.click(within(card).getByRole("button", { name: copy.close }));
      expect(screen.queryByTestId("free-sessions-card")).not.toBeInTheDocument();

      first.unmount();
      renderIn(locale, <HomePage {...homeProps()} />);
      await screen.findByTestId("home-free-sessions");
      expect(screen.queryByTestId("free-sessions-card")).not.toBeInTheDocument();
    },
  );

  it("keeps the card and its cancel control while the browser sign-in is waiting", async () => {
    installFakeApi({
      profiles: [{ name: "Acme" }],
      account: {
        canKeepSignIn: true,
        state: { status: "waiting-browser", expiresAt: Date.now() + 60_000 },
      },
      freeSessions: view({ local: { used: 3, included: 3 }, next: "sign-in-required" }),
    });
    renderIn("en", <HomePage {...homeProps()} />);

    const card = await screen.findByTestId("free-sessions-card");
    expect(
      await within(card).findByRole("button", { name: messages.en.onboarding.cloudCancel }),
    ).toBeInTheDocument();
  });

  it("says nothing while a signed-in account's count is not read yet", async () => {
    installFakeApi({
      profiles: [{ name: "Acme" }],
      account: SIGNED_IN,
      freeSessions: view({ local: { used: 3, included: 3 } }),
    });
    const freeSessionsRead = vi.spyOn(window.api.freeSessions, "get");
    const accountRead = vi.spyOn(window.api.account, "get");
    renderIn("en", <HomePage {...homeProps()} />);

    // Both reads have to land first, or "no line" is only the initial render.
    await waitFor(() => expect(accountRead).toHaveBeenCalled());
    await act(async () => {
      await Promise.all(
        [...freeSessionsRead.mock.results, ...accountRead.mock.results].map((r) => r.value),
      );
    });

    expect(screen.queryByTestId("home-free-sessions")).not.toBeInTheDocument();
    expect(screen.queryByTestId("free-sessions-card")).not.toBeInTheDocument();
  });

  it("shows neither line nor card when the build has no web origin", async () => {
    installFakeApi({
      profiles: [{ name: "Acme" }],
      freeSessions: view({
        local: { used: 3, included: 3 },
        next: "sign-in-required",
        canSignIn: false,
      }),
    });
    renderWithProviders(<HomeFreeSessions />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByTestId("home-free-sessions")).not.toBeInTheDocument();
    expect(screen.queryByTestId("free-sessions-card")).not.toBeInTheDocument();
  });
});

describe("Free-sessions gate", () => {
  it.each(LOCALES)(
    "opens on sign-in-required with the copy and action, and closes itself after sign-in (%s)",
    async (locale) => {
      const user = userEvent.setup();
      const copy = messages[locale].freeSessions;
      const state = installFakeApi({ account: SIGNED_OUT });
      renderIn(
        locale,
        <>
          <FreeSessionsGate />
        </>,
      );

      act(() => openFreeSessionsGate("sign-in-required"));
      const dialog = await screen.findByRole("dialog", { name: copy.cardTitle });
      expect(dialog).toHaveTextContent(copy.gateBody);
      expect(dialog).toHaveTextContent(copy.notNow);

      await user.click(within(dialog).getByRole("button", { name: copy.signInAction }));
      expect(state.accountCalls).toEqual(["startSignIn"]);
      act(() => state.emitAccountChanged(SIGNED_IN));
      await waitFor(() =>
        expect(screen.queryByTestId("free-sessions-gate")).not.toBeInTheDocument(),
      );
    },
  );

  it.each(LOCALES)("Not now closes the gate without signing in (%s)", async (locale) => {
    const user = userEvent.setup();
    const copy = messages[locale].freeSessions;
    installFakeApi({ account: SIGNED_OUT });
    renderIn(locale, <FreeSessionsGate />);
    act(() => openFreeSessionsGate("sign-in-required"));

    const dialog = await screen.findByRole("dialog", { name: copy.cardTitle });
    await user.click(within(dialog).getByRole("button", { name: copy.notNow }));
    expect(screen.queryByTestId("free-sessions-gate")).not.toBeInTheDocument();
  });

  it.each(LOCALES)(
    "a refused Ask opens the gate and signs in without resending the question (%s)",
    async (locale) => {
      const user = userEvent.setup();
      const copy = messages[locale].freeSessions;
      const ask = messages[locale].ask;
      const state = installFakeApi({
        account: SIGNED_OUT,
        currentSession: { sessionId: "s1", profileSlug: "interview" },
        freeSessions: view({
          local: { used: 3, included: 3 },
          next: "sign-in-required",
        }),
        askEvents: [{ type: "refused", reason: "free", code: "sign-in-required" }],
      });
      renderIn(
        locale,
        <>
          <AskPanel />
          <FreeSessionsGate />
        </>,
      );

      const input = await screen.findByRole("textbox");
      await waitFor(() => expect(input).not.toBeDisabled());
      await user.type(input, "What is the plan?");
      await user.click(screen.getByRole("button", { name: ask.submit }));

      const dialog = await screen.findByRole("dialog", { name: copy.cardTitle });
      expect(state.askCalls).toHaveLength(1);

      act(() => state.emitAccountChanged(SIGNED_IN));
      await waitFor(() =>
        expect(screen.queryByTestId("free-sessions-gate")).not.toBeInTheDocument(),
      );
      expect(state.askCalls).toHaveLength(1);
      await waitFor(() => expect(input).toHaveValue("What is the plan?"));
      expect(dialog).not.toBeInTheDocument();
    },
  );
});

describe("Refused row, explanation and recap", () => {
  const ROW = {
    kind: "ask",
    t: 1,
    question: "what is D22?",
    answer: "",
  } satisfies Pick<AskThreadRow, "kind" | "t" | "question" | "answer">;

  it.each(
    LOCALES.flatMap((locale) => [
      [locale, "sign-in-required"] as const,
      [locale, "trial-exhausted"] as const,
    ]),
  )("refused outcome row picks its copy and action by code (%s, %s)", async (locale, code) => {
    const user = userEvent.setup();
    const copy = messages[locale].freeSessions;
    const state = installFakeApi({ account: SIGNED_OUT });
    const row = {
      ...ROW,
      outcome: { kind: "refused", phase: "request", message: "ignored", code },
    } satisfies AskThreadRow;
    renderIn(
      locale,
      <>
        <AskBubble row={row} focused={false} locale={locale} />
        <FreeSessionsGate />
      </>,
    );

    const refusal = screen.getByTestId("free-sessions-refusal");
    expect(refusal).toHaveAttribute("data-code", code);
    if (code === "sign-in-required") {
      expect(refusal).toHaveTextContent(copy.gateBody);
      await user.click(within(refusal).getByRole("button", { name: copy.signInAction }));
      expect(await screen.findByRole("dialog", { name: copy.cardTitle })).toBeInTheDocument();
    } else {
      expect(refusal).toHaveTextContent(copy.trialExhausted);
      await user.click(
        within(refusal).getByRole("button", { name: messages[locale].account.seePlans }),
      );
      expect(state.accountCalls).toEqual(["openWeb:upgrade-cloud"]);
    }
  });

  it.each(
    LOCALES.flatMap((locale) => [
      [locale, "sign-in-required"] as const,
      [locale, "trial-exhausted"] as const,
    ]),
  )("refused explanation picks its copy and action by code (%s, %s)", async (locale, code) => {
    const user = userEvent.setup();
    const copy = messages[locale].freeSessions;
    const state = installFakeApi({ account: SIGNED_OUT });
    renderIn(
      locale,
      <>
        <AskBubble
          row={{
            kind: "ask",
            t: 1,
            question: "q",
            answer: "a",
            askId: "a1",
            evidenceRef: "e",
          }}
          focused={false}
          locale={locale}
          explanationFailed
          explanationFailedMessage="ignored"
          explanationFailedCode={code}
        />
        <FreeSessionsGate />
      </>,
    );

    const refusal = screen.getByTestId("free-sessions-refusal");
    expect(refusal).toHaveAttribute("data-code", code);
    if (code === "sign-in-required") {
      expect(refusal).toHaveTextContent(copy.gateBody);
      await user.click(within(refusal).getByRole("button", { name: copy.signInAction }));
      expect(await screen.findByRole("dialog", { name: copy.cardTitle })).toBeInTheDocument();
    } else {
      expect(refusal).toHaveTextContent(copy.trialExhausted);
      await user.click(
        within(refusal).getByRole("button", { name: messages[locale].account.seePlans }),
      );
      expect(state.accountCalls).toEqual(["openWeb:upgrade-cloud"]);
    }
  });

  it.each(
    LOCALES.flatMap((locale) => [
      [locale, "sign-in-required"] as const,
      [locale, "trial-exhausted"] as const,
    ]),
  )("refused live recap shows the same copy and action (%s, %s)", async (locale, code) => {
    const user = userEvent.setup();
    const copy = messages[locale].freeSessions;
    const state = installFakeApi({
      account: SIGNED_OUT,
      currentSession: { sessionId: "s1", profileSlug: "interview" },
      recapEvents: [{ type: "refused", code }],
    });
    renderIn(
      locale,
      <>
        <AskPanel />
        <FreeSessionsGate />
      </>,
    );

    await user.click(await screen.findByRole("button", { name: messages[locale].ask.recap }));
    const refusal = (await screen.findByTestId("recap-refused")).querySelector(
      '[data-testid="free-sessions-refusal"]',
    ) as HTMLElement;
    expect(refusal).toHaveAttribute("data-code", code);
    if (code === "sign-in-required") {
      expect(refusal).toHaveTextContent(copy.gateBody);
      expect(await screen.findByRole("dialog", { name: copy.cardTitle })).toBeInTheDocument();
    } else {
      expect(refusal).toHaveTextContent(copy.trialExhausted);
      await user.click(
        within(refusal).getByRole("button", { name: messages[locale].account.seePlans }),
      );
      expect(state.accountCalls).toEqual(["openWeb:upgrade-cloud"]);
    }
  });

  it.each(LOCALES)("refused call recap regenerate shows the refusal (%s)", async (locale) => {
    const user = userEvent.setup();
    const copy = messages[locale].freeSessions;
    const state = installFakeApi({
      account: SIGNED_OUT,
      callRecapRegenerateRefusal: "sign-in-required",
    });
    renderIn(
      locale,
      <>
        <RecapCard sessionId="s1" startedAt={1_760_000_000_000} />
        <FreeSessionsGate />
      </>,
    );

    await user.click(await screen.findByRole("button", { name: messages[locale].recap.generate }));
    expect(await screen.findByTestId("recap-free-sessions-refusal")).toHaveTextContent(
      copy.gateBody,
    );
    expect(await screen.findByRole("dialog", { name: copy.cardTitle })).toBeInTheDocument();
    expect(state.accountCalls).toEqual([]);
  });
});

describe("Stale refusal after sign-in", () => {
  it("says what happened and offers no sign-in button", async () => {
    installFakeApi({ account: SIGNED_IN });
    renderIn("en", <FreeSessionsRefusal code="sign-in-required" />);

    const refusal = await screen.findByTestId("free-sessions-refusal");
    expect(refusal).toHaveTextContent(messages.en.freeSessions.cardTitle);
    await waitFor(() => expect(within(refusal).queryByRole("button")).not.toBeInTheDocument());
  });
});

describe("History refused summary", () => {
  it.each(LOCALES)(
    "a sign-in refusal opens the same gate and History stays open (%s)",
    async (locale) => {
      const user = userEvent.setup();
      const copy = messages[locale].freeSessions;
      const state = installFakeApi({
        account: SIGNED_OUT,
        sessionHistory: [FAILED_SESSION],
        generateDigestRefusal: "sign-in-required",
        freeSessions: view({
          local: { used: 3, included: 3 },
          next: "sign-in-required",
        }),
      });
      renderIn(
        locale,
        <>
          <HistoryPage />
          <FreeSessionsGate />
        </>,
      );

      await user.click(await screen.findByText("interview", { exact: false }));
      const summary = await screen.findByRole("region", {
        name: messages[locale].history.summaryFailedTitle,
      });
      await user.click(
        within(summary).getByRole("button", {
          name: messages[locale].history.generateDigestButton,
        }),
      );

      expect(await screen.findByRole("dialog", { name: copy.cardTitle })).toBeInTheDocument();
      expect(state.generateDigestCalls).toEqual(["s-failed"]);
      expect(
        screen.getByRole("navigation", { name: messages[locale].history.title }),
      ).toBeInTheDocument();
    },
  );

  it.each(LOCALES)("a hard refusal shows the refusal with the plans link (%s)", async (locale) => {
    const user = userEvent.setup();
    const copy = messages[locale].freeSessions;
    const state = installFakeApi({
      account: SIGNED_IN,
      sessionHistory: [FAILED_SESSION],
      generateDigestRefusal: "trial-exhausted",
      freeSessions: view({
        local: { used: 3, included: 3 },
        account: { used: 5, included: 5 },
        enforcement: "hard",
        next: "trial-exhausted",
      }),
    });
    renderIn(locale, <HistoryPage />);

    await user.click(await screen.findByText("interview", { exact: false }));
    const summary = await screen.findByRole("region", {
      name: messages[locale].history.summaryFailedTitle,
    });
    await user.click(
      within(summary).getByRole("button", {
        name: messages[locale].history.generateDigestButton,
      }),
    );

    const refusal = await screen.findByTestId("free-sessions-refusal");
    expect(refusal).toHaveTextContent(copy.trialExhausted);
    await user.click(
      within(refusal).getByRole("button", { name: messages[locale].account.seePlans }),
    );
    expect(state.accountCalls).toEqual(["openWeb:upgrade-cloud"]);
  });

  it("a bulk retry refused by free sessions opens the gate without queueing anything", async () => {
    const user = userEvent.setup();
    installFakeApi({
      account: SIGNED_OUT,
      sessionHistory: [FAILED_SESSION],
      redigestRefused: [{ sessionId: "s-failed", code: "sign-in-required" }],
      freeSessions: view({
        local: { used: 3, included: 3 },
        next: "sign-in-required",
      }),
    });
    renderIn(
      "en",
      <>
        <HistoryPage />
        <FreeSessionsGate />
      </>,
    );

    await user.click(await screen.findByRole("button", { name: /Retry .*failed summary/i }));
    expect(
      await screen.findByRole("dialog", { name: messages.en.freeSessions.cardTitle }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /retrying/i })).not.toBeInTheDocument();
  });
});

describe("Soft-exhaustion notice", () => {
  it.each(LOCALES)(
    "shows once per launch, closable, and not during a call (%s)",
    async (locale) => {
      const user = userEvent.setup();
      installFakeApi({
        account: SIGNED_IN,
        freeSessions: view({
          local: { used: 3, included: 3 },
          account: { used: 5, included: 5 },
          next: "soft-exhausted",
        }),
        currentSession: { sessionId: "s1", profileSlug: "interview" },
      });
      const first = renderIn(locale, <FreeSessionsNotice />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.queryByTestId("free-sessions-notice")).not.toBeInTheDocument();

      first.unmount();
      installFakeApi({
        account: SIGNED_IN,
        freeSessions: view({
          local: { used: 3, included: 3 },
          account: { used: 5, included: 5 },
          next: "soft-exhausted",
        }),
      });
      const second = renderIn(locale, <FreeSessionsNotice />);

      const notice = await screen.findByTestId("free-sessions-notice");
      expect(notice).toHaveTextContent(messages[locale].freeSessions.notice);
      await user.click(
        within(notice).getByRole("button", { name: messages[locale].freeSessions.close }),
      );
      expect(screen.queryByTestId("free-sessions-notice")).not.toBeInTheDocument();

      // A second mount in the same launch stays closed.
      second.unmount();
      renderIn(locale, <FreeSessionsNotice />);
      await act(async () => {
        await Promise.resolve();
      });
      expect(screen.queryByTestId("free-sessions-notice")).not.toBeInTheDocument();
    },
  );

  it("does not show for a hard exhaustion", async () => {
    installFakeApi({
      account: SIGNED_IN,
      freeSessions: view({
        local: { used: 3, included: 3 },
        account: { used: 5, included: 5 },
        enforcement: "hard",
        next: "trial-exhausted",
      }),
    });
    renderWithProviders(<FreeSessionsNotice />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.queryByTestId("free-sessions-notice")).not.toBeInTheDocument();
  });
});

describe("Settings free sessions", () => {
  it.each(LOCALES)("shows local and account counts and what counts (%s)", async (locale) => {
    installFakeApi({
      account: SIGNED_IN,
      freeSessions: view({
        local: { used: 3, included: 3 },
        account: { used: 2, included: 5 },
      }),
    });
    renderIn(locale, <AccountSettings />);

    const block = await screen.findByTestId("account-free-sessions");
    expect(block).toHaveTextContent(
      messages[locale].freeSessions.settingsLocalCount
        .replace("{used}", "3")
        .replace("{included}", "3"),
    );
    expect(block).toHaveTextContent(
      messages[locale].freeSessions.settingsAccountCount
        .replace("{used}", "2")
        .replace("{included}", "5"),
    );
    expect(block).toHaveTextContent(messages[locale].freeSessions.whatCounts);
  });

  it("shows only the local count signed out", async () => {
    installFakeApi({
      account: SIGNED_OUT,
      freeSessions: view({ local: { used: 1, included: 3 } }),
    });
    renderWithProviders(<AccountSettings />);
    const block = await screen.findByTestId("account-free-sessions");
    expect(screen.getByTestId("free-sessions-local-count")).toHaveTextContent(
      "This Mac: 1 of 3 free sessions used",
    );
    expect(screen.queryByTestId("free-sessions-account-count")).not.toBeInTheDocument();
    expect(block).toBeInTheDocument();
  });

  it("hides the free-sessions block when the build has no web origin", async () => {
    installFakeApi({
      account: SIGNED_OUT,
      freeSessions: view({ canSignIn: false }),
    });
    renderWithProviders(<AccountSettings />);
    await screen.findByTestId("account-settings");
    expect(screen.queryByTestId("account-free-sessions")).not.toBeInTheDocument();
  });
});
