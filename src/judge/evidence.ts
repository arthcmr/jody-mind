/**
 * What a signal says, as plain strings: the text a judge reads, the evidence a writer may quote,
 * and where it came from. One place, so the judge, the writer and the grounding check agree.
 */
import type { SourceRef } from '../types/board.js';
import type { Person, Signal } from '../types/world.js';
import { clock12, dayLabel } from '../util/time.js';

const nameOf = (email: string, people: Person[], fallback?: string): string =>
  people.find((p) => p.email?.toLowerCase() === email.toLowerCase())?.name ?? fallback ?? email.split('@')[0]!;

/** The person a signal came from, if the org map knows them. */
export function senderOf(signal: Signal, people: Person[]): Person | undefined {
  const email = signal.kind === 'mail' ? signal.message.from.email
    : signal.kind === 'calendar' ? signal.event.attendees.find((a) => a.organizer)?.email : undefined;
  if (email) return people.find((p) => p.email?.toLowerCase() === email.toLowerCase());
  if (signal.kind === 'chat') return people.find((p) => p.id === signal.message.from.id || p.name === signal.message.from.name);
  return undefined;
}

export function senderName(signal: Signal, people: Person[]): string {
  if (signal.kind === 'mail') return nameOf(signal.message.from.email, people, signal.message.from.name);
  if (signal.kind === 'chat') return senderOf(signal, people)?.name ?? signal.message.from.name ?? signal.message.from.id;
  if (signal.kind === 'calendar') { const o = signal.event.attendees.find((a) => a.organizer); return o ? nameOf(o.email, people, o.name) : ''; }
  return '';
}

/** A short title for lists and traces. */
export function titleOf(signal: Signal): string {
  switch (signal.kind) {
    case 'mail': return signal.message.subject;
    case 'calendar': return `${signal.event.title} (${signal.change})`;
    case 'chat': return signal.message.text.slice(0, 80);
    case 'insight': return signal.insight.line;
    case 'board': return `Board: ${signal.signal.kind.replace(/_/g, ' ')}`;
    case 'ask': return signal.text;
  }
}

/** The text of the signal itself, for the judge and for wake-up rules. */
export function textOf(signal: Signal): string {
  switch (signal.kind) {
    case 'mail': return [signal.message.subject, signal.message.body ?? signal.message.snippet ?? ''].join('\n');
    case 'calendar': return [signal.event.title, signal.event.description ?? ''].join('\n');
    case 'chat': return signal.message.text;
    case 'insight': return signal.insight.line;
    case 'ask': return signal.text;
    case 'board': return '';
  }
}

export interface Evidence {
  /** Strings the writer may draw facts from. */
  evidence: string[];
  /** Strings code computed: day labels, times, detector lines. Always allowed. */
  computed: string[];
  sources: SourceRef[];
}

export function evidenceOf(signal: Signal, people: Person[], now: number, tz: string): Evidence {
  const when = (at: number) => `${dayLabel(at, now, tz)} ${clock12(at, tz)}`;
  switch (signal.kind) {
    case 'mail': {
      const m = signal.message;
      const who = senderName(signal, people);
      return {
        evidence: [who, m.from.name ?? '', m.subject, m.snippet ?? '', m.body ?? '', ...[...m.to, ...m.cc].map((e) => nameOf(e, people))],
        computed: [when(m.at)],
        sources: [{ kind: 'mail', id: m.thread_id, label: `${who}, ${when(m.at)}`, at: m.at }],
      };
    }
    case 'calendar': {
      const e = signal.event;
      return {
        evidence: [e.title, e.description ?? '', ...e.attendees.map((a) => nameOf(a.email, people, a.name))],
        computed: [when(e.start), clock12(e.end, tz)],
        sources: [{ kind: 'calendar', id: e.id, label: `${e.title}, ${when(e.start)}`, at: e.start }],
      };
    }
    case 'chat': {
      const who = senderName(signal, people);
      return {
        evidence: [who, signal.message.text, signal.message.channel],
        computed: [when(signal.message.at)],
        sources: [{ kind: signal.source === 'slack' ? 'slack' : 'connector', id: signal.message.id, label: `${who}, ${when(signal.message.at)}`, at: signal.message.at }],
      };
    }
    case 'insight': {
      const i = signal.insight;
      return {
        evidence: i.sources.flatMap((s) => [s.label, s.quote ?? '']),
        // A detector line is built by code from the evidence, so it counts as computed.
        computed: [i.line, ...(i.action ? [i.action.label] : [])],
        sources: i.sources,
      };
    }
    case 'ask':
      return { evidence: [signal.text], computed: [], sources: [{ kind: 'said_by_you', id: signal.id, label: `You, ${when(signal.at)}`, at: signal.at }] };
    case 'board':
      return { evidence: [], computed: [], sources: [{ kind: 'board', id: signal.signal.item, label: 'Your board', at: signal.at }] };
  }
}
