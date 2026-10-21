# Answering registry

This page lists every answering tier, vendor and model the app knows, with its status and options. The block between the markers is generated from `packages/domain/src/answering/` by `bun run docs:answering` and checked by `verify` ([ADR-0072](../adr/0072-the-answering-registry-doc-is-generated-and-checked.md)), so do not edit it by hand. The reasons behind the tree live in [ADR-0069](../adr/0069-answering-tiers-vendors-and-models-as-one-typed-tree.md) and its amendments.

<!-- generated:answering-registry -->

## Tiers

| Tier    | Order | Status      | Decided by | Vendors                         |
| ------- | ----- | ----------- | ---------- | ------------------------------- |
| `CLOUD` | 0     | coming-soon | ADR-0069   | `YUI`                           |
| `LOCAL` | 1     | available   | ADR-0069   | `LLAMA_CPP`                     |
| `BYOK`  | 2     | available   | ADR-0069   | `GEMINI`, `OPENAI`, `ANTHROPIC` |

## Vendors

| Vendor      | Tier    | Status      | Credential | Models              |
| ----------- | ------- | ----------- | ---------- | ------------------- |
| `YUI`       | `CLOUD` | coming-soon | account    | —                   |
| `LLAMA_CPP` | `LOCAL` | available   | none       | local catalog       |
| `GEMINI`    | `BYOK`  | available   | api-key    | `gemini-3.8-flash`  |
| `OPENAI`    | `BYOK`  | available   | api-key    | `gpt-6.1-sol`       |
| `ANTHROPIC` | `BYOK`  | available   | api-key    | `claude-sonnet-5-5` |

## Models

| Model               | Vendor      | Status    | Effort choices          | Credit weight |
| ------------------- | ----------- | --------- | ----------------------- | ------------- |
| `claude-sonnet-5-5` | `ANTHROPIC` | available | `low`, `medium`, `high` | —             |
| `gemini-3.8-flash`  | `GEMINI`    | available | `low`, `medium`, `high` | —             |
| `gpt-6.1-sol`       | `OPENAI`    | available | `low`, `medium`, `high` | —             |

## Effort by request kind

| Request kind  | Default effort |
| ------------- | -------------- |
| `shortAnswer` | `low`          |
| `explanation` | `high`         |
| `recap`       | `medium`       |
| `digest`      | `medium`       |
| `keyTest`     | `low`          |

<!-- /generated -->
