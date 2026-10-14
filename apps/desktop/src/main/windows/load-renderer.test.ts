import { describe, expect, it, vi } from "vitest";
import { loadRenderer } from "./load-renderer";

const target = () => ({
  loadURL: vi.fn(async (_url: string) => {}),
  loadFile: vi.fn(async (_path: string, _options?: { query?: Record<string, string> }) => {}),
});

describe("loadRenderer", () => {
  it("loads the dev server with the surface query in dev", () => {
    const t = target();
    loadRenderer(t, {
      surface: "widget",
      isDev: true,
      devServerUrl: "http://localhost:5173",
      rendererIndexPath: "/out/index.html",
    });
    expect(t.loadURL).toHaveBeenCalledWith("http://localhost:5173/?surface=widget");
  });
  it("loads the built index with the surface query otherwise", () => {
    const t = target();
    loadRenderer(t, {
      surface: "main",
      isDev: false,
      devServerUrl: undefined,
      rendererIndexPath: "/out/index.html",
    });
    expect(t.loadFile).toHaveBeenCalledWith("/out/index.html", { query: { surface: "main" } });
  });
  it("loads the selector popover through the same entry, told which surface it is", () => {
    const t = target();
    loadRenderer(t, {
      surface: "popover",
      isDev: true,
      devServerUrl: "http://localhost:5173",
      rendererIndexPath: "/out/index.html",
    });
    expect(t.loadURL).toHaveBeenCalledWith("http://localhost:5173/?surface=popover");
    const built = target();
    loadRenderer(built, {
      surface: "popover",
      isDev: false,
      devServerUrl: undefined,
      rendererIndexPath: "/out/index.html",
    });
    expect(built.loadFile).toHaveBeenCalledWith("/out/index.html", {
      query: { surface: "popover" },
    });
  });
  it("paints the acceptance marker only on the widget surface", () => {
    const s = target();
    loadRenderer(s, {
      surface: "widget",
      isDev: false,
      devServerUrl: undefined,
      rendererIndexPath: "/x",
      acceptanceMarkerColor: "#ff0000",
    });
    expect(String(s.loadURL.mock.calls[0]![0])).toMatch(/^data:text\/html,.*%23ff0000/);
    const m = target();
    loadRenderer(m, {
      surface: "main",
      isDev: false,
      devServerUrl: undefined,
      rendererIndexPath: "/x",
      acceptanceMarkerColor: "#ff0000",
    });
    expect(m.loadFile).toHaveBeenCalled();
  });
});
