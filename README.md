# AI Team OS

A typed TypeScript monorepo prototype for orchestrating local AI agent teams with strict execution boundaries, human approval gates, and deterministic workflow simulation.

## Architecture

Built with npm workspaces (`TypeScript`, `React 19`, `Express 5`, `Vite`):

```text
ai-team-os/
├── apps/
│   ├── web/              # React + Vite control UI (tasks, approval gates, activity feed)
│   └── local-runner/     # Native local runner with signed-envelope & allowlist verification
├── services/
│   └── orchestrator/     # Express 5 proposal, work-order, and event API server
├── packages/
│   ├── contracts/        # Shared typed schemas, envelopes, and event models
│   ├── policy/           # Execution policies, path allowlists, and verification rules
│   ├── providers/        # Local CLI discovery and provider adapters
│   ├── skills/           # Modular agent skill definitions
│   └── workflow/         # Deterministic linear workflow & gate state machine
└── docs/                 # Architecture Decision Records (ADRs) and implementation slices
```

## Security & Execution Boundaries

- **Zero Raw Shell Dispatch:** The orchestrator never sends raw shell strings to the local runner.
- **Signed Operation Envelopes:** Every execution request binds identities, operation type, payload hashes, budget, expiry, and nonce.
- **Idempotency & Sandboxing:** The runner verifies signatures and policy before claiming an idempotency key; workspace paths must resolve inside an allowlisted root (including symlink resolution).
- **Duplicate Event Rejection:** Append-only event logging rejects duplicate event IDs.

## Getting Started

```bash
npm install
npm run typecheck
npm test
npm run dev
```

## Scripts

- `npm run dev` — Start the Express orchestrator & serve the React web UI.
- `npm run build` — Typecheck the monorepo and build the Vite frontend.
- `npm test` — Run unit tests across `packages/`, `services/`, and `apps/`.
- `npm run test:integration` — Run orchestrator integration tests.

## Documentation

- [ADR 001 — First Local Spike](docs/001-v1-spike.md)
- [Implementation Slices](docs/002-slices.md)
