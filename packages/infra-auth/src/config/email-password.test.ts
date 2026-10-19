import { describe, expect, it } from "vitest";
import { emailPasswordSignInEnabled } from "./email-password";

describe("emailPasswordSignInEnabled", () => {
  it.each([undefined, "", "true", "1", "Enabled"])("is off when the flag is %j", (flag) => {
    expect(emailPasswordSignInEnabled({ flag, authUrl: "https://askyui.app" })).toBe(false);
    expect(emailPasswordSignInEnabled({ flag, authUrl: undefined })).toBe(false);
  });

  it.each([undefined, "http://localhost:3001", "http://127.0.0.1:3000"])(
    "is on locally when the flag is exactly 'enabled' (auth URL %j)",
    (authUrl) => {
      expect(emailPasswordSignInEnabled({ flag: "enabled", authUrl })).toBe(true);
    },
  );

  it("refuses the flag on a deployed host", () => {
    expect(() =>
      emailPasswordSignInEnabled({ flag: "enabled", authUrl: "https://askyui.app" }),
    ).toThrow(/refused/);
  });
});
