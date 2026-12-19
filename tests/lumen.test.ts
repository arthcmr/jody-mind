import { describe, expect, it } from 'vitest';
import { CAPS, metaOf, ownWords, wordCount, wordsCapFor, type Decision, type Item } from '../src/index.js';
import { checkStep, createLumenDay, runDay } from '../src/sim/index.js';

type Result = Awaited<ReturnType<typeof runDay>>[number];

describe('a simulated day at Lumen Grid, scripted model', () => {
  const day = createLumenDay();
  let results: Result[] = [];
  it('runs every step', async () => {
    results = await runDay(day);
    expect(results).toHaveLength(day.steps.length);
  });

  it('has 24 to 30 steps in time order, each with a label, a good line and an expectation', () => {
    expect(day.steps.length).toBeGreaterThanOrEqual(24);
    expect(day.steps.length).toBeLessThanOrEqual(30);
    const times = day.steps.map((s) => s.time);
    expect([...times].sort()).toEqual(times);
    expect(new Set(day.steps.map((s) => s.id)).size).toBe(day.steps.length);
    for (const s of day.steps) { expect(s.label.length).toBeGreaterThan(0); expect(s.good.length).toBeGreaterThan(0); expect(s.expect.outcome).toBeDefined(); }
    expect(day.scripted).toBe(true);
  });

  it('every step without a gap does what a good chief of staff would do', () => {
    const bad = results.filter((r) => !r.step.gap && !r.ok).map((r) => `${r.step.id} "${r.step.label}": ${r.why}`);
    expect(bad, bad.join('\n')).toEqual([]);
    // The check is not vacuous: it fails when the expectation is wrong.
    const first = results[0]!;
    const wrong = { ...first.step, expect: { outcome: 'delivered' as const } };
    expect(checkStep(wrong, first.decisions, day.host).ok).toBe(false);
  });

  it('gaps are few and each says what the spec wants against what the code does', () => {
    const gaps = day.steps.filter((s) => s.gap);
    expect(gaps.length).toBeLessThanOrEqual(3);
    for (const g of gaps) expect(g.gap!.length).toBeGreaterThan(20);
  });

  it('never changes or removes something that is not Jody\'s, with no proposal accepted', () => {
    const jodys = new Set<string>();
    const touched: string[] = [];
    for (const t of day.host.txns) {
      expect(t.source).toBe('agent');
      for (const o of t.ops) {
        if (o.op === 'add' && o.item.by === 'jody') jodys.add(o.item.id);
        else if (o.op === 'patch' || o.op === 'remove') { if (!jodys.has(o.id)) touched.push(o.id); }
      }
    }
    expect(touched).toEqual([]);
    // Their stickies are all still there, unchanged.
    for (const id of ['u-atlas', 'u-hire', 'u-venue', 'u-lease', 'u-seats', 'n-pricing', 'n-marcus', 'n-when', 'n-retro', 'u-james'])
      expect(day.host.board().items[id]?.by).toBe('you');
  });

  it('gives every delivered move a source', () => {
    const decisions: Decision[] = results.flatMap((r) => r.decisions);
    const moves = decisions.flatMap((d) => d.moves);
    expect(moves.length).toBeGreaterThan(10);
    for (const m of moves) expect(m.sources.length, `${m.kind} ${m.words?.text ?? ''}`).toBeGreaterThan(0);
    for (const it of Object.values(day.host.board().items)) if (it.by === 'jody') expect(metaOf(it)?.sources?.length, it.id).toBeGreaterThan(0);
  });

  it('keeps every string Jody put on the board within its cap', () => {
    const moves = results.flatMap((r) => r.decisions).flatMap((d) => d.moves);
    for (const m of moves) {
      if (m.words) expect(wordCount(m.words.text), `${m.kind}: ${m.words.text}`).toBeLessThanOrEqual(m.words.form === 'list' ? CAPS.list_max * CAPS.list_item : wordsCapFor(m));
      expect(ownWords(m), `${m.kind} own words`).toBeLessThanOrEqual(CAPS.surface);
      expect(wordCount(m.why)).toBeLessThanOrEqual(CAPS.why);
    }
    const jodys = Object.values(day.host.board().items).filter((i) => i.by === 'jody');
    const text = (i: Item, k: string) => ((i.data as Record<string, unknown>)[k] as string | undefined) ?? '';
    for (const i of jodys) {
      if (i.type === 'sticky' || (i.type === 'sticker' && (i.data as { kind?: string }).kind === 'note')) expect(wordCount(text(i, 'text')), text(i, 'text')).toBeLessThanOrEqual(CAPS.note);
      if (i.type === 'section' || i.type === 'doc') expect(wordCount(text(i, 'title')), text(i, 'title')).toBeLessThanOrEqual(CAPS.line);
      expect(wordCount(text(i, 'pointer'))).toBeLessThanOrEqual(CAPS.line);
    }
    for (const d of results.flatMap((r) => r.decisions)) for (const p of d.presence) {
      if (p.bubble) expect(wordCount(p.bubble.text)).toBeLessThanOrEqual(CAPS.line);
      if (p.notification) expect(wordCount(p.notification.body)).toBeLessThanOrEqual(CAPS.line);
    }
    // No em dashes, en dashes, exclamation marks in anything Jody wrote.
    for (const m of moves) expect(`${m.words?.text ?? ''} ${m.why}`).not.toMatch(/[–—!]/);
  });

  it('says the brief once, and rings once', () => {
    const brief = results.find((r) => r.step.id === 's04')!;
    expect(brief.decisions.flatMap((d) => d.moves).filter((m) => m.kind === 'say')).toHaveLength(1);
    const notified = results.flatMap((r) => r.decisions).flatMap((d) => d.moves).filter((m) => m.kind === 'notify');
    expect(notified).toHaveLength(1);
    expect(notified[0]!.rung).toBe(5);
  });

  it('adds up: 30 or more came in, a single digit reached Alex', () => {
    const s = day.mind.summary();
    expect(s.came_in).toBeGreaterThanOrEqual(30);
    expect(s.filtered).toBe(5);
    expect(s.already_knew).toBeGreaterThanOrEqual(2);
    expect(s.reached).toBeGreaterThanOrEqual(5);
    expect(s.reached).toBeLessThan(10);
    expect(s.nudges).toBe(1);
    expect(s.waiting).toBe(1);
    expect(s.on_board_quietly).toBeGreaterThan(0);
    expect(s.model_calls).toBeGreaterThan(0);
    expect(s.cost_usd).toBe(0);
  });

  it('is reproducible', async () => {
    const again = createLumenDay();
    await runDay(again);
    expect(again.mind.summary()).toEqual(day.mind.summary());
  });
});

describe('the same day with no model', () => {
  it('completes without throwing', async () => {
    const day = createLumenDay({ model: 'none' });
    expect(day.scripted).toBe(false);
    const results = await runDay(day);
    expect(results).toHaveLength(day.steps.length);
    expect(day.mind.summary().model_calls).toBe(0);
  });
});
