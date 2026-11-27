# ADR 001 — First local spike

Status: accepted for this spike, 2026-11-18.

## Decision

Use npm workspaces with shared TypeScript source. Keep run state in memory, use a typed linear workflow, and run only deterministic fixture simulations. The Express process serves the React prototype and its proposal API. A native Windows runner discovers local CLIs through `--version` only. No cloud command execution is implemented.

## Boundaries

The server never sends shell text to the runner. A signed envelope binds identities, operation, hashes, budget, expiry and nonce. The runner verifies the signature and policy before claiming an idempotency key. Workspace paths must resolve inside an allowlisted root, including symlink resolution. Event appends reject duplicate IDs.

## Limits

In-memory replay, lease and event stores reset on process restart. A production runner needs durable storage, key rotation, authenticated transport and a separate audit. PostgreSQL/Prisma, cloud scheduling, real video processing and publishing are deferred.
