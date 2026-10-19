import { createFileRoute } from "@tanstack/react-router";
import { HowTab } from "@/components/dashboard/how-tab";

export const Route = createFileRoute("/dashboard/how")({
  head: () => ({ meta: [{ title: "How it works · Yui" }] }),
  component: HowTab,
});
