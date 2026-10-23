# @invisible-assistant/infra-db — Package Spec

```
src/
├── client/
├── config/
├── enums/
├── mappers/
├── repositories/
├── schema/
└── utils/
```

---

## Operating the schema

The deploy never migrates the database; the schema is pushed by hand with `drizzle-kit push`
(`drizzle.config.ts`). What the config fixes:

- **Only `yui_*` tables.** `tablesFilter` is `${TABLE_PREFIX}_*`, so a push neither reads nor drops
  any other table. A development database that still holds the template's `monorepo_template_*`
  tables keeps them as orphans (ADR 0046, amendment of 2026-10-22).
- **Direct connection for pushes, pooled for the app.** The config reads `DATABASE_URL_DIRECT` and
  falls back to `DATABASE_URL`. The API runtime uses only the pooled `DATABASE_URL`.

| Target      | Command                                                                | Where the URL comes from                           |
| ----------- | ---------------------------------------------------------------------- | -------------------------------------------------- |
| Development | `bun run db:push` from the repository root                             | this package's local env file, loaded by `dotenvx` |
| Production  | `DATABASE_URL_DIRECT='<direct URL>' bun run db:push` from this package | the inline variable only; it wins over the file    |

The production form is deliberate: no script, no stored production credential, the owner pastes
the URL for that one command. Write it as a prefix on the same command; `VAR=x && bun run …` sets
nothing for the second command. The same pattern applies to `db:studio`, `db:generate` and
`db:migrate`.

Push before releasing an API that needs the change: the API does not create tables, and Better
Auth fails on the first insert into a missing `yui_verification` table.

---

## `client/`

| Item                        | Kind     | Description                                                |
| --------------------------- | -------- | ---------------------------------------------------------- |
| `db`                        | const    | Pre-configured Drizzle client using `DATABASE_URL` env var |
| `createDatabaseClient(url)` | function | Factory that creates a new Drizzle client from a given URL |

---

## `config/`

| Item           | Kind  | Description                             |
| -------------- | ----- | --------------------------------------- |
| `TABLE_PREFIX` | const | `"yui"` — prefix for all DB table names |

---

## `enums/`

| Item               | Kind   | Description                                            |
| ------------------ | ------ | ------------------------------------------------------ |
| `currencyEnum`     | pgEnum | PostgreSQL enum for currencies (from domain constants) |
| `todoStatusEnum`   | pgEnum | PostgreSQL enum for todo statuses                      |
| `todoPriorityEnum` | pgEnum | PostgreSQL enum for todo priorities                    |
| `todoCategoryEnum` | pgEnum | PostgreSQL enum for todo categories                    |

---

## `utils/`

| Item          | Kind     | Description                                                         |
| ------------- | -------- | ------------------------------------------------------------------- |
| `createTable` | function | `pgTableCreator` wrapper that auto-prefixes table names with `yui_` |
| `timestamps`  | const    | Reusable column object with `createdAt`, `updatedAt`, `deletedAt`   |

---

## `schema/`

### `auth.ts`

| Item                | Kind      | Description                                                      |
| ------------------- | --------- | ---------------------------------------------------------------- |
| `userTable`         | table     | Users (id, name, email, emailVerified, image, timestamps)        |
| `sessionTable`      | table     | Sessions (id, expiresAt, token, ipAddress, userAgent, userId FK) |
| `accountTable`      | table     | OAuth accounts (accountId, providerId, tokens, userId FK)        |
| `verificationTable` | table     | Verification codes (identifier, value, expiresAt)                |
| `userRelations`     | relations | User → many sessions, accounts, todos                            |
| `sessionRelations`  | relations | Session → one user                                               |
| `accountRelations`  | relations | Account → one user                                               |

### `account.ts`

| Item                   | Kind      | Description                                                                                 |
| ---------------------- | --------- | ------------------------------------------------------------------------------------------- |
| `accountPlanTable`     | table     | One plan per user (kind `license`/`cloud`, status `trial`/`active`/`canceled`, trialEndsAt) |
| `deviceTable`          | table     | Macs (name, osVersion, appVersion, lastCheckAt, revokedAt, userId FK)                       |
| `accountPlanRelations` | relations | Plan → one user                                                                             |
| `deviceRelations`      | relations | Device → one user                                                                           |

See `docs/adr/0046-website-accounts-on-better-auth-and-neon.md`.

### `todo.ts`

| Item            | Kind      | Description                                                                       |
| --------------- | --------- | --------------------------------------------------------------------------------- |
| `todoTable`     | table     | Todos (id, title, description, status, priority, category, userId FK, timestamps) |
| `todoRelations` | relations | Many-to-one with user                                                             |
| `Todo`          | type      | Inferred SELECT type                                                              |
| `NewTodo`       | type      | Inferred INSERT type                                                              |

---

## `mappers/`

| Item                               | Kind          | Description         |
| ---------------------------------- | ------------- | ------------------- |
| `TodoMapper.toDomain(row)`         | static method | DB row → `TodoBase` |
| `TodoMapper.toPersistence(entity)` | static method | `TodoBase` → DB row |

---

## `repositories/`

| Item                                       | Kind   | Description                                                             |
| ------------------------------------------ | ------ | ----------------------------------------------------------------------- |
| `TodoRepository`                           | class  | Implements `ITodoRepository`                                            |
| `AccountPlanRepository`                    | class  | Implements `IAccountPlanRepository` (find/create/update by userId)      |
| `DeviceRepository`                         | class  | Implements `IDeviceRepository` (list/count non-revoked, create, revoke) |
| `.findById(id, userId)`                    | method | Find by ID + userId, excludes soft-deleted                              |
| `.findPaginated(userId, params, filters?)` | method | Paginated list with status/priority filters, ordered by updatedAt DESC  |
| `.save(todo)`                              | method | Insert new todo                                                         |
| `.update(id, userId, data)`                | method | Update fields, sets updatedAt, returns updated entity                   |
| `.delete(id, userId)`                      | method | Soft delete (sets deletedAt)                                            |

---

## Totals

| Category           | Count |
| ------------------ | ----- |
| Files              | 12    |
| Exported classes   | 2     |
| Exported functions | 2     |
| Exported constants | 2     |
| pgEnums            | 4     |
| Drizzle tables     | 5     |
| Exported types     | 7     |
