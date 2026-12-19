# Jody mind

jody-mind is the judgment and expression layer of Jody, a chief of staff that lives on a planning board. It takes in mail, calendar changes, chat, gestures on the board and typed questions, decides whether anything is worth saying, and if so makes one checked, reversible move on the board. It is pure TypeScript with no screen, network or storage of its own. A host (the jody-app extension, a test, the dashboard) supplies ports, and the mind does the rest. With no model connected it still works: code judges and code writes short lines.

Status: **building**. Core built and tested (22 test files, 1298 tests passing on 2026-12-18). Not yet integrated into jody-app. A browser dashboard (`npm run dev`) runs the real library against a simulated day.

## Quick start

```ts
import { createMind } from 'jody-mind';
import { createOpenRouter } from 'jody-mind/openrouter';

const model = createOpenRouter({ apiKey: () => host.readKey() }); // the person's own key, read each call
const ports = { clock, board, calendar, mail, people, attention, store, model };
const mind = createMind(ports, {
  principal: { name: 'Alex', role: 'CEO', email: 'alex@example.com' }, tz: 'America/Los_Angeles', metaIn: 'data',
});
const decision = await mind.ingest({ kind: 'mail', id: 'sig_1', at: clock.now(), message });
await mind.tick(); // release held moves, react to settled board items, tidy old notes
```

Ports are described in `docs/ARCHITECTURE.md` section 5. A working in-memory host for tests is `createSimHost` in `jody-mind/sim`.

## Docs

| Doc | What it holds |
| :-- | :-- |
| `CLAUDE.md` | Operating manual and rules for any agent working here |
| `AGENTS.md` | Pointer to the manual |
| `FEATURE_MAP.md` | Every area, file, export, store kind, test and known gap |
| `docs/PLAN.md` | Goal, scope, phases, acceptance targets, risks |
| `docs/FEATURES.md` | What the mind does, feature by feature |
| `docs/ARCHITECTURE.md` | Pipeline, data model, ports, what runs where |
| `docs/DECISIONS.md` | Decisions and open questions for the owner |
| `docs/INTEGRATION.md` | How to plug into jody-app later |
| `docs/PHASE_I_BOARD_FLUENCY.md` | Spec for the next phase: the widget catalog, widget digests and the `widget` move (not built) |
| `docs/BUILD_CONTRACTS.md` | Frozen shared modules to reuse |
| `docs/SUBAGENTS.md` | How work is split and gated |
| `docs/DESIGN_SYSTEM.md` | Dashboard look and feel (written separately) |
| `docs/fmap/dashboard.md` | Dashboard file map (written separately) |
