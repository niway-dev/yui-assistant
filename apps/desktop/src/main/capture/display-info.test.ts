import { describe, expect, it } from "vitest";
import { displayName, toCaptureDisplayOption } from "./display-info";

const display = {
  id: 2,
  label: "Built-in Retina Display",
  size: { width: 1512, height: 982 },
  scaleFactor: 2,
  internal: true,
};

describe("displayName", () => {
  it("uses the platform's own label", () => {
    expect(displayName({ label: "DELL U2723QE" }, 1)).toBe("DELL U2723QE");
  });

  it("numbers a display the platform did not name, from its position in the list", () => {
    expect(displayName({ label: "" }, 0)).toBe("Display 1");
    expect(displayName({ label: "   " }, 2)).toBe("Display 3");
  });
});

describe("toCaptureDisplayOption", () => {
  it("carries what the rail needs: the name, the scale factor and whether it is the laptop's panel", () => {
    expect(toCaptureDisplayOption(display, 1, 2)).toEqual({
      id: "2",
      label: "Display 2 (1512×982)",
      isPrimary: true,
      width: 1512,
      height: 982,
      name: "Built-in Retina Display",
      scaleFactor: 2,
      internal: true,
    });
  });

  it("keeps the id a string and marks only the primary display", () => {
    expect(toCaptureDisplayOption({ ...display, id: 7 }, 0, 2)).toMatchObject({
      id: "7",
      isPrimary: false,
    });
  });
});
