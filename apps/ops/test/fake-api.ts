/** Stands in for Yui Cloud's `/ops/v1/*` routes (apps/cloud), which ops reaches over HTTPS. */
import type {
  OpsDevice,
  OpsPersonSummary,
  OpsPlanSummary,
} from "@invisible-assistant/domain/schemas";
import { afterEach, beforeEach, vi } from "vitest";

export const CLOUD_URL = "https://cloud.test";
export const API_SECRET = "test-ops-api-secret-0123456789abcdef";

const USERS = [
  { id: "yui-ana", email: "ana@example.com", name: "Ana" },
  { id: "yui-bea", email: "bea@example.com", name: "Bea" },
];

export type FakePerson = {
  id: string;
  email: string;
  name: string;
  createdAt: number;
  blocked: boolean;
};

const initialPeople = (): FakePerson[] => [
  {
    id: "yui-ana",
    email: "ana@example.com",
    name: "Ana",
    createdAt: Date.UTC(2026, 0, 2),
    blocked: false,
  },
  {
    id: "yui-bea",
    email: "bea@example.com",
    name: "Bea",
    createdAt: Date.UTC(2026, 0, 3),
    blocked: false,
  },
];

const initialPlans = (): Record<string, OpsPlanSummary> => ({
  "yui-ana": {
    kind: "cloud",
    status: "trial",
    trialEndsAt: Date.UTC(2026, 1, 1),
    updatedAt: Date.UTC(2026, 0, 10),
  },
});

const initialDevices = (): Record<string, OpsDevice[]> => ({
  "yui-ana": [
    {
      deviceId: "dev-ana-1",
      name: "Ana's MacBook Pro",
      osVersion: "15.2",
      appVersion: "0.4.0",
      lastCheckAt: Date.UTC(2026, 1, 2),
      revokedAt: null,
      createdAt: Date.UTC(2026, 0, 5),
    },
    {
      deviceId: "dev-ana-2",
      name: "Ana's Mac mini",
      osVersion: "15.1",
      appVersion: "0.4.0",
      lastCheckAt: Date.UTC(2026, 0, 20),
      revokedAt: Date.UTC(2026, 1, 3),
      createdAt: Date.UTC(2026, 0, 6),
    },
  ],
});

export const fakeState: {
  people: FakePerson[];
  plans: Record<string, OpsPlanSummary>;
  devices: Record<string, OpsDevice[]>;
} = {
  people: initialPeople(),
  plans: initialPlans(),
  devices: initialDevices(),
};

type Asked = { route: string; body: Record<string, unknown>; init: RequestInit };

/** `answer` replaces Yui Cloud's reply, to stand for a server that is down or wrong. */
export const api: { asked: Asked[]; answer?: () => Promise<Response> } = { asked: [] };

const summaryOf = (person: FakePerson): OpsPersonSummary => ({
  id: person.id,
  email: person.email,
  name: person.name,
  createdAt: person.createdAt,
  blocked: person.blocked,
  plan: fakeState.plans[person.id] ?? null,
  activeDeviceCount: (fakeState.devices[person.id] ?? []).filter(
    (device) => device.revokedAt === null,
  ).length,
});

const detailOf = (person: FakePerson) => ({
  ...summaryOf(person),
  devices: fakeState.devices[person.id] ?? [],
});

function requireActor(route: string, body: Record<string, unknown>) {
  if (typeof body.actorEmail !== "string" || body.actorEmail.trim().length === 0) {
    throw new Error(`${route} requires actorEmail`);
  }
}

function reply(route: string, body: Record<string, unknown>): unknown {
  if (route === "users.findByEmail") {
    return { user: USERS.find((user) => user.email === body.email) ?? null };
  }
  if (route === "users.findByIds") {
    return { users: USERS.filter((user) => (body.ids as string[]).includes(user.id)) };
  }
  if (route === "users.search") {
    const query = String(body.query).trim().toLowerCase();
    return {
      users: USERS.filter(
        (user) => user.email.includes(query) || user.name.toLowerCase().includes(query),
      ),
    };
  }
  if (route === "people.list") {
    const query = typeof body.query === "string" ? body.query.trim().toLowerCase() : "";
    if (query) {
      return {
        people: fakeState.people
          .filter(
            (person) =>
              person.email.toLowerCase().includes(query) ||
              person.name.toLowerCase().includes(query),
          )
          .slice(0, 10)
          .map(summaryOf),
        nextCursor: null,
      };
    }
    const offset = typeof body.cursor === "string" ? Number(body.cursor) : 0;
    const page = fakeState.people.slice(offset, offset + 50);
    const next = offset + page.length;
    return {
      people: page.map(summaryOf),
      nextCursor: next < fakeState.people.length ? String(next) : null,
    };
  }
  if (route === "people.get") {
    const person = fakeState.people.find((candidate) => candidate.id === body.id);
    return { person: person ? detailOf(person) : null };
  }
  if (route === "people.block" || route === "people.unblock") {
    requireActor(route, body);
    const person = fakeState.people.find((candidate) => candidate.id === body.id);
    if (!person) return { found: false };
    person.blocked = route === "people.block";
    return { found: true };
  }
  if (route === "plans.set") {
    requireActor(route, body);
    const person = fakeState.people.find((candidate) => candidate.id === body.userId);
    if (!person) return { found: false, plan: null };
    const plan: OpsPlanSummary = {
      kind: body.kind as OpsPlanSummary["kind"],
      status: body.status as OpsPlanSummary["status"],
      trialEndsAt: body.trialEndsAt as number | null,
      updatedAt: Date.UTC(2026, 2, 1),
    };
    fakeState.plans[person.id] = plan;
    return { found: true, plan };
  }
  if (route === "plans.clear") {
    requireActor(route, body);
    const person = fakeState.people.find((candidate) => candidate.id === body.userId);
    if (!person) return { found: false, plan: null };
    delete fakeState.plans[person.id];
    return { found: true, plan: null };
  }
  if (route === "devices.revoke") {
    requireActor(route, body);
    const devices = fakeState.devices[String(body.userId)] ?? [];
    const device = devices.find((candidate) => candidate.deviceId === body.deviceId);
    if (!device) return { found: false, alreadyRevoked: false };
    if (device.revokedAt !== null) return { found: true, alreadyRevoked: true };
    device.revokedAt = Date.UTC(2026, 2, 2);
    return { found: true, alreadyRevoked: false };
  }
  throw new Error(`unexpected fake API route: ${route}`);
}

async function fakeFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const url = new URL(String(input));
  if (url.origin !== CLOUD_URL || !url.pathname.startsWith("/ops/v1/")) {
    throw new Error(`unexpected fetch: ${url.origin}`);
  }
  const route = url.pathname.slice("/ops/v1/".length);
  const body = JSON.parse(String(init.body));
  api.asked.push({ route, body, init });
  if (api.answer) return api.answer();
  if (new Headers(init.headers).get("authorization") !== `Bearer ${API_SECRET}`) {
    return Response.json({}, { status: 401 });
  }
  return Response.json(reply(route, body));
}

beforeEach(() => {
  api.asked = [];
  delete api.answer;
  fakeState.people = initialPeople();
  fakeState.plans = initialPlans();
  fakeState.devices = initialDevices();
  vi.spyOn(globalThis, "fetch").mockImplementation(fakeFetch);
});

afterEach(() => vi.restoreAllMocks());
