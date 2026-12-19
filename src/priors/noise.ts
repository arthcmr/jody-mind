/**
 * Priors that code enforces before any model runs. COMMON_SENSE_SPEC section 5.
 * Each returns a reason when the signal should end at rung 0 without a judge call.
 */
import type { MailMessage, Person, Signal } from '../types/world.js';

export interface NoiseVerdict { noise: true; prior: string; reason: string }

const NO_REPLY = /(^|[._-])(no-?reply|do-?not-?reply|notifications?|mailer-daemon|bounce|news|newsletter|digest|updates?|billing|receipts?|invoice)([._+-]|@)/i;
const CAL_NOTICE = /^(invitation|accepted|declined|tentative(ly accepted)?|updated invitation|canceled event|cancelled event|reminder):/i;
const AUTO = /\b(out of office|automatic reply|auto[- ]?reply|autoreply|away from my desk)\b/i;
const RECEIPT = /\b(receipt|invoice|payment (received|confirmation)|order confirmation|your statement)\b/i;

export function mailNoise(m: MailMessage, self: string, sender?: Person): NoiseVerdict | null {
  if (m.labels.includes('SENT') || m.from.email.toLowerCase() === self.toLowerCase())
    return { noise: true, prior: 'mail.own_message', reason: 'Their own message.' };
  if (m.auto_reply || AUTO.test(m.subject))
    return { noise: true, prior: 'mail.auto_reply_is_not_an_answer', reason: 'An automatic reply is not an answer.' };
  if (CAL_NOTICE.test(m.subject))
    return { noise: true, prior: 'mail.calendar_notice', reason: 'A calendar notice. The calendar already shows it.' };
  // A known person is never noise because of how their address looks.
  const known = sender && sender.role !== 'unknown' && sender.role !== 'vendor';
  if (!known && (m.list_unsubscribe || m.labels.some((l) => /^CATEGORY_(PROMOTIONS|SOCIAL|UPDATES|FORUMS)$/.test(l))))
    return { noise: true, prior: 'mail.newsletter', reason: 'A newsletter or bulk mail.' };
  if (!known && NO_REPLY.test(m.from.email))
    return { noise: true, prior: 'mail.no_reply_sender', reason: 'Sent by a no-reply address.' };
  if (!known && RECEIPT.test(m.subject))
    return { noise: true, prior: 'mail.receipt', reason: 'A receipt.' };
  return null;
}

/** Being on CC is for information. Only a direct addressee is "asked". */
export const askedDirectly = (m: MailMessage, self: string): boolean =>
  m.to.some((t) => t.toLowerCase() === self.toLowerCase());

export function signalNoise(signal: Signal, self: string, sender?: Person): NoiseVerdict | null {
  if (signal.kind === 'mail') return mailNoise(signal.message, self, sender);
  if (signal.kind === 'calendar') {
    const e = signal.event;
    if (e.personal) return { noise: true, prior: 'cal.personal_is_skipped', reason: 'A personal entry. Never read.' };
    if (e.all_day && signal.change !== 'cancelled') return { noise: true, prior: 'cal.all_day_is_a_marker', reason: 'An all-day entry is a marker, not a meeting.' };
    if (e.kind === 'working_location') return { noise: true, prior: 'cal.working_location', reason: 'A working location entry.' };
  }
  if (signal.kind === 'chat' && !signal.message.dm && !signal.message.mentions_self)
    return { noise: true, prior: 'chat.not_addressed', reason: 'A channel message that does not mention them.' };
  return null;
}
