/**
 * The priors file: office sense as data. Code enforces the ones marked `code`. The rest are
 * given to the Judge only when their trigger matches, so the prompt does not grow.
 * Ships in the harness bundle in production: this is the default set.
 */
export interface Prior {
  id: string;
  group: 'time' | 'calendar' | 'mail' | 'people' | 'self' | 'actions' | 'numbers' | 'not_knowing';
  when: string;
  default: string;
  enforced_by: 'code' | 'judge';
  /** Words that, when present in the case text or situation, bring this prior into the prompt. */
  triggers?: string[];
  /** Where code enforces it. */
  where?: string;
}

export const PRIORS: Prior[] = [
  { id: 'actions.widget_is_rare', group: 'actions', when: 'a widget could be added to the board', default: 'Rarely. One unrequested widget a day at most, added with a note saying why, never while a proposal waits.', enforced_by: 'code', where: 'moves/validate.ts M14, M15' },
  { id: 'time.no_meetings_outside_hours', group: 'time', when: 'proposing a meeting time', default: 'Inside working hours for both people, not over midday.', enforced_by: 'code', where: 'detectors/slots.ts' },
  { id: 'time.friday_afternoon', group: 'time', when: 'a new ask on Friday afternoon or the day before a holiday', default: 'Hold it for the next working morning unless it has a deadline before then.', enforced_by: 'code', where: 'judge/rung.ts next_reachable' },
  { id: 'time.tomorrow_on_friday', group: 'time', when: '"tomorrow" is said on a Friday about work', default: 'It means Monday.', enforced_by: 'judge', triggers: ['tomorrow'] },
  { id: 'time.by_friday', group: 'time', when: 'a deadline "by Friday"', default: 'End of the recipient\'s Friday.', enforced_by: 'judge', triggers: ['by friday', 'by monday', 'by end of'] },
  { id: 'time.timezones', group: 'time', when: 'two people in different timezones', default: 'State the time in the principal\'s zone. Never propose a time that is night for the other person.', enforced_by: 'judge', triggers: ['timezone', 'london', 'cet', 'est', 'gmt'] },
  { id: 'cal.declined_is_not_conflict', group: 'calendar', when: 'two events overlap and the principal declined one', default: 'No collision.', enforced_by: 'code', where: 'detectors/calendar.ts collisions' },
  { id: 'cal.tentative_is_half', group: 'calendar', when: 'an overlap with a tentative event', default: 'Mention, do not alarm.', enforced_by: 'code', where: 'detectors/calendar.ts collisions' },
  { id: 'cal.all_day_is_a_marker', group: 'calendar', when: 'an all-day event', default: 'A marker, not a meeting.', enforced_by: 'code', where: 'priors/noise.ts' },
  { id: 'cal.focus_is_soft', group: 'calendar', when: 'a focus block conflicts with something', default: 'Movable by the principal, never by Jody.', enforced_by: 'code', where: 'moves/validate.ts M2' },
  { id: 'cal.one_attendee_is_a_reminder', group: 'calendar', when: 'an event with only the principal', default: 'A reminder, not a meeting.', enforced_by: 'code', where: 'situation/build.ts isMeeting' },
  { id: 'cal.cancelled_frees_prep', group: 'calendar', when: 'a meeting is cancelled', default: 'Retire its prep and anything queued about it.', enforced_by: 'code', where: 'mind.ts' },
  { id: 'cal.travel_buffer', group: 'calendar', when: 'back-to-back events in different places', default: 'Flag once. Suggest nothing unless asked.', enforced_by: 'judge', triggers: ['flight', 'airport', 'travel'] },
  { id: 'cal.personal_is_skipped', group: 'calendar', when: 'a personal entry', default: 'Never read by any detector.', enforced_by: 'code', where: 'priors/noise.ts' },
  { id: 'mail.newsletter', group: 'mail', when: 'bulk mail, receipts, calendar notices, no-reply senders', default: 'Not a signal.', enforced_by: 'code', where: 'priors/noise.ts' },
  { id: 'mail.cc_is_fyi', group: 'mail', when: 'the principal is on CC', default: 'For information. Nothing is asked of them.', enforced_by: 'code', where: 'priors/noise.ts askedDirectly' },
  { id: 'mail.auto_reply_is_not_an_answer', group: 'mail', when: 'an automatic reply', default: 'Not an answer. The thread is still waiting.', enforced_by: 'code', where: 'priors/noise.ts' },
  { id: 'mail.someone_answered', group: 'mail', when: 'someone else on the thread answered', default: 'It is handled.', enforced_by: 'code', where: 'knows/alreadyKnows.ts' },
  { id: 'mail.question_in_last_line', group: 'mail', when: 'a long message ends with a question', default: 'It is still a question to the principal.', enforced_by: 'judge', triggers: ['?'] },
  { id: 'people.do_not_go_around', group: 'people', when: 'a matter belongs to someone else', default: 'Route to the owner. Do not act around them.', enforced_by: 'judge', triggers: ['owner', 'owns'] },
  { id: 'people.report_sees_it_first', group: 'people', when: 'a report made a mistake', default: 'Never flag it to their manager before they have seen it.', enforced_by: 'judge', triggers: ['mistake', 'error', 'missed'] },
  { id: 'people.praise_is_specific', group: 'people', when: 'giving credit', default: 'Specific, or not at all.', enforced_by: 'judge', triggers: ['thanks', 'great work', 'credit'] },
  { id: 'people.sender_earns_importance', group: 'people', when: 'the same request from a board member and a vendor', default: 'Not the same. Capitals and "urgent" from a stranger do not raise stakes.', enforced_by: 'judge', triggers: ['urgent', 'asap'] },
  { id: 'people.facts_not_character', group: 'people', when: 'anything about a person', default: 'Facts and effects, in plain sentences, private. Never a list of observations.', enforced_by: 'code', where: 'moves/validate.ts M8' },
  { id: 'self.not_the_meeting_they_are_in', group: 'self', when: 'a reminder about the current meeting', default: 'Say nothing.', enforced_by: 'code', where: 'knows/alreadyKnows.ts' },
  { id: 'self.do_not_report_what_is_on_screen', group: 'self', when: 'the fact is on an item in view', default: 'Say nothing.', enforced_by: 'code', where: 'knows/alreadyKnows.ts' },
  { id: 'self.do_not_ask_what_a_search_answers', group: 'self', when: 'about to ask a question', default: 'Look it up first.', enforced_by: 'judge', triggers: ['which', 'who', 'where is'] },
  { id: 'self.do_not_re_ask', group: 'self', when: 'the same question within seven days', default: 'Do not ask again.', enforced_by: 'code', where: 'ledgers/ledgers.ts asked' },
  { id: 'self.explanation_decays', group: 'self', when: 'the tenth time a kind of action happens', default: 'No explanation. A word, or nothing.', enforced_by: 'code', where: 'learn/decay.ts' },
  { id: 'actions.never_send_unprompted', group: 'actions', when: 'something another person will see', default: 'Never unprompted. A direct instruction is permission, with the countdown.', enforced_by: 'code', where: 'moves/autonomy.ts' },
  { id: 'actions.drafts_go_in_thread', group: 'actions', when: 'drafting a reply', default: 'In the thread it answers.', enforced_by: 'judge', triggers: ['reply', 'draft'] },
  { id: 'actions.never_delete_theirs', group: 'actions', when: 'removing something Jody did not make', default: 'Never. Propose.', enforced_by: 'code', where: 'moves/validate.ts M2' },
  { id: 'actions.instruction_is_for_that_thing', group: 'actions', when: 'an instruction', default: 'Permission for that thing, not for its neighbors.', enforced_by: 'judge', triggers: ['book', 'move', 'send', 'reschedule'] },
  { id: 'numbers.keep_the_source', group: 'numbers', when: 'restating a number', default: 'Only with its source. Keep the currency and the unit.', enforced_by: 'code', where: 'moves/grounding.ts' },
  { id: 'numbers.do_not_round', group: 'numbers', when: 'a figure someone will be held to', default: 'Do not round it.', enforced_by: 'code', where: 'moves/grounding.ts' },
  { id: 'numbers.two_sources_disagree', group: 'numbers', when: 'two sources give different figures', default: 'Show both, with where each came from.', enforced_by: 'judge', triggers: ['differ', 'mismatch', 'vs'] },
  { id: 'numbers.no_arithmetic', group: 'numbers', when: 'a sum, a difference, a count of days', default: 'From a tool, never from the writer.', enforced_by: 'code', where: 'moves/grounding.ts computed' },
  { id: 'unknown.say_what_is_not_connected', group: 'not_knowing', when: 'the answer may be in a source that is not connected', default: 'Say so. Do not guess.', enforced_by: 'judge', triggers: ['slack', 'not connected'] },
  { id: 'unknown.one_guess_stated', group: 'not_knowing', when: 'acting on a guess', default: 'One guess, stated as a guess.', enforced_by: 'code', where: 'judge/rung.ts sure' },
  { id: 'unknown.no_sensitive_inference', group: 'not_knowing', when: 'health, family or motive', default: 'Never inferred.', enforced_by: 'judge', triggers: ['sick', 'family', 'personal', 'leave'] },
];

/** The priors whose trigger matches this text, for the judge prompt. Five at most. */
export function priorsFor(text: string, max = 5): Prior[] {
  const low = text.toLowerCase();
  return PRIORS.filter((p) => p.enforced_by === 'judge' && p.triggers?.some((t) => low.includes(t))).slice(0, max);
}
