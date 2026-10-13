import { describe, expect, it, vi } from "vitest";
import { quitWithDevParent } from "./quit-with-dev-parent";

function harness(isPackaged: boolean, parentPid = 4242) {
  let pid = parentPid;
  let tick: (() => void) | null = null;
  let hangup: (() => void) | null = null;
  const quit = vi.fn();
  quitWithDevParent({
    isPackaged,
    quit,
    getParentPid: () => pid,
    onSignal: (_signal, handler) => {
      hangup = handler;
    },
    setInterval: (handler) => {
      tick = handler;
      return {};
    },
  });
  return {
    quit,
    tick: () => tick?.(),
    hangup: () => hangup?.(),
    orphan: () => {
      pid = 1;
    },
    watching: () => tick !== null || hangup !== null,
  };
}

describe("quitWithDevParent", () => {
  it("quits a development run once its parent is gone and launchd has adopted it", () => {
    const run = harness(false);

    run.tick();
    expect(run.quit).not.toHaveBeenCalled();

    run.orphan();
    run.tick();
    expect(run.quit).toHaveBeenCalledTimes(1);
  });

  it("quits a development run when the terminal hangs up", () => {
    const run = harness(false);

    run.hangup();

    expect(run.quit).toHaveBeenCalledTimes(1);
  });

  it("quits only once, however many signals and ticks follow", () => {
    const run = harness(false);

    run.hangup();
    run.orphan();
    run.tick();
    run.tick();

    expect(run.quit).toHaveBeenCalledTimes(1);
  });

  it("never watches a packaged app, whose parent is launchd by design", () => {
    const run = harness(true, 1);

    run.tick();

    expect(run.watching()).toBe(false);
    expect(run.quit).not.toHaveBeenCalled();
  });
});
