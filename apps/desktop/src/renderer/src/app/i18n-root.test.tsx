import { memo, useRef, useState } from "react";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  I18nProvider,
  messages,
  useLocale,
  useSetLocale,
  type Locale,
} from "@invisible-assistant/i18n";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { installFakeApi } from "@renderer/test/fake-api";
import { DEFAULT_SETTINGS } from "@renderer/test/render";
import { I18nRoot } from "./i18n-root";
import { hydrateSettings, subscribeToSettings } from "./settings-store";

/**
 * The guarantee under test: a consumer of `useLocale()` re-renders when the
 * locale changes, and *only* then.
 *
 * It was not true. `I18nProvider` published `{ locale, setLocale }` as one
 * object, rebuilt whenever the host's `onLocaleChange` was a new function —
 * which an inline arrow is on every host render — so every `useLocale()`
 * consumer re-rendered with the provider, straight past any value-based
 * `memo` below it. The desktop's thread caught it: a finished bubble's render
 * count went from 1 to 52 as unrelated events were appended. The provider now
 * publishes the locale string and a fixed-identity setter separately, and
 * subscribes to the outside world once; this test is what keeps it that way.
 */

let probeRenders = 0;

/** Memoised on no props at all: the only thing that can re-render it is context. */
const Probe = memo(function Probe() {
  probeRenders += 1;
  return <span data-testid="probe">{useLocale()}</span>;
});

function Switcher() {
  const setLocale = useSetLocale();
  return (
    <button type="button" onClick={() => setLocale("es")}>
      switch to es
    </button>
  );
}

/**
 * The real provider stack above the thread: settings, then i18n, with a
 * parent that can be re-rendered at will — the same shape that made the
 * provider rebuild its value.
 */
function Harness() {
  const [tick, setTick] = useState(0);
  return (
    <I18nRoot>
      <Probe />
      <Switcher />
      <button type="button" onClick={() => setTick((n) => n + 1)}>
        re-render {tick}
      </button>
    </I18nRoot>
  );
}

describe("I18nRoot — what re-renders a useLocale() consumer", () => {
  beforeEach(() => {
    probeRenders = 0;
    installFakeApi();
    // What `main.tsx` does before its first paint: seed the store, then follow
    // main's broadcasts. The tests below render only the i18n half.
    hydrateSettings(DEFAULT_SETTINGS);
    subscribeToSettings();
  });

  it("does not re-render a memoised consumer when the providers above it re-render", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(probeRenders).toBe(1);

    await user.click(screen.getByRole("button", { name: /re-render/ }));
    await user.click(screen.getByRole("button", { name: /re-render/ }));
    await user.click(screen.getByRole("button", { name: /re-render/ }));

    expect(screen.getByRole("button", { name: "re-render 3" })).toBeInTheDocument();
    expect(probeRenders).toBe(1);
  });

  it("re-renders it exactly once when the locale actually changes", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.getByTestId("probe")).toHaveTextContent("en");

    await user.click(screen.getByRole("button", { name: "switch to es" }));

    expect(screen.getByTestId("probe")).toHaveTextContent("es");
    expect(probeRenders).toBe(2);
  });

  it("subscribes to settings changes once, however often the providers re-render", async () => {
    const user = userEvent.setup();
    const onChanged = vi.spyOn(window.api.settings, "onChanged");
    // Re-installed after the spy so this assertion can see it; it replaces the
    // one `beforeEach` made rather than adding a second.
    subscribeToSettings();
    render(<Harness />);

    await user.click(screen.getByRole("button", { name: /re-render/ }));
    await user.click(screen.getByRole("button", { name: /re-render/ }));

    // Two subscribers, each once: the settings store and `I18nRoot`. Before
    // the fix `I18nRoot` tore its subscription down and set it back up on
    // every one of those re-renders.
    expect(onChanged).toHaveBeenCalledTimes(2);
  });

  it("still follows a locale change made outside the renderer", async () => {
    render(<Harness />);
    expect(screen.getByTestId("probe")).toHaveTextContent("en");

    // The fake's `update` notifies every `settings.onChanged` subscriber, as
    // main does when another window or the tray changes the language.
    await act(async () => {
      await window.api.settings.update({ locale: "es" });
    });

    expect(screen.getByTestId("probe")).toHaveTextContent("es");
  });
});

/**
 * The same guarantee against the *package* alone, with a deliberately hostile
 * host: `I18nProvider` handed fresh inline arrows on every render. `I18nRoot`
 * memoises its callbacks, so the block above passes even on the old provider —
 * this block is what fails on it. Both halves of the fix are covered by one
 * of the two.
 */
function HostileHost({ onLocaleChange }: { onLocaleChange: (locale: Locale) => void }) {
  const [tick, setTick] = useState(0);
  const subscriptions = useRef(0);
  return (
    <I18nProvider
      initialLocale="en"
      messagesByLocale={messages}
      // New function objects on every render — the shape that used to rebuild
      // the provider's value and re-subscribe on each one.
      onLocaleChange={(locale) => onLocaleChange(locale)}
      subscribeExternal={() => {
        subscriptions.current += 1;
        return () => {};
      }}
    >
      <Probe />
      <Switcher />
      <button type="button" onClick={() => setTick((n) => n + 1)}>
        re-render {tick}
      </button>
      <span data-testid="subscriptions">{subscriptions.current}</span>
    </I18nProvider>
  );
}

describe("I18nProvider — with a host that passes inline callbacks", () => {
  beforeEach(() => {
    probeRenders = 0;
    installFakeApi();
    // What `main.tsx` does before its first paint: seed the store, then follow
    // main's broadcasts. The tests below render only the i18n half.
    hydrateSettings(DEFAULT_SETTINGS);
    subscribeToSettings();
  });

  it("does not re-render a memoised useLocale() consumer when the host re-renders", async () => {
    const user = userEvent.setup();
    render(<HostileHost onLocaleChange={() => {}} />);
    expect(probeRenders).toBe(1);

    await user.click(screen.getByRole("button", { name: /re-render/ }));
    await user.click(screen.getByRole("button", { name: /re-render/ }));
    await user.click(screen.getByRole("button", { name: /re-render/ }));

    expect(screen.getByRole("button", { name: "re-render 3" })).toBeInTheDocument();
    expect(probeRenders).toBe(1);
  });

  it("subscribes to the outside world once, not once per host render", async () => {
    const user = userEvent.setup();
    render(<HostileHost onLocaleChange={() => {}} />);

    await user.click(screen.getByRole("button", { name: /re-render/ }));
    await user.click(screen.getByRole("button", { name: /re-render/ }));

    // Read after the re-renders so the span shows the count as it stands.
    expect(screen.getByTestId("subscriptions")).toHaveTextContent("1");
  });

  it("still calls the host's latest onLocaleChange when the locale is set", async () => {
    const user = userEvent.setup();
    const onLocaleChange = vi.fn();
    render(<HostileHost onLocaleChange={onLocaleChange} />);

    await user.click(screen.getByRole("button", { name: "switch to es" }));

    expect(onLocaleChange).toHaveBeenCalledWith("es");
    expect(screen.getByTestId("probe")).toHaveTextContent("es");
  });
});
