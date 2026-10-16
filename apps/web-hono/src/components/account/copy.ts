/** Copy for the Account page (English only; the landing's locale catalog does not cover it yet). */

export type AccountMode = "signup" | "signin";
export type AccountPlan = "license" | "cloud";

export interface ModeCopy {
  eyebrow: string;
  title: string;
  titleItalic: string;
  lead: string;
  points: string[];
  submitLabel: string;
}

export const MODE_COPY: Record<AccountMode, ModeCopy> = {
  signup: {
    eyebrow: "START YOUR 14-DAY TRIAL",
    title: "One account.",
    titleItalic: "Every call after.",
    lead: "Your account holds the plan, your Macs and billing. Everything Yui hears stays on your Mac — the account never sees a transcript.",
    points: [
      "Trial starts on first activation, not today",
      "Switch between License and Cloud any time",
      "Two Macs included, add more from the dashboard",
    ],
    submitLabel: "Create account",
  },
  signin: {
    eyebrow: "WELCOME BACK",
    title: "Sign in to",
    titleItalic: "your account.",
    lead: "Manage your plan, activate a new Mac or update billing. Your Macs stay signed in; this is only for the account.",
    points: [
      "Magic link or Apple — no password",
      "Sessions on this site expire after 30 days",
      "Your Macs never need to sign in again",
    ],
    submitLabel: "Send sign-in link",
  },
};

export const PLANS: {
  id: AccountPlan;
  name: string;
  blurb: string;
  price: string;
}[] = [
  { id: "license", name: "License", blurb: "Your models or keys", price: "$8" },
  { id: "cloud", name: "Yui Cloud", blurb: "Models included", price: "$24" },
];
