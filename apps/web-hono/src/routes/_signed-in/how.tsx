import { createFileRoute } from "@tanstack/react-router";
import { HowTab } from "@/components/dashboard/how-tab";

export const Route = createFileRoute("/_signed-in/how")({
  head: () => ({ meta: [{ title: "How it works · Yui" }] }),
  component: HowTab,
});
