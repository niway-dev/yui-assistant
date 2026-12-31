import { useCallback, useEffect, useRef, useState } from "react";
import { INCLUDED_SEATS } from "@invisible-assistant/domain/constants";
import {
  Badge,
  Button,
  Card,
  Cluster,
  ConfirmDialog,
  DataTable,
  EmptyState,
  FilterBar,
  FilterField,
  Input,
  PanelContent,
  SectionHeader,
  Stack,
  Text,
  UserCell,
  useToast,
} from "niway-admin-kit/ui";
import type { DataTableColumn } from "niway-admin-kit/ui";
import {
  blockPerson,
  describeOpsError,
  formatDate,
  isApiNotLinked,
  listPeople,
  unblockPerson,
} from "./people-api";
import type { Person } from "./people-api";
import { PersonDrawer } from "./person-drawer";

const peopleColumns: DataTableColumn<Person>[] = [
  {
    id: "name",
    header: "Account",
    cell: (row) => <UserCell name={row.name} email={row.email} />,
  },
  {
    id: "plan",
    header: "Plan",
    cell: (row) =>
      row.plan === null ? (
        <Badge>None</Badge>
      ) : (
        <Badge tone="accent">{`${row.plan.kind} · ${row.plan.status}`}</Badge>
      ),
  },
  {
    id: "activeDeviceCount",
    header: "Devices",
    cell: (row) => `${row.activeDeviceCount} / ${INCLUDED_SEATS}`,
  },
  { id: "createdAt", header: "Created", cell: (row) => formatDate(row.createdAt) },
  {
    id: "blocked",
    header: "Status",
    cell: (row) => (
      <Badge tone={row.blocked ? "danger" : "positive"} dot>
        {row.blocked ? "Blocked" : "Active"}
      </Badge>
    ),
  },
];

type PendingChange = { person: Person; action: "block" | "unblock" };

