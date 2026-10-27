import { render, screen } from "@testing-library/react";
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from "@tanstack/react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent } from "@testing-library/react";
import { AccountGate, DashboardShell } from "../dashboard-shell";
import { account, plan } from "./fixtures";

let accountState: {
  isPending: boolean;
  isError: boolean;
  data: ReturnType<typeof account> | undefined;
};
vi.mock("@/lib/account", () => ({
  useAccount: () => ({ ...accountState, refetch: vi.fn() }),
}));

const onSignOut = vi.fn();

async function renderAt(path: string) {
  const root = createRootRoute({
    component: () => (
      <DashboardShell onSignOut={onSignOut}>
        <p>page body</p>
      </DashboardShell>
    ),
  });
  const routes = [
    "/dashboard/plan",
    "/dashboard/macs",
    "/dashboard/billing",
    "/dashboard/how",
    "/dashboard/settings",
  ].map((p) => createRoute({ getParentRoute: () => root, path: p }));
  const router = createRouter({
    routeTree: root.addChildren(routes),
    history: createMemoryHistory({ initialEntries: [path] }),
  });
  await router.load();
  render(<RouterProvider router={router} />);
  return router;
}

beforeEach(() => {
  onSignOut.mockReset();
  accountState = { isPending: false, isError: false, data: account(plan()) };
});

describe("DashboardShell", () => {
  it("shows the signed-in email and initials in the header", async () => {
    await renderAt("/dashboard/plan");
    expect(await screen.findByText("user@example.com")).toBeInTheDocument();
    expect(screen.getByText("AD")).toBeInTheDocument();
  });

  it("links the logo to the landing and Download to the verified installer", async () => {
    await renderAt("/dashboard/plan");
    expect(await screen.findByRole("link", { name: "Yui" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: /download/i })).toHaveAttribute(
      "href",
      "https://updates.askyui.app/download/latest/yui-arm64.dmg",
    );
  });

  it("renders every page as a real link and highlights the one in the URL", async () => {
    await renderAt("/dashboard/macs");
    const macs = await screen.findByRole("link", { name: "Macs" });
    expect(macs).toHaveAttribute("href", "/dashboard/macs");
    expect(macs).toHaveAttribute("aria-current", "page");
    for (const [name, href] of [
      ["Plan", "/dashboard/plan"],
      ["Billing", "/dashboard/billing"],
      ["How it works", "/dashboard/how"],
      ["Settings", "/dashboard/settings"],
    ]) {
      const link = screen.getByRole("link", { name });
      expect(link).toHaveAttribute("href", href);
      expect(link).not.toHaveAttribute("aria-current");
    }
  });

  it("navigates between pages by URL", async () => {
    const router = await renderAt("/dashboard/plan");
    fireEvent.click(await screen.findByRole("link", { name: "Billing" }));
    await vi.waitFor(() => expect(router.state.location.pathname).toBe("/dashboard/billing"));
    expect(screen.getByRole("link", { name: "Billing" })).toHaveAttribute("aria-current", "page");
  });

  it("calls onSignOut from the nav", async () => {
    await renderAt("/dashboard/plan");
    fireEvent.click(await screen.findByRole("button", { name: "Sign out" }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });
});

describe("AccountGate", () => {
  it("renders children with the account", () => {
    render(<AccountGate>{(a) => <p>{a.user.email}</p>}</AccountGate>);
    expect(screen.getByText("user@example.com")).toBeInTheDocument();
  });

  it("shows loading and error states", () => {
    accountState = { isPending: true, isError: false, data: undefined };
    const { rerender } = render(<AccountGate>{() => <p>ready</p>}</AccountGate>);
    expect(screen.getByText("Loading your account…")).toBeInTheDocument();

    accountState = { isPending: false, isError: true, data: undefined };
    rerender(<AccountGate>{() => <p>ready</p>}</AccountGate>);
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn’t load your account.");
  });
});
