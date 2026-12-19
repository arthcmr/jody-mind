import { describe, expect, it } from 'vitest';
import { DAY } from '../src/index.js';
import type { WidgetEvent, WidgetEventKind } from '../src/catalog/events.js';
import { SIM_CATALOG, SIM_EXTRA_CARDS } from '../src/sim/catalog.js';
import {
  proposeWidgetShifts, WIDGET_WINDOW_MS, UNANSWERED_AFTER_MS, MIN_PROPOSALS, STOP_AT, MIN_TAG_PROPOSALS, MIN_WANTED, MIN_CONTEXTS,
  type WidgetSuggestion,
} from '../src/learn/index.js';

const NOW = Date.UTC(2026, 11, 15, 18, 0);
const CATALOG = [...SIM_CATALOG, ...SIM_EXTRA_CARDS];
let seq = 0;
const ev = (key: string, event: WidgetEventKind, at: number, extra: Partial<WidgetEvent> = {}): WidgetEvent => ({ id: `we${seq++}`, at, key, event, ...extra });

/** A proposal `ageDays` old, followed by `outcome` (none means unanswered). */
function offer(key: string, id: string, ageDays: number, outcome: 'accepted' | 'declined' | 'removed' | 'accepted_removed' | null, tags?: string[]): WidgetEvent[] {
  const at = NOW - ageDays * DAY;
  const out = [ev(key, 'proposed', at, { move_id: id, ...(tags ? { tags } : {}) })];
  if (outcome === 'accepted' || outcome === 'accepted_removed') out.push(ev(key, 'accepted', at + 1000, { move_id: id }));
  if (outcome === 'declined') out.push(ev(key, 'declined', at + 1000, { move_id: id }));
  if (outcome === 'removed') out.push(ev(key, 'removed', at + 1000, { move_id: id }));
  if (outcome === 'accepted_removed') out.push(ev(key, 'removed', at + 2000, { move_id: id }));
  return out;
}
const many = (key: string, prefix: string, n: number, outcome: Parameters<typeof offer>[3], tags?: string[], ageDays = 2): WidgetEvent[] =>
  Array.from({ length: n }, (_, i) => offer(key, `${prefix}${i}`, ageDays, outcome, tags)).flat();
const run = (events: WidgetEvent[], tagCounts: Record<string, number> = {}, catalog = CATALOG) => proposeWidgetShifts({ events, catalog, tagCounts, now: NOW });
const kinds = (s: WidgetSuggestion[]) => s.map((x) => x.kind);

describe('constants', () => {
  it('start at the spec values', () => {
    expect(WIDGET_WINDOW_MS).toBe(30 * DAY);
    expect(UNANSWERED_AFTER_MS).toBe(7 * DAY);
    expect([MIN_PROPOSALS, STOP_AT, MIN_TAG_PROPOSALS, MIN_WANTED, MIN_CONTEXTS]).toEqual([4, 0.25, 3, 2, 50]);
  });
});

describe('empty and pure', () => {
  it('an empty ledger returns nothing', () => {
    expect(run([])).toEqual([]);
  });
  it('does not change its inputs', () => {
    const events = [...many('today', 'a', 3, 'declined', ['calendar']), ...many('today', 'b', 2, 'accepted', ['daily']), ...offer('flagged_inbox', 'w', 1, null), ev('today', 'wanted', NOW - DAY, { tags: ['mail'] })];
    const tagCounts = { daily: 60 };
    const before = JSON.stringify({ events, CATALOG, tagCounts });
    run(events, tagCounts);
    expect(JSON.stringify({ events, CATALOG, tagCounts })).toBe(before);
  });
  it('gives the same answer twice', () => {
    const events = many('today', 'a', 5, 'declined');
    expect(run(events)).toEqual(run(events));
  });
});

