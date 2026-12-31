import { useEffect, useState } from "react";
import { deviceStatusAt } from "@invisible-assistant/domain/accounts";
import {
  Badge,
  Button,
  Card,
  Cluster,
  ConfirmDialog,
  Drawer,
  FormField,
  Heading,
  Input,
  Padded,
  Select,
  Stack,
  Text,
  useToast,
} from "niway-admin-kit/ui";
import type { SelectOption } from "niway-admin-kit/ui";
import {
  clearPlan,
  describeOpsError,
  formatDate,
  getPerson,
  revokeDevice,
  setPlan,
} from "./people-api";
import type { Device, Person, PersonDetail } from "./people-api";

const KIND_OPTIONS: readonly SelectOption<"license" | "cloud">[] = [
  { value: "license", label: "License" },
  { value: "cloud", label: "Cloud" },
];

const STATUS_OPTIONS: readonly SelectOption<"trial" | "active" | "canceled">[] = [
  { value: "trial", label: "Trial" },
  { value: "active", label: "Active" },
  { value: "canceled", label: "Canceled" },
];

const DAY_MS = 24 * 60 * 60 * 1000;
const TRIAL_DAYS = 14;

function dateInputValue(timestamp: number): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString().slice(0, 10);
}

function dateInputTimestamp(value: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1970 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }
  const timestamp = date.getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
}

function datePlusDays(value: string, days: number): string {
  const existing = dateInputTimestamp(value);
  const now = Date.now();
  const base = existing !== null && existing > now ? existing : now;
  return new Date(base + days * DAY_MS).toISOString().slice(0, 10);
}

function deviceBadge(device: Device, now: Date) {
  if (device.revokedAt !== null) {
    return (
      <Badge tone="neutral" dot>
        Revoked
      </Badge>
    );
  }
  const status = deviceStatusAt(new Date(device.lastCheckAt), now);
  if (status.status === "active") {
    return (
      <Badge tone="positive" dot>
        Active
      </Badge>
    );
  }
  if (status.status === "offline") {
    const days = status.graceDaysLeft ?? 0;
    return (
      <Badge tone="warning" dot>
        {`Offline (${days} ${days === 1 ? "day" : "days"} left)`}
      </Badge>
    );
  }
  return (
    <Badge tone="danger" dot>
      Expired
    </Badge>
  );
}

type PersonDrawerProps = {
  person: Person | null;
  onOpenChange: (open: boolean) => void;
  onChanged: () => void;
};