export function PeopleSection() {
  const toast = useToast();

  const [query, setQuery] = useState("");
  const [peopleVersion, setPeopleVersion] = useState(0);
  const [people, setPeople] = useState<Person[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [peopleError, setPeopleError] = useState<string | null>(null);
  const [unlinked, setUnlinked] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const peopleRequest = useRef(0);

  const [selected, setSelected] = useState<Person | null>(null);
  const [pending, setPending] = useState<PendingChange | null>(null);

  const refreshPeople = useCallback(() => {
    setPeopleVersion((version) => version + 1);
  }, []);

  useEffect(() => {
    return () => {
      peopleRequest.current += 1;
    };
  }, []);

  useEffect(() => {
    const request = ++peopleRequest.current;
    const trimmed = query.trim();
    setPeopleError(null);
    setPeople(null);
    setNextCursor(null);
    setLoadingMore(false);
    if (trimmed.length === 1) {
      setPeople([]);
      return;
    }
    const timer = setTimeout(
      () => {
        listPeople(trimmed ? { query: trimmed } : {}).then(
          (page) => {
            if (request !== peopleRequest.current) return;
            setUnlinked(false);
            setPeople(page.people);
            setNextCursor(page.nextCursor);
          },
          (error) => {
            if (request !== peopleRequest.current) return;
            if (isApiNotLinked(error)) {
              setUnlinked(true);
              return;
            }
            setPeopleError(describeOpsError(error));
          },
        );
      },
      trimmed ? 250 : 0,
    );
    return () => clearTimeout(timer);
  }, [query, peopleVersion]);

  async function loadMorePeople() {
    if (!nextCursor || loadingMore) return;
    const request = peopleRequest.current;
    const trimmed = query.trim();
    setLoadingMore(true);
    try {
      const page = await listPeople({
        cursor: nextCursor,
        ...(trimmed ? { query: trimmed } : {}),
      });
      if (request !== peopleRequest.current) return;
      setPeople((current) => [...(current ?? []), ...page.people]);
      setNextCursor(page.nextCursor);
    } catch (error) {
      if (request !== peopleRequest.current) return;
      if (isApiNotLinked(error)) {
        setUnlinked(true);
        return;
      }
      toast({
        tone: "error",
        title: "Could not load more accounts",
        description: describeOpsError(error),
      });
    } finally {
      if (request === peopleRequest.current) setLoadingMore(false);
    }
  }

  async function confirmAccessChange() {
    if (!pending) return;
    const { person, action } = pending;
    let result: { found: boolean } | null = null;
    let failure: string | null = null;
    try {
      result = action === "block" ? await blockPerson(person.id) : await unblockPerson(person.id);
    } catch (error) {
      failure = describeOpsError(error);
    } finally {
      setPeopleVersion((version) => version + 1);
    }
    if (failure) throw new Error(failure);
    if (!result?.found) throw new Error("That account no longer exists.");
    toast({
      tone: "success",
      title:
        action === "block" ? `${person.name} is blocked.` : `${person.name} can sign in again.`,
    });
  }

  if (unlinked) {
    return (
      <PanelContent>
        <SectionHeader title="People" meta="Manage Yui Cloud accounts, plans and Macs." />
        <Card>
          <EmptyState
            icon="cloud-off"
            title="Yui Cloud is not linked"
            description="Yui Cloud is not linked to ops yet. Set YUI_CLOUD_URL and OPS_API_SECRET, then reload the page to manage accounts."
          />
        </Card>
      </PanelContent>
    );
  }

  const queryLength = query.trim().length;
  const searchTruncated =
    queryLength >= 2 && nextCursor === null && people !== null && people.length === 10;

  return (
    <PanelContent>
      <SectionHeader
        title="People"
        meta="Search accounts, manage plans and Macs, and block or unblock sign-in."
      />
      <Stack gap="md">
        <FilterBar>
          <FilterField width={320}>
            <Input
              iconLeft="search"
              aria-label="Search accounts"
              placeholder="Search by name or email"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
          </FilterField>
        </FilterBar>
        {searchTruncated ? (
          <Text muted small>
            Showing the first 10 matches. Refine your search.
          </Text>
        ) : null}
        <DataTable
          aria-label="Accounts"
          rows={people}
          columns={peopleColumns}
          error={peopleError}
          onRetry={() => setPeopleVersion((version) => version + 1)}
          empty={
            <EmptyState
              icon="users"
              title={
                queryLength === 1
                  ? "Type at least 2 characters to search"
                  : queryLength > 1
                    ? "No accounts found"
                    : "No accounts yet"
              }
              description={
                queryLength === 1
                  ? "Search accounts by name or email."
                  : queryLength > 1
                    ? "Try another name or email."
                    : "Accounts appear here after they sign in to Yui Cloud."
              }
              compact
            />
          }
          rowActions={(row) => (
            <Cluster gap="xs" justify="end">
              <Button size="sm" variant="secondary" onClick={() => setSelected(row)}>
                Manage
              </Button>
              <Button
                size="sm"
                variant={row.blocked ? "secondary" : "danger"}
                onClick={() =>
                  setPending({ person: row, action: row.blocked ? "unblock" : "block" })
                }
              >
                {row.blocked ? "Unblock" : "Block"}
              </Button>
            </Cluster>
          )}
          footer={
            nextCursor ? (
              <Button
                variant="secondary"
                loading={loadingMore}
                onClick={() => void loadMorePeople()}
              >
                Load more
              </Button>
            ) : undefined
          }
        />
      </Stack>

      <ConfirmDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        title={
          pending
            ? `${pending.action === "block" ? "Block" : "Unblock"} ${pending.person.name}?`
            : ""
        }
        description={
          pending?.action === "block"
            ? `${pending.person.name} will be signed out of Yui Cloud and won't be able to sign in again. Their synced data is kept, and they can still use Yui locally without signing in.`
            : pending
              ? `${pending.person.name} will be able to sign in to Yui Cloud again.`
              : ""
        }
        confirmLabel={pending?.action === "unblock" ? "Unblock" : "Block"}
        cancelLabel="Cancel"
        tone={pending?.action === "block" ? "danger" : "default"}
        onConfirm={confirmAccessChange}
      />

      <PersonDrawer
        key={selected?.id ?? "closed"}
        person={selected}
        onOpenChange={(open) => {
          if (!open) setSelected(null);
        }}
        onChanged={refreshPeople}
      />
    </PanelContent>
  );
}