describe('stop_offering', () => {
  it('fires at four proposals with none accepted', () => {
    const s = run(many('today', 'a', 4, 'declined'));
    expect(s).toEqual([{ kind: 'stop_offering', key: 'today', n: 4, why: 'Added 4 times in 30 days and never kept.' }]);
  });
  it('does not fire at three proposals', () => {
    expect(run(many('today', 'a', 3, 'declined'))).toEqual([]);
  });
  it('fires when exactly a quarter were accepted', () => {
    const s = run([...many('today', 'a', 3, 'declined'), ...offer('today', 'ok', 2, 'accepted')]);
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ kind: 'stop_offering', key: 'today', n: 4, why: 'Added 4 times in 30 days and kept once.' });
  });
  it('does not fire when a little over a quarter were accepted', () => {
    // 2 of 7 is 28.6 percent
    expect(run([...many('today', 'a', 5, 'declined'), ...many('today', 'ok', 2, 'accepted')])).toEqual([]);
  });
  it('fires at 2 of 8 and says twice', () => {
    const s = run([...many('today', 'a', 6, 'declined'), ...many('today', 'ok', 2, 'accepted')]);
    expect(s[0]).toMatchObject({ kind: 'stop_offering', n: 8, why: 'Added 8 times in 30 days and kept twice.' });
  });
  it('a removal without acceptance counts as not accepted', () => {
    expect(kinds(run(many('today', 'a', 4, 'removed')))).toEqual(['stop_offering']);
  });
  it('removed after acceptance counts as not accepted', () => {
    expect(kinds(run(many('today', 'a', 4, 'accepted_removed')))).toEqual(['stop_offering']);
    expect(run(many('today', 'a', 4, 'accepted'))).toEqual([]);
  });
  it('a widget still there after 7 days with nothing said counts as kept', () => {
    expect(run(many('today', 'a', 4, null, undefined, 8))).toEqual([]);
  });
  it('a proposal with no answer within 7 days is left out', () => {
    expect(run(many('today', 'a', 4, null, undefined, 6))).toEqual([]);
    // three answered plus one fresh unanswered: only three count
    expect(run([...many('today', 'a', 3, 'declined'), ...offer('today', 'new', 1, null)])).toEqual([]);
  });
  it('exactly 7 days old is not yet old enough', () => {
    expect(run(many('today', 'a', 4, null, undefined, 7))).toEqual([]);
  });
  it('gives at most one per key', () => {
    const s = run(many('today', 'a', 12, 'declined', ['daily']));
    expect(s.filter((x) => x.kind === 'stop_offering')).toHaveLength(1);
  });
});

describe('the window', () => {
  it('ignores events 30 days old or older', () => {
    expect(run(many('today', 'a', 4, 'declined', undefined, 31))).toEqual([]);
    expect(run(many('today', 'a', 4, 'declined', undefined, 30))).toEqual([]);
  });
  it('counts events just inside the window', () => {
    expect(kinds(run(many('today', 'a', 4, 'declined', undefined, 29)))).toEqual(['stop_offering']);
  });
  it('old proposals do not add to the count', () => {
    expect(run([...many('today', 'a', 3, 'declined'), ...offer('today', 'old', 40, 'declined')])).toEqual([]);
  });
});

describe('keys not in the catalog', () => {
  it('are ignored by every rule', () => {
    const events = [
      ...many('retired_card', 'r', 6, 'declined', ['calendar']),
      ev('retired_card', 'wanted', NOW - DAY, { tags: ['mail'] }),
      ev('retired_card', 'wanted', NOW - DAY, { tags: ['mail'] }),
    ];
    expect(run(events)).toEqual([]);
  });
});

describe('drop_tag', () => {
  const base = (carry: number, other = 2) => [
    ...many('today', 'c', carry, 'declined', ['calendar']),
    ...many('today', 'ok', other, 'accepted', ['daily']),
  ];
  it('fires at three proposals with the tag, none accepted, while others were accepted', () => {
    const s = run(base(3));
    expect(s).toEqual([{ kind: 'drop_tag', key: 'today', tag: 'calendar', n: 3, why: 'Added 3 times under calendar and never kept, though it was kept otherwise.' }]);
  });
  it('does not fire at two proposals with the tag', () => {
    expect(run(base(2))).toEqual([]);
  });
  it('does not fire when a proposal carrying the tag was accepted', () => {
    const events = [...base(3), ...offer('today', 'both', 2, 'accepted', ['calendar', 'daily'])];
    expect(kinds(run(events))).not.toContain('drop_tag');
  });
  it('does not fire when nothing was ever accepted, that is stop_offering', () => {
    const s = run(many('today', 'c', 3, 'declined', ['calendar']).concat(many('today', 'd', 1, 'declined', ['calendar'])));
    expect(kinds(s)).toEqual(['stop_offering']);
  });
  it('does not fire when every accepted proposal carried the tag too', () => {
    const events = [...many('today', 'c', 3, 'declined', ['calendar']), ...many('today', 'ok', 3, 'accepted', ['calendar', 'daily'])];
    expect(kinds(run(events))).not.toContain('drop_tag');
  });
  it('ignores a tag the card no longer carries', () => {
    const events = [...many('today', 'c', 3, 'declined', ['mail']), ...many('today', 'ok', 3, 'accepted', ['daily'])];
    expect(run(events)).toEqual([]);
  });
});

