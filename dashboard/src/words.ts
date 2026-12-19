/** Plain-word labels. Sentence case, short, no long dashes. */
import type { Decision, DecisionOutcome, MoveKind } from '../../src/index.js';

export const CHANNEL: Record<string, string> = {
  mail: 'Mail', calendar: 'Calendar', chat: 'Chat', board: 'Board', you: 'Alex', clock: 'Clock', detector: 'Detector',
};

export const RUNGS: { rung: number; label: string; short: string }[] = [
  { rung: 0, label: 'Nothing', short: 'Nothing' },
  { rung: 1, label: 'Quietly on the board', short: 'On the board' },
  { rung: 2, label: 'With the next brief', short: 'With the brief' },
  { rung: 3, label: 'On the board when they can be reached', short: 'When reachable' },
  { rung: 4, label: 'A nudge', short: 'A nudge' },
  { rung: 5, label: 'A notification', short: 'Notification' },
];
export const rungLabel = (r: number): string => RUNGS[r]?.label ?? `Rung ${r}`;

export const KIND: Record<MoveKind, string> = {
  none: 'nothing', act: 'a direct change', note: 'a note on an item', place: 'a new sticky note', refresh: 'a refreshed card',
  ask: 'a question', prepare: 'a piece of prepared work', propose: 'a proposal', gather: 'a group of related items',
  page: 'a page', say: 'a line in the bubble', notify: 'a notification', widget: 'a widget from the library', retire: 'a tidy-up of old notes',
};

export const OUTCOME: Record<DecisionOutcome, string> = {
  noise: 'Filtered as noise', known: 'Already knew', quiet: 'Stayed quiet', held: 'Held for later', delivered: 'Put it in front of Alex',
  blocked: 'Stopped by a check', answered: 'Answered', learned: 'Learned from it',
};

const GATE: Record<string, string> = {
  noise: 'Noise filter', already_knows: 'Already knows', judge: 'Judgment', rung: 'How loud', write: 'Writing', repair: 'Repair',
  hold: 'Hold', release: 'Release', brief: 'Brief', board: 'Board', learn: 'Learning', ask: 'Question', asked: 'Asked before',
  budget: 'Budget', quiet: 'Quiet', model: 'Model', retire: 'Tidy-up', shortlist: 'Widget shortlist', widget: 'Widget',
};
export const gateName = (s: string): string => GATE[s] ?? (/^[A-Z]\d+$/.test(s) ? `Check ${s}` : s.replace(/[._]/g, ' ').replace(/^./, (c) => c.toUpperCase()));

export const plain = (s: string): string => s.replace(/[–—]/g, ',').replace(/!/g, '.');

/** One sentence about what Jody did with a decision. */
export function didSentence(d: Decision): string {
  const first = d.moves[0];
  const rung = d.ruling?.rung ?? first?.rung;
  switch (d.outcome) {
    case 'noise': return `Filtered it out as noise. Nothing was shown.`;
    case 'known': return `Already knew about it, so it said nothing.`;
    case 'quiet': return `Stayed quiet${rung != null ? ` (rung ${rung}: ${rungLabel(rung).toLowerCase()})` : ''}.`;
    case 'held': return `Held it${first ? ` as ${KIND[first.kind]}` : ''} until a better moment${rung != null ? ` (rung ${rung}: ${rungLabel(rung).toLowerCase()})` : ''}.`;
    case 'delivered': return `Put ${first ? KIND[first.kind] : 'something'} where Alex will see it${rung != null ? ` (rung ${rung}: ${rungLabel(rung).toLowerCase()})` : ''}.`;
    case 'answered': return `Answered Alex with ${first ? KIND[first.kind] : 'a reply'}${rung != null ? ` (rung ${rung})` : ''}.`;
    case 'blocked': return `A check stopped it, so nothing reached the board.`;
    case 'learned': return `Took note of what Alex did and changed nothing on the board.`;
  }
}

export const money = (n: number): string => (n === 0 ? '$0.00' : n < 0.01 ? '<$0.01' : `$${n.toFixed(2)}`);

export const dateLine = (ms: number, tz: string): string =>
  new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(ms));
export const timeLine = (ms: number, tz: string): string =>
  new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit' }).format(new Date(ms)) + ' PT';
