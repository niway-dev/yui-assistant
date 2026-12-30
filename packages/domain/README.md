# @invisible-assistant/domain

Pure domain types, schemas, constants and repository interfaces for invisible-assistant.

## Structure

```
packages/domain/
├── src/
│   ├── accounts/       # Account plan and device domain logic
│   ├── answering/      # Answering contracts shared with apps/desktop
│   ├── constants/      # Plan and device constants
│   ├── repositories/   # Repository interfaces
│   ├── schemas/        # Zod schemas (account, pagination)
│   ├── testing/        # Test fixtures
│   └── types/          # Utility and Result types
├── dist/               # Built output
├── package.json
├── tsconfig.json
└── tsdown.config.ts
```

## Usage

```typescript
import { PLAN_KINDS } from "@invisible-assistant/domain/constants";
import type { ObjectProperties } from "@invisible-assistant/domain/types";
```

`apps/desktop` imports this package only through `@invisible-assistant/domain/answering` (ADR-0069).

## Development

```bash
bun run build
bun run dev:watch
bun run check-types
```
