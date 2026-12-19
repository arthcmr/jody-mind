# Jody mind: Design system

The dashboard is a quiet instrument panel. It should read well for someone who has never seen the code. Everything below is implemented in `dashboard/src/style.css`.

## 1. Tokens and themes

Colours are CSS variables on `:root`. A light theme is the default and a dark theme follows `prefers-color-scheme`. There is no toggle.

- Greys and paper: `--bg`, `--surface`, `--sunken`, `--line`, `--line-strong`, `--zone`, `--note`.
- Ink: `--ink`, `--ink-2`, `--ink-3` for primary, secondary and quiet text.
- Accent: `--accent` is Jody orange, #FF5B14 in light and a slightly lighter orange in dark. `--accent-ink` is the readable text version, `--accent-soft` a faint tint for backgrounds.
- Status: `--good` and `--bad`, each with a soft background. Used only for passes and failures.
- Type: "Libre Franklin", "Inter", system-ui, sans-serif, with no web fonts loaded. Numbers use `ui-monospace` with tabular figures.
- Shape: cards have a 1px line and a 12px radius. There are no gradients and almost no shadow.

## 2. Layout patterns

- A left sidebar of seven views, and a top bar with the product name, the day's date and the model badge.
- Every view starts with a title and one plain line that says what the view is for.
- The day view is three columns: the timeline (228px), the board (flexible) and the detail (330px). The funnel sits above them. The timeline and the detail scroll on their own, so the page fits a 1440 by 900 screen.
- Other views use a single column or two even columns of cards. Tables scroll sideways rather than squash.
- Controls are plain buttons, one primary button per row, and segmented switches for either-or choices.

## 3. The board rendering rules

- The board is drawn from `host.board()` and nothing else. Items are absolutely positioned in world units inside a container that is scaled to fit. The drawn area is cropped to the zones and items, with room above for notes that grow upward.
- Zones are labelled regions: To sort, Now, Later, Delegate, Eliminate.
- Alex's items are plain. Jody's items carry a thick orange left edge.
- Stickies are notes. A note sticker is a small chip that sits on its parent and grows upward, with its action button when `data.action` exists. A question sticker shows its option buttons. A task section shows its title and stage, and the result card inside it shows the draft's to, subject and body. A proposal is a dashed orange ghost with Accept and Decline. A doc shows its title. Edges are dashed lines.
- Faded items sit at 38 percent opacity.
- Items that arrived in the latest step fade and rise in over 0.6 seconds. Reduced motion turns that off. Items made by the selected step get a grey ring.
- Jody's items show a Why popover on hover or click. It sits outside the scaled world so its text is full size. It lists the reason, the source labels and an Undo button.
- Fit scales the board to its column. Large draws it at 75 percent and scrolls.

## 4. Copy rules

- Sentence case everywhere. No uppercase label text.
- No em dashes or en dashes, no exclamation marks, no emoji.
- Plain words and short sentences. Say "came in", "reached Alex", "stayed quiet", not pipeline terms.
- Be honest about state: "Scripted model", "Not built yet", "Known gap", "Fails". Scripted answers are marked wherever model calls are shown.
- Text that comes from the library passes through `plain()` in `words.ts`, which removes any long dash or exclamation mark.
- Times are Pacific Time.

## 5. What colour means

- Orange means Jody made it or did it: its items, its lines, the chosen rung, "reached Alex". Nothing else is orange.
- Ink and grey are everything else, including Alex's own items and the current step.
- Green and red appear only for a check that passed or failed: step ticks and crosses, grounding results, failing scenarios, a model id that was not found.
- Black filled buttons are the main action or the chosen option.
