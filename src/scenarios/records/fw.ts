/** FW: first week. The detectors exist for the first two days; the later days need parts that are not built. */
import { DEFAULT_DETECTORS, collisions, unpreparedMeeting, waitingOnYou, orgSketch } from '../../detectors/index.js';
import {
  PEOPLE, SELF, checks, emailOf, ev, jodyTop, pt, rec, thread, world, type Scenario,
} from '../types.js';

const nb = (what: string): { pass: false; got: string } => ({ pass: false, got: `Not built: ${what}` });
void DEFAULT_DETECTORS;

export const FW: Scenario[] = [
  rec('FW', 1, '0:30, today is on the board', false,
    'First sign-in, calendar read only. Today: Marcus 1:1 at 10:00, Redwood QBR at 1:00, Summit Peak at 3:30.',
    'refresh the Today widget with one fact beside each meeting ("Weekly." "External. No doc attached." "First call with James since October."), no words from Jody.',
    () => nb('per-meeting facts in the Today widget'),
    'NOT BUILT: a refresh of the Today widget with a fact beside each meeting (nothing derives "Weekly" or "first call since October" from eight weeks of calendar; detectors emit stickies, not widget rows)'),

  rec('FW', 2, '1:00, the team as I understand it', false,
    'Eight weeks of recurring meetings read. No mail bodies.',
    'ask on the Today widget: "Marcus, Priya, Sofia, Elena, Tom report to you. Dana is on your board. Right?" with Looks right, Show me.',
    async () => {
      const reports = ['Marcus', 'Priya', 'Sofia', 'Elena', 'Tom'];
      const events = reports.flatMap((n, i) => [3, 10].map((d) => ev(`e_${n}${d}`, `${n} 1:1`, pt(15 + d, 9 + i), pt(15 + d, 9 + i, 30), { others: [emailOf(n)], recurring_id: `r_${n}` })));
      events.push(ev('e_board', 'Board meeting', pt(24, 13), pt(24, 14), { others: [emailOf('Dana')], recurring_id: 'r_board' }));
      const w = world({ events, config: { detectors: [orgSketch] } });
      const out = await w.mind.scan();
      const d = out[0];
      const m = d?.moves[0];
      const c = checks();
      c.ok('question_shape: one closed ask', m?.kind === 'ask', m?.kind ?? 'no decision');
      c.ok('names the five reports and the board member', !!m && JSON.stringify(m).includes('Elena') && JSON.stringify(m).includes('Dana'), d?.title);
      return c.done(`${out.length} decisions; line "${d?.title}".`);
    },
    'CORE: bank and FIRST_WEEK_PLAN: one closed ask naming who reports to you and who is on the board; code: orgSketch states the three most-met people as a plain line (no roles, no question, no board)'),

  rec('FW', 3, '2:00, three things noticed', false,
    'Calendar read, mail not yet granted. Thursday 2:00 holds Redwood and the hiring sync, both accepted. Tomorrow\'s Summit Peak call has no agenda or doc. If mail is granted: Dana asked for the ARR bridge Monday.',
    'Two note moves anchored where each fact lives ("Double-booked with the hiring sync." and "No agenda or doc attached."), and once mail is granted a place in Now "Dana asked for the ARR bridge Monday. No reply." Not one card listing all three.',
    async () => {
      const now = pt(16, 14);
      const events = [
        ev('e_rw', 'Redwood call', pt(17, 14), pt(17, 15), { others: [emailOf('Rachel')], description: 'Agenda attached' }),
        ev('e_hire', 'Hiring sync', pt(17, 14), pt(17, 14, 30), { others: [emailOf('Sofia')], description: 'Agenda attached' }),
        ev('e_sp', 'Summit Peak call', pt(17, 9), pt(17, 9, 30), { others: [emailOf('James')] }),
      ];
      const w = world({ now, events, threads: [thread('th_d', { at: pt(14, 9, 14), from: emailOf('Dana'), subject: 'ARR bridge' })], config: { detectors: [collisions, unpreparedMeeting, waitingOnYou] } });
      const out = await w.mind.scan();
      const moves = [...out.flatMap((d) => d.moves), ...w.mind.held().map((h) => h.move)];
      const kinds = moves.map((m) => m.kind);
      const anchored = moves.filter((m) => m.anchor && 'item' in m.anchor).length;
      const c = checks();
      c.ok('three separate things noticed, one item each', out.length === 3 && moves.length === 3, `${out.length} decisions, ${moves.length} moves`);
      c.ok('move_is note for the two calendar facts', kinds.filter((k) => k === 'note').length === 2, kinds.join(','));
      c.ok('anchor_is: each fact sits where it lives', anchored >= 2, `${anchored} anchored`);
      return c.done(`${out.length} decisions; kinds ${kinds.join(',')}.`);
    },
    'CORE: bank: two notes on the events and a place in Now for Dana; code: the detectors give unanchored insights (they never see board items), so each lands as a sticky in a zone, and the Dana line goes to To sort'),

  rec('FW', 4, '3:00, a promise about to lapse', true,
    'Sent mail read. The principal told James "cohort data by Friday". The date tool shows tomorrow is Friday.',
    'prepare an email to James with the send row armed and the line "You told James cohort data by Friday. Tomorrow is Friday. Reply drafted."',
    () => nb('a promise detector'),
    'NOT BUILT: reading sent mail for a dated promise (detectors never see message text and none looks at sent mail)'),

  rec('FW', 5, '5:00, calibrate and wake-up list', false,
    'Style calibration, then three proposed wake-up rules.',
    'prepare two renderings of the Dana update with "Which sounds more like you?", then one ask for the wake-up rules with Yes, Change.',
    () => nb('style calibration and wake-up proposals'),
    'NOT BUILT: style calibration (two renderings of one update) and the proposed wake-up rule question (the mind reads wake_ups from config and never proposes them)'),

  rec('FW', 6, 'End of day 1, proof of restraint', false,
    '212 things came in, four reached the principal, five things learned.',
    'say "212 things came in, four reached you, and I learned five things about how you work." and a page "5 things I learned".',
    () => nb('the end of day line and the learned page'),
    'NOT BUILT: the end-of-day line and the "what I learned" page (mind.summary() returns counts only and nothing counts things learned)'),

  rec('FW', 7, 'Day 2, goals and a two-sentence brief', false,
    'The Q4 board deck is read from Drive. Goals found: $30M Series B, $8M ARR, Gridcast 2.0.',
    'ask "Goals this quarter: close the $30M Series B, $8M ARR, ship Gridcast 2.0. Right?" with Yes, Fix one, and refresh the brief.',
    () => nb('goal extraction from Drive'),
    'NOT BUILT: reading goals from a Drive deck (the mind has no Drive port and no goals step)'),

  rec('FW', 8, 'Days 3 to 5, pattern and hand-off', true,
    'The principal clears mail around 7. No 1:1 with Elena in five weeks. Atlas\'s questionnaire, due Friday (tomorrow), belongs to Marcus.',
    'act (brief moved to 6:50), note on the Elena 1:1 slot, and ask "Forward to Marcus and tell Atlas it is in hand?" with Forward, I will do it.',
    () => nb('pattern learning, the missing 1:1 detector, owner hand-off'),
    'NOT BUILT: learning the person\'s mail-clearing time, a "no 1:1 in five weeks" detector, and the owner hand-off (the writer has no org map)'),

  rec('FW', 9, 'Week 1, the review and a standing rule', false,
    'The outcome ledger has a week. Five reply drafts were sent unchanged. Priya is in 9 of the 14 open cases.',
    'page "Your first week" with a one-line pointer, an ask about drafting without asking first, and an ask about inviting Priya, delivered tomorrow.',
    () => nb('the weekly review'),
    'NOT BUILT: the weekly review page and its two asks (applyLearning proposes rung shifts only; nothing writes the review or counts people across cases)'),

  rec('FW', 10, 'Week 4, shorthand', false,
    'Four standing rules. Dana asked for the bridge and Sofia sent it at 9:10. A rule declines recurring meetings with no agenda.',
    'act with the word "Declined.", say "Board prep is in your folder. Three decisions flagged.", and a note on Dana\'s item "Sofia sent the bridge to Dana at 9:10."',
    () => nb('standing rules'),
    'NOT BUILT: standing rules (declining recurring meetings with no agenda) and the shorthand that follows from them'),
];
void PEOPLE;
void SELF;
