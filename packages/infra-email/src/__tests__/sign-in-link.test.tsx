import { render } from "@react-email/render";
import { describe, expect, it } from "vitest";
import { SignInLinkEmail } from "../templates/sign-in-link";

// A URL with characters that must be escaped in HTML attributes and text.
const url = "https://askyui.app/api/auth/magic-link/verify?token=a1b2&callbackURL=%2Fdashboard";

describe("SignInLinkEmail", () => {
  it("renders the link as a button and as a copyable fallback in HTML", async () => {
    const html = await render(<SignInLinkEmail url={url} expiresInMinutes={15} />);

    // `&` is encoded as `&amp;` inside the href attribute, which is the correct HTML form.
    expect(html).toContain(`href="${url.replaceAll("&", "&amp;")}"`);
    expect(html.match(/href="https:\/\/askyui\.app/g)?.length).toBe(2);
    expect(html).not.toContain(`href="${url}"`);
    expect(html).toContain("Sign in to Yui");
    expect(html).toContain("works for 15 minutes");
    expect(html).toContain("you can ignore this email");
  });

  it("renders the full link, the expiry and the ignore notice in plain text", async () => {
    const text = await render(<SignInLinkEmail url={url} expiresInMinutes={15} />, {
      plainText: true,
    });

    expect(text).toContain(url);
    expect(text).toContain("works for 15 minutes");
    expect(text).toContain("you can ignore this email");
    expect(text).not.toContain("<");
  });

  it("has no tracking pixel or image", async () => {
    const html = await render(<SignInLinkEmail url={url} expiresInMinutes={15} />);

    expect(html).not.toMatch(/<img/i);
  });

  it("escapes markup in the URL", async () => {
    const hostile = 'https://askyui.app/x?a="><script>alert(1)</script>';
    const html = await render(<SignInLinkEmail url={hostile} expiresInMinutes={15} />);

    expect(html).not.toContain("<script>");
  });
});