export function PersonDrawer({ person, onOpenChange, onChanged }: PersonDrawerProps) {
  const toast = useToast();
  const personId = person?.id ?? null;

  const [detail, setDetail] = useState<PersonDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);

  const [kind, setKind] = useState<"license" | "cloud">("cloud");
  const [status, setStatus] = useState<"trial" | "active" | "canceled">("trial");
  const [trialEndsAtText, setTrialEndsAtText] = useState("");
  const [savingPlan, setSavingPlan] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [pendingRevoke, setPendingRevoke] = useState<Device | null>(null);

  useEffect(() => {
    if (!personId) {
      setDetail(null);
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    getPerson(personId).then(
      (response) => {
        if (cancelled) return;
        setDetail(response.person);
        if (!response.person) setError("That account no longer exists.");
        setLoading(false);
      },
      (cause) => {
        if (cancelled) return;
        setError(describeOpsError(cause));
        setLoading(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [personId, version]);

  useEffect(() => {
    const plan = detail?.plan ?? null;
    setKind(plan?.kind ?? "cloud");
    setStatus(plan?.status ?? "trial");
    setTrialEndsAtText(plan?.trialEndsAt ? dateInputValue(plan.trialEndsAt) : "");
  }, [detail?.id, detail?.plan?.kind, detail?.plan?.status, detail?.plan?.trialEndsAt]);

  function refresh() {
    setVersion((current) => current + 1);
    onChanged();
  }

  async function savePlan() {
    if (!detail) return;
    const trialEndsAt = dateInputTimestamp(trialEndsAtText);
    if (trialEndsAtText.trim().length > 0 && trialEndsAt === null) {
      toast({ tone: "error", title: "Enter a valid trial end date." });
      return;
    }
    setSavingPlan(true);
    try {
      const result = await setPlan({
        userId: detail.id,
        kind,
        status,
        trialEndsAt,
      });
      if (!result.found) {
        toast({ tone: "error", title: "That account no longer exists." });
      } else {
        toast({ tone: "success", title: "Plan saved." });
      }
    } catch (cause) {
      toast({
        tone: "error",
        title: "Could not save the plan",
        description: describeOpsError(cause),
      });
    } finally {
      setSavingPlan(false);
      refresh();
    }
  }

  async function confirmClearPlan() {
    if (!detail) return;
    try {
      const result = await clearPlan(detail.id);
      if (!result.found) throw new Error("That account no longer exists.");
      toast({ tone: "success", title: "Plan cleared." });
    } catch (cause) {
      throw new Error(
        cause instanceof Error && cause.message === "That account no longer exists."
          ? cause.message
          : describeOpsError(cause),
      );
    } finally {
      refresh();
    }
  }

  async function confirmRevokeDevice() {
    if (!detail || !pendingRevoke) return;
    const device = pendingRevoke;
    try {
      const result = await revokeDevice(detail.id, device.deviceId);
      if (!result.found) throw new Error("That Mac is no longer on this account.");
      toast({
        tone: result.alreadyRevoked ? "warning" : "success",
        title: result.alreadyRevoked
          ? `${device.name} was already revoked.`
          : `${device.name} is revoked.`,
      });
    } catch (cause) {
      throw new Error(
        cause instanceof Error && cause.message === "That Mac is no longer on this account."
          ? cause.message
          : describeOpsError(cause),
      );
    } finally {
      refresh();
    }
  }

  function applyTrialDays(days: number) {
    setTrialEndsAtText(datePlusDays(trialEndsAtText, days));
  }

  const now = new Date();

  return (
    <>
      <Drawer
        open={person !== null}
        onOpenChange={(open) => {
          if (!open) onOpenChange(false);
        }}
        title={detail?.name ?? person?.name ?? "Account"}
        description={detail?.email ?? person?.email ?? ""}
        width={560}
      >
        {error ? (
          <Text tone="danger" role="alert">
            {error}
          </Text>
        ) : null}
        {!detail && loading && !error ? (
          <Text muted role="status">
            Loading…
          </Text>
        ) : null}
        {detail ? (
          <Stack gap="lg">
            <Card>
              <Padded>
                <Stack gap="md">
                  <Cluster justify="between" gap="sm">
                    <Heading level={2}>Plan</Heading>
                    {detail.plan ? (
                      <Badge tone="accent">{`${detail.plan.kind} · ${detail.plan.status}`}</Badge>
                    ) : (
                      <Badge>None</Badge>
                    )}
                  </Cluster>
                  <FormField label="Kind" name="plan-kind">
                    <Select
                      aria-label="Plan kind"
                      value={kind}
                      onValueChange={(value) => setKind(value)}
                      options={KIND_OPTIONS}
                    />
                  </FormField>
                  <FormField label="Status" name="plan-status">
                    <Select
                      aria-label="Plan status"
                      value={status}
                      onValueChange={(value) => setStatus(value)}
                      options={STATUS_OPTIONS}
                    />
                  </FormField>
                  <FormField
                    label="Trial ends at"
                    hint="Leave empty when the trial has not started or no longer applies."
                    name="trial-ends-at"
                  >
                    <Input
                      type="date"
                      aria-label="Trial ends at"
                      value={trialEndsAtText}
                      onChange={(event) => setTrialEndsAtText(event.target.value)}
                    />
                  </FormField>
                  <Cluster gap="sm">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => applyTrialDays(TRIAL_DAYS)}
                    >
                      +14d
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => setTrialEndsAtText("")}>
                      Clear date
                    </Button>
                  </Cluster>
                  <Cluster gap="sm">
                    <Button loading={savingPlan} onClick={() => void savePlan()}>
                      Save plan
                    </Button>
                    {detail.plan ? (
                      <Button variant="danger" onClick={() => setClearOpen(true)}>
                        Clear plan
                      </Button>
                    ) : null}
                  </Cluster>
                </Stack>
              </Padded>
            </Card>

            <Card>
              <Padded>
                <Stack gap="md">
                  <Heading level={2}>Devices</Heading>
                  {detail.devices.length === 0 ? (
                    <Text muted small>
                      No Macs have signed in to this account.
                    </Text>
                  ) : (
                    <Stack gap="md">
                      {detail.devices.map((device) => (
                        <Card key={device.deviceId}>
                          <Padded>
                            <Stack gap="xs">
                              <Cluster justify="between" gap="sm">
                                <Text>{device.name}</Text>
                                {deviceBadge(device, now)}
                              </Cluster>
                              <Text small muted>
                                {`OS ${device.osVersion} · App ${device.appVersion}`}
                              </Text>
                              <Text small muted>
                                {`Last check ${formatDate(device.lastCheckAt)}`}
                              </Text>
                              {device.revokedAt !== null ? (
                                <Text small muted>
                                  {`Revoked ${formatDate(device.revokedAt)}`}
                                </Text>
                              ) : null}
                              {device.revokedAt === null ? (
                                <Cluster justify="end">
                                  <Button
                                    size="sm"
                                    variant="danger"
                                    onClick={() => setPendingRevoke(device)}
                                  >
                                    Revoke
                                  </Button>
                                </Cluster>
                              ) : null}
                            </Stack>
                          </Padded>
                        </Card>
                      ))}
                    </Stack>
                  )}
                </Stack>
              </Padded>
            </Card>
          </Stack>
        ) : null}
      </Drawer>

      <ConfirmDialog
        open={clearOpen}
        onOpenChange={setClearOpen}
        title={detail ? `Clear the plan for ${detail.name}?` : "Clear plan?"}
        description="The account will have no plan until you set one again."
        confirmLabel="Clear plan"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={confirmClearPlan}
      />

      <ConfirmDialog
        open={pendingRevoke !== null}
        onOpenChange={(open) => {
          if (!open) setPendingRevoke(null);
        }}
        title={pendingRevoke ? `Revoke ${pendingRevoke.name}?` : "Revoke Mac?"}
        description={
          pendingRevoke
            ? `${pendingRevoke.name} will be signed out of Yui Cloud and no longer holds a seat.`
            : ""
        }
        confirmLabel="Revoke"
        cancelLabel="Cancel"
        tone="danger"
        onConfirm={confirmRevokeDevice}
      />
    </>
  );
}