describe('add_tag', () => {
  const wanted = (n: number, tags: string[], key = 'today') => Array.from({ length: n }, () => ev(key, 'wanted', NOW - 3 * DAY, { tags }));
  it('fires when the person added the widget twice under a tag the card lacks', () => {
    expect(run(wanted(2, ['mail']))).toEqual([{ kind: 'add_tag', key: 'today', tag: 'mail', n: 2, why: 'You added it yourself twice when mail held.' }]);
  });
  it('does not fire at one', () => {
    expect(run(wanted(1, ['mail']))).toEqual([]);
  });
  it('ignores a tag the card already carries', () => {
    expect(run(wanted(3, ['daily']))).toEqual([]);
  });
  it('ignores tags outside the vocabulary', () => {
    expect(run(wanted(3, ['made_up']))).toEqual([]);
  });
  it('counts each tag separately and outside the window not at all', () => {
    const s = run([...wanted(2, ['mail', 'tasks']), ev('today', 'wanted', NOW - 40 * DAY, { tags: ['goals'] }), ev('today', 'wanted', NOW - 41 * DAY, { tags: ['goals'] })]);
    expect(s.map((x) => (x.kind === 'add_tag' ? x.tag : ''))).toEqual(['mail', 'tasks']);
  });
});

describe('unused_tag', () => {
  const seen = (skip: string[]) => Object.fromEntries(CATALOG.flatMap((c) => c.tags).filter((t) => !skip.includes(t)).map((t) => [t, 10] as const));
  it('reports a carried tag that never came up once there are enough contexts', () => {
    const s = run([], seen(['deal']));
    expect(s).toEqual([{ kind: 'unused_tag', tag: 'deal', n: 1, why: 'Nothing matched deal in 30 days, and 1 card carries it.' }]);
  });
  it('counts the cards carrying the tag, and zero counts as unused', () => {
    const s = run([], { ...seen(['mail']), mail: 0 });
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ kind: 'unused_tag', tag: 'mail', n: 3 });
  });
  it('reports nothing below 50 contexts and reports at 50', () => {
    expect(run([], { daily: 49 })).toEqual([]);
    const s = run([], { daily: 50 });
    expect(s.length).toBeGreaterThan(0);
    expect(s.some((x) => x.kind === 'unused_tag' && x.tag === 'daily')).toBe(false);
  });
  it('does not report tags no card carries', () => {
    const s = run([], { daily: 60 });
    expect(s.every((x) => x.kind === 'unused_tag' && x.tag !== 'incident')).toBe(true);
  });
});

describe('order and wording', () => {
  it('orders kinds, then key, then tag', () => {
    const events = [
      ...many('waiting_on', 'w', 4, 'declined'),
      ...many('today', 'd', 4, 'declined'),
      ...many('priorities', 'c', 3, 'declined', ['tasks']), ...many('priorities', 'ok', 2, 'accepted', ['daily']),
      ev('today', 'wanted', NOW - DAY, { tags: ['tasks', 'mail'] }), ev('today', 'wanted', NOW - DAY, { tags: ['tasks', 'mail'] }),
    ];
    const s = run(events, { daily: 60 });
    const sig = s.map((x) => `${x.kind}:${'key' in x ? x.key : ''}:${'tag' in x ? x.tag : ''}`);
    expect(sig.slice(0, 6)).toEqual([
      'stop_offering:today:', 'stop_offering:waiting_on:',
      'drop_tag:priorities:tasks',
      'add_tag:today:mail', 'add_tag:today:tasks',
      sig[5]!,
    ]);
    expect(sig[5]!.startsWith('unused_tag')).toBe(true);
    const tags = s.filter((x) => x.kind === 'unused_tag').map((x) => (x as { tag: string }).tag);
    expect(tags).toEqual([...tags].sort());
  });
  it('every reason is a short plain sentence', () => {
    const events = [...many('today', 'd', 4, 'declined'), ...many('priorities', 'c', 3, 'declined', ['tasks']), ...many('priorities', 'ok', 2, 'accepted', ['daily']), ev('pipeline', 'wanted', NOW - DAY, { tags: ['mail'] }), ev('pipeline', 'wanted', NOW - DAY, { tags: ['mail'] })];
    for (const s of run(events, { daily: 60 })) {
      expect(s.why.split(/\s+/).length).toBeLessThan(20);
      expect(s.why).toMatch(/^[A-Z].*\.$/);
      expect(s.why).not.toMatch(/[–—!]| - /);
    }
  });
  it('ignores events from the future', () => {
    expect(run(many('today', 'a', 4, 'declined', undefined, -1))).toEqual([]);
  });
});

describe('the rule changed on 2026-12-19: Jody adds an unrequested widget with a note, there is no accept', () => {
  // CORE: src/learn/widgets.ts counts a widget as kept only when an 'accepted' event exists, and nothing can write one
  // for a widget any more (src/mind.ts widgetOutcome fires it only from mind.resolve). Every key added four times
  // and never removed would be suggested for stopping, "never accepted". A widget left on the board is a yes.
  it('a key Jody added four times and the person never removed is not suggested for stopping', () => {
    const s = run(many('today', 'k', 4, null, undefined, 10));
    expect(kinds(s)).not.toContain('stop_offering');
  });
  it('a key Jody added four times and the person removed every time is still suggested for stopping', () => {
    expect(kinds(run(many('today', 'r', 4, 'removed')))).toEqual(['stop_offering']);
  });
});
