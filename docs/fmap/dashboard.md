# Dashboard feature map

A browser dashboard that runs the real library against a simulated host. Vanilla TypeScript and plain CSS, built with Vite. No framework, no web fonts, no network except one button on the Models view.

Run it with `npm run dev` (port 5183), build with `npm run build:dashboard` (output in `dashboard/dist`), and check it with `npm run build && npm run e2e`. The e2e run saves a screenshot of every view in `dashboard/screenshots/`.

## Shared files

| File | What it does |
| :-- | :-- |
| `dashboard/index.html`, `dashboard/vite.config.ts` | Entry page. Vite root is `dashboard`, base `./`, port 5183. |
| `dashboard/src/main.ts` | Shell, sidebar, header with date and model badge, hash router, toasts. |
| `dashboard/src/state.ts` | The one shared day. Calls `createLumenDay`, `checkStep`, `createOpenRouter`. Next step, Play, Run all, Reset, model switch. Keeps the OpenRouter key in local storage under `jody-mind.openrouter-key` (MD-21) and starts in live mode when one is saved. Wraps the model in `recording()` so every request and reply is kept in memory in `recorded`, by signal id. |
| `dashboard/src/board.ts` | Draws a `BoardSnapshot`. Calls `metaOf`, `isJodys`, `textOf`, `mind.act`, `mind.resolve`, `mind.undo`. |
| `dashboard/src/sample.ts` | Builds real situations with `buildSituation` for the judgment and models views. |
| `dashboard/src/words.ts`, `ui.ts`, `dom.ts` | Plain-word labels, small components, element builder. |
| `dashboard/src/style.css` | All styles. See `docs/DESIGN_SYSTEM.md`. |
| `scripts/e2e.mjs` | Builds, serves with Vite preview, drives every view in Chromium. |

## Views

| View | Hash | File | Library calls |
| :-- | :-- | :-- | :-- |
| A day at Lumen Grid | `#/day` (default) | `views/day.ts` | `createLumenDay`, `checkStep`, `mind.summary`, `mind.journal.get`, `mind.undo`, `host.board` |
| Judgment | `#/judgment` | `views/judgment.ts` | `buildSituation`, `rule`, `DEFAULT_TABLE`, `clock12`, `dayLabel` |
| Board watcher | `#/watch` | `views/watch.ts` | `createSimHost`, `createMind`, `freeSpot`, `host.userApply`, `mind.ingest`, `mind.tick`, `ledgers.counters`, `DEFAULT_BUDGETS` |
| Grounding | `#/grounding` | `views/grounding.ts` | `checkGrounding` |
| Scenarios | `#/scenarios` | `views/scenarios.ts` | `runScenarios`, `summarize`, `SCENARIOS` |
| Models | `#/models` | `views/models.ts` | `DEFAULT_LANES`, `DEFAULT_PROVIDER`, `buildBody`, `judgeRequest`, `verifyLanes`, `createOpenRouter` |
| Journal | `#/journal` | `views/journal.ts` | `mind.journal.list`, `mind.held`, `mind.summary`, `mind.undo` |

The day view and the journal share one day object from `state.ts`. The watcher keeps its own small host and mind for the life of the page.

## Known gaps

- The board always shows the state now. Selecting an earlier step rings the items it made, but does not rewind the board.
- Jody's notes are placed by the library next to their parent, and a chip can overlap a neighbouring sticky. The dashboard draws what the library placed.
- Question answers are drawn as the person's own edit followed by an `answered` board signal. The library has no answer method on `Mind`, so the board patch is made by the dashboard through `host.userApply`.
- The scenario record has no field that separates "not built" from "known gap". The view reads the `NOT BUILT` prefix of the reason and treats other skips as known gaps.
- The live model path has not been run against OpenRouter in the e2e. The model ids in the lanes table are unverified until someone presses Verify.
- Text on the board is small at Fit size on a 1440 wide screen. Large gives a readable size and the Why popover is always full size.

## Model prompts

In the day view, each decision's Model calls section ends with "What was sent to the model" (`sentPanels` in `dashboard/src/views/day.ts`): the system text, the message, the reply, and the exact request body from `buildBody`. It works for the scripted and the live model. Failed calls are listed with their error name. The key is a header, so it is never shown.

Outside scripted mode, a step that differs from the scripted expectation shows a neutral mark, not a cross: the expectations were written for the scripted answers.
