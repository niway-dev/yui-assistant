import { describe, expect, test } from "bun:test";
import { dotenvKeys, mergeFolders, missingKeys, parseArgs } from "./env-pull";

// Synthetic values only: these tests never talk to Infisical.
describe("env-pull", () => {
  test("reads the keys of a dotenv export, quoted or with export", () => {
    expect(dotenvKeys("A='1'\n# comment\n\nexport B=\"2\"\nC=")).toEqual(["A", "B", "C"]);
  });

  test("joins the folders of one target and skips empty ones", () => {
    const text = mergeFolders([
      { folder: "/public", text: "CORS_ORIGIN='http://localhost:3001'\n" },
      { folder: "/email", text: "" },
      { folder: "/auth", text: "BETTER_AUTH_SECRET='fake'\n" },
    ]);
    expect(dotenvKeys(text)).toEqual(["CORS_ORIGIN", "BETTER_AUTH_SECRET"]);
  });

  test("refuses a key defined in two folders instead of picking one", () => {
    expect(() =>
      mergeFolders([
        { folder: "/public", text: "DATABASE_URL='a'" },
        { folder: "/database", text: "DATABASE_URL='b'" },
      ]),
    ).toThrow("DATABASE_URL is defined in both /public and /database");
  });

  test("names every required key the export lacks", () => {
    expect(
      missingKeys("DATABASE_URL='x'", ["DATABASE_URL", "BETTER_AUTH_SECRET", "CORS_ORIGIN"]),
    ).toEqual(["BETTER_AUTH_SECRET", "CORS_ORIGIN"]);
  });

  test("parses --env and --only in both spellings and rejects anything else", () => {
    expect(parseArgs(["--env", "prod", "--only=apps/web/.env"])).toEqual({
      env: "prod",
      only: "apps/web/.env",
    });
    expect(() => parseArgs(["--all"])).toThrow("unknown argument");
    expect(() => parseArgs(["--env"])).toThrow("--env needs a value");
  });
});
