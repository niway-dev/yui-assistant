import { describe, expect, it } from "vitest";
import { buildSocialProviders } from "./social-providers";

describe("buildSocialProviders", () => {
  it("registers nothing without credentials, so the API boots in dev and CI", () => {
    expect(buildSocialProviders({})).toEqual({});
  });

  it.each([
    ["only the Google id", { GOOGLE_CLIENT_ID: "id" }],
    ["only the Google secret", { GOOGLE_CLIENT_SECRET: "secret" }],
    ["empty Google values", { GOOGLE_CLIENT_ID: "", GOOGLE_CLIENT_SECRET: "" }],
    ["only the GitHub id", { GITHUB_CLIENT_ID: "id" }],
    ["only the GitHub secret", { GITHUB_CLIENT_SECRET: "secret" }],
  ])("registers no provider with %s", (_label, env) => {
    expect(buildSocialProviders(env)).toEqual({});
  });

  it("turns Google on when both values exist: account chooser, redirect flow only", () => {
    const providers = buildSocialProviders({
      GOOGLE_CLIENT_ID: "google-id",
      GOOGLE_CLIENT_SECRET: "google-secret",
    });
    expect(Object.keys(providers)).toEqual(["google"]);
    expect(providers.google).toEqual({
      clientId: "google-id",
      clientSecret: "google-secret",
      prompt: "select_account",
      disableIdTokenSignIn: true,
    });
  });

  it("turns GitHub on when both values exist, with the default scopes", () => {
    const providers = buildSocialProviders({
      GITHUB_CLIENT_ID: "github-id",
      GITHUB_CLIENT_SECRET: "github-secret",
    });
    expect(Object.keys(providers)).toEqual(["github"]);
    expect(providers.github).toEqual({ clientId: "github-id", clientSecret: "github-secret" });
  });

  it("keeps each provider independent of the others", () => {
    const providers = buildSocialProviders({
      GOOGLE_CLIENT_ID: "google-id",
      GOOGLE_CLIENT_SECRET: "google-secret",
      GITHUB_CLIENT_ID: "github-id",
      GITHUB_CLIENT_SECRET: "github-secret",
      APPLE_CLIENT_ID: "apple-id",
    });
    expect(Object.keys(providers).sort()).toEqual(["github", "google"]);
  });
});
