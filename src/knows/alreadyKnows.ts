/**
 * The "already knows" check. COMMON_SENSE_SPEC section 3.
 * Code, not a model: the worst thing a proactive assistant does is tell you what you just did.
 */
import { textOf, type BoardSnapshot } from '../types/board.js';
import type { Situation } from '../types/judge.js';
import type { Person, Signal, ThreadState } from '../types/world.js';
import { overlap } from '../util/text.js';

export type Knows =
  | { knows: false }
  | { knows: true; reason: KnowsReason; detail: string; /** What to do instead of speaking. */ then: 'close' | 'none' | 'quiet' | 'refresh' };

export type KnowsReason =
  | 'they_replied' | 'they_read_it' | 'they_made_it' | 'they_responded' | 'in_front_of_them'
  | 'already_said' | 'someone_answered' | 'owner_has_it';

export interface KnowsInput {
  signal: Signal;
  situation: Situation;
  board: BoardSnapshot;
  /** State of the mail thread, when the signal is mail. */
  thread?: ThreadState | null;
  /** Facts Jody already said on this case, with the time. */
  said: { fact: string; at: number }[];
  /** The fact about to be said, when known (detector lines). */
  fact?: string;
  /** Who owns this matter in the org map, if not the principal. */
  owner?: Person;
  /** True when the principal was asked directly (in To, or mentioned). */
  asked_directly: boolean;
  /** Something material changed since it was last said. */
  changed?: boolean;
}

const SAME = 0.75;
/** The same words with a different number are a different fact: "3:00 is free" is not "2:00 is free". */
const digits = (x: string): string => (x.match(/\d+/g) ?? []).join(',');
const sameFact = (a: string, b: string): boolean => overlap(a, b) >= SAME && digits(a) === digits(b);

export function alreadyKnows(i: KnowsInput): Knows {
  const { signal, situation: s, thread } = i;

  if (signal.kind === 'mail' && thread) {
    if (thread.self_replied_at != null && thread.self_replied_at >= signal.at)
      return { knows: true, reason: 'they_replied', detail: 'They sent a message in the thread after this one.', then: 'close' };
    if (thread.others_replied_after(signal.at) && !i.asked_directly)
      return { knows: true, reason: 'someone_answered', detail: 'Someone else on the thread already answered.', then: 'none' };
  }

  if (signal.kind === 'calendar') {
    const me = signal.event.attendees.find((a) => a.self);
    if (signal.event.by_self && (signal.change === 'created' || signal.change === 'updated'))
      return { knows: true, reason: 'they_made_it', detail: 'They created or changed this event themselves.', then: 'none' };
    if (me && me.response !== 'needsAction' && signal.change !== 'starting' && signal.change !== 'ended')
      return { knows: true, reason: 'they_responded', detail: `They already ${me.response} it.`, then: 'none' };
  }

  if (i.fact) {
    const prior = i.said.find((x) => sameFact(x.fact, i.fact!));
    if (prior) {
      return i.changed
        ? { knows: true, reason: 'already_said', detail: 'Said before, and something changed: update it in place.', then: 'refresh' }
        : { knows: true, reason: 'already_said', detail: 'Jody already said this.', then: 'none' };
    }
    for (const id of s.attention.looking_at) {
      const it = i.board.items[id];
      if (it && overlap(textOf(it), i.fact) >= SAME)
        return { knows: true, reason: 'in_front_of_them', detail: 'It is already on an item in view.', then: 'none' };
    }
  }

  // The owner is on the thread. If the principal is only copied, or the thread is moving without them, the owner has it.
  if (i.owner && signal.kind === 'mail' && thread && i.owner.email && thread.participants.includes(i.owner.email)
    && (!i.asked_directly || thread.others_replied_after(signal.at - 24 * 60 * 60_000)))
    return { knows: true, reason: 'owner_has_it', detail: `${i.owner.name} owns this and is on the thread.`, then: 'none' };

  if (signal.kind === 'mail' && thread?.read && s.attention.minutes_since_last_seen < 24 * 60)
    return { knows: true, reason: 'they_read_it', detail: 'They read it, so it is not news. At most a quiet note if something is owed.', then: 'quiet' };

  return { knows: false };
}
