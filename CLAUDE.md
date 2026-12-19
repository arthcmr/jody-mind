# Jody mind: CLAUDE.md

Status: **building**. The core is built and tested, and Phase I (board fluency and the widget catalog, `docs/PHASE_I_BOARD_FLUENCY.md`) was built on 2026-12-19 (PT). The mind is wired into jody-app behind that app's `mind.on` switch, off by default, and the app's widget side sits behind a second switch, `mind.widgets`, on by default inside `mind.on` (see `docs/INTEGRATION.md` section 0 for what is wired and what is still a gap). On 2026-12-19 (PT) the owner changed one Phase I rule: a widget Jody adds without being asked is added directly with a note on it, not proposed as a ghost (`docs/DECISIONS.md` MD-33). Last checked 2026-12-19 (PT): 26 test files, 1842 tests, all passing; 104 scenario records, 79 pass, 0 fail, 25 skipped on purpose.

## 1. What this is

jody-mind is the mind of Jody, a chief of staff that lives on a person's planning board. It reads what happens (mail, calendar, chat, gestures on the board, things the person types), decides whether anything needs saying, and if so makes one typed, checked, reversible change on the board. Its output is a "move", not chat text. It is pure TypeScript: no screen, no network, no storage of its own. A host gives it ports (a clock, the board, the calendar, mail, people, attention, a store, and a model) and it does the thinking.

jody-kit is the body: the board, the cards, the cursor, the toasts. jody-app is the host: the browser extension that owns Google access, storage and the person's keys. This package plugs into the app through ports. It does not import either one and never edits them. The kit's `Item`, `Op` and `Txn` types are mirrored in `src/types/board.ts` so a kit board can be passed in as is. The mirror was brought in step with the kit on 2026-12-19 (MD-23), and jody-app has a type check that fails when the two drift.

## 2. Doc map

| Doc | Read when... |
| :-- | :-- |
| `FEATURE_MAP.md` | Before every change. It lists every area, file and exported name. Update it in the same change. |
| `docs/PLAN.md` | You need the goal, scope, phases, acceptance targets or risks. |
| `docs/FEATURES.md` | You need to know what the mind does, feature by feature, and which test proves it. |
| `docs/ARCHITECTURE.md` | You need the pipeline, the data model, the ports, or what runs on the device and what runs on the server. |
| `docs/DECISIONS.md` | You are about to change a rule, add a dependency, or wonder why something is the way it is. |
| `docs/INTEGRATION.md` | You are wiring the mind into jody-app, or writing an adapter. |
| `docs/PHASE_I_BOARD_FLUENCY.md` | You are touching the widget catalog, digests, the `widget` move, validators M14 to M16 or the widget signals. Built 2026-12-19; its last section says what differs from the spec. |
| `docs/BUILD_CONTRACTS.md` | You are about to write a helper. Check that a frozen module does not already do it. |
| `docs/SUBAGENTS.md` | You are splitting work between a lead and workers. |
| `docs/DESIGN_SYSTEM.md` | You are touching the dashboard look and feel. |
| `docs/fmap/dashboard.md` | You are touching the dashboard files. |
| `AGENTS.md` | A tool looks for it. It points back here. |
| `README.md` | You want the short version and a quick start. |

## 3. Non-negotiable rules

1. **Read `FEATURE_MAP.md` first, and update it in the same change.** A stale map is a bug, and the next agent trusts it.
2. **The mind is pure.** It talks to the world only through ports, and `npm run check:pure` must pass. Only `src/openrouter/` and `src/server/` may use `fetch`. Nothing under `src/` may use `Date.now` (outside those two), `Math.random`, `console.log`, the DOM, browser storage or `process.env`.
3. **Never touch jody-app or jody-kit from here.** They are read only. If the host must change, write it down in `docs/INTEGRATION.md` under "Gaps in the host today".
4. **Jody writes data, never code.** Every output is a validated move that compiles to board operations. No generated scripts, no raw HTML.
5. **The server never sees content.** Message text, calendar entries and prompts go from the device straight to OpenRouter. The server only mints capped keys (`mintStarterKey`, `revokeKey` in `src/server/keys.ts`) and adds up content-free counts (`aggregateOutcomes`, `sanitizeReport` in `src/server/fleet.ts`).
6. **The OpenRouter key is never logged, traced, stored by this package, or put in an error.** The host holds it. `createOpenRouter` takes `apiKey` as a string or a function, and `OpenRouterError` carries only a code, a status and a lane.
7. **Every claim has a source and passes the grounding check.** Validators M7 and M6 (`src/moves/validate.ts`, `src/moves/grounding.ts`) block a move with no source or with a number, time, day, month or name that is not in its evidence.
8. **Their things are theirs.** An uninstructed change to something the person made becomes a proposal (validator M2). Jody edits only what it made.
9. **Expectations in scenarios come from the spec, never from what the code does.** If the code and the spec disagree, leave a skipped record with a `CORE:` reason. Do not bend the expectation.
10. **No runtime dependencies without a `docs/DECISIONS.md` row.** `package.json` has only dev dependencies today, and keeping it that way keeps the package easy to host anywhere.
11. **Fixtures are invented.** Every name, company, figure and message is made up. Never paste real mail, real calendars or real people.
12. **Code owns rung, reversibility and autonomy.** The model returns fixed words. `rule()` in `src/judge/rung.ts` and `reversibilityOf` / `resolveAutonomy` in `src/moves/autonomy.ts` decide the rest.
13. **Derived data lives 30 days at most** and is deleted when its source disconnects (`MAX_TTL_MS`, `forget(source)`).

## 4. How to run

- Dashboard: `npm run dev` runs `vite --config dashboard/vite.config.ts` on port 5183 (vite picks the next free port if it is taken). It runs the real library in the browser against a simulated host.
- Tests: `npm test` (same as `npx vitest run`). Watch mode: `npm run test:watch`.
- Scenarios only: `npm run scenarios`.
- Build the library: `npm run build` (writes `dist/`).

## 5. How to validate

Run the whole gate with `npm run test:all`. It runs these in order:

1. `npm run typecheck` (`tsc -p tsconfig.json --noEmit`)
2. `npm run check:pure` (`node scripts/check-pure.mjs`)
3. `npm test` (vitest)
4. `npm run build`
5. `npm run build:dashboard` (needs the dashboard config)
6. `npm run e2e` (`node scripts/e2e.mjs`: builds the dashboard, drives every view in Chromium, saves screenshots to `dashboard/screenshots/`)

Checked on 2026-12-18 (PT): all six steps pass. On 2026-12-19 (PT), after Phase I, all six steps were run again with `npm run test:all` and pass (`check:pure` reports 69 files).

## 6. Conventions

- ESM, strict TypeScript with `noUncheckedIndexedAccess` and `verbatimModuleSyntax`. Use `import type` for types and a `.js` extension on relative imports.
- Ids come from `newId(prefix)` in `src/util/text.ts`. Time comes from the `Clock` port or a `now` argument. Time zones always go through `local(at, tz)` in `src/util/time.ts`.
- Words a person reads: plain, sentence case, short, no em or en dashes, no exclamation marks, no emoji. A note is 12 words at most, a line 25 (`CAPS` in `src/moves/caps.ts`).
- Fixture dates use `Date.UTC`. The simulated person is in `America/Los_Angeles`. In December that is UTC minus eight.
- All dates and times you write down are US Pacific Time.
- Each source folder under `src/` is one area. Keep it that way, and list new files in `FEATURE_MAP.md`.
- Tests live in `tests/`, one file per area, with shared builders in `tests/helpers.ts`.
