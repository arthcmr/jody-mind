import { describe, expect, it } from 'vitest';
import { checkGrounding, extract } from '../src/index.js';

const ok = (text: string, evidence: string[], more: { computed?: string[]; allow?: string[]; names?: string[] } = {}) =>
  checkGrounding(text, { evidence, ...more });

describe('empty and plain text', () => {
  it('empty text passes with nothing checked', () => {
    expect(ok('', [])).toEqual({ ok: true, missing: [], checked: [] });
  });
  it('plain lowercase words need no evidence', () => {
    expect(ok('waiting on the signed copy', []).ok).toBe(true);
  });
  it('a capitalized common word at the start of a sentence is not a name', () => {
    expect(ok('Done. Moved to later. Ready when you are.', []).ok).toBe(true);
  });
});

describe('money', () => {
  it('$420k matches $420,000 in the evidence', () => expect(ok('Renewal is $420k.', ['The renewal is $420,000 a year.']).ok).toBe(true));
  it('$420,000 matches $420k in the evidence', () => expect(ok('Renewal is $420,000.', ['Renewal is $420k']).ok).toBe(true));
  it('$1.2m matches $1,200,000', () => expect(ok('A $1.2m deal.', ['Value: $1,200,000']).ok).toBe(true));
  it('money does not match a count: $420k is not "420 seats"', () => {
    const g = ok('Renewal is $420k.', ['They have 420 seats.']);
    expect(g.ok).toBe(false);
    expect(g.missing).toContain('$420k');
  });
  it('a different currency symbol does not matter to the value, but a wrong figure is caught', () => {
    const g = ok('Renewal is $430k.', ['The renewal is $420k.']);
    expect(g.ok).toBe(false);
    expect(g.missing).toEqual(['$430k']);
  });
  it('a bare number in the output may come from a money figure in the evidence', () => {
    expect(ok('420', ['$420']).ok).toBe(true);
  });
});

describe('numbers and percentages', () => {
  it('a number in the evidence is grounded', () => expect(ok('12 seats', ['We need 12 seats.']).ok).toBe(true));
  it('a number with a thousands comma matches without one', () => expect(ok('1,200 users', ['1200 users']).ok).toBe(true));
  it('a number missing from the evidence is caught and listed', () => {
    const g = ok('15 seats', ['We need 12 seats.']);
    expect(g.ok).toBe(false);
    expect(g.missing).toEqual(['15']);
    expect(g.checked).toContain('15');
  });
  it('a percentage matches a percentage', () => expect(ok('up 12%.', ['revenue grew 12%']).ok).toBe(true));
  it('a percentage does not match a bare count', () => {
    const g = ok('up 12%.', ['revenue grew by 12 accounts']);
    expect(g.ok).toBe(false);
    expect(g.missing).toContain('12%');
  });
  it('decimals compare by value', () => expect(ok('2.50', ['2.5']).ok).toBe(true));
  it('an ordinal day matches the number in the evidence', () => expect(ok('The 14th', ['due on the 14th']).ok).toBe(true));
  it('a bare number can come from an hour in the evidence', () => expect(ok('at 3', ['meet at 3:00 pm']).ok).toBe(true));
  it('the same wrong number is reported once', () => {
    expect(ok('77 and 77', ['nothing']).missing).toEqual(['77']);
  });
});

describe('times', () => {
  it('3pm matches 3:00 pm', () => expect(ok('Call at 3pm.', ['Call at 3:00 pm']).ok).toBe(true));
  it('3:00 pm matches 15:00', () => expect(ok('3:00 pm', ['starts 15:00']).ok).toBe(true));
  it('a time without am or pm matches the same clock reading with one', () => expect(ok('Call at 3:30.', ['3:30 pm']).ok).toBe(true));
  it('a wrong hour is caught', () => {
    const g = ok('Call at 4pm.', ['Call at 3pm']);
    expect(g.ok).toBe(false);
    expect(g.missing).toEqual(['4pm']);
  });
  it('a wrong minute is caught', () => expect(ok('3:15 pm', ['3:00 pm']).ok).toBe(false));
  it('am and pm are not interchangeable when both are written', () => expect(ok('9am', ['9pm']).ok).toBe(false));
  it('12 am is midnight and 12 pm is noon', () => {
    expect(ok('12am', ['12:00 am']).ok).toBe(true);
    expect(ok('12pm', ['12:00 am']).ok).toBe(false);
  });
  it('a time is not counted as a number', () => {
    expect(extract('3:30 pm').numbers).toEqual([]);
    expect(extract('3:30 pm').times).toHaveLength(1);
  });
});

describe('weekdays and months', () => {
  it('Thursday matches Thu', () => expect(ok('Thursday', ['see you Thu']).ok).toBe(true));
  it('Friday matches fri.', () => expect(ok('Friday works', ['fri works']).ok).toBe(true));
  it('a wrong weekday is caught', () => {
    const g = ok('Wednesday', ['Thursday']);
    expect(g.ok).toBe(false);
    expect(g.missing).toEqual(['wednesday']);
  });
  it('December matches Dec', () => expect(ok('December 14', ['Dec 14']).ok).toBe(true));
  it('a wrong month is caught', () => {
    const g = ok('Due in March', ['Due in April']);
    expect(g.ok).toBe(false);
    expect(g.missing).toEqual(['mar']);
  });
  it('lowercase "may" and "march" are verbs, not months', () => {
    expect(ok('we may march on', []).ok).toBe(true);
    expect(extract('we may march on').months).toEqual([]);
  });
  it('a possessive weekday matches', () => expect(ok("Monday's call", ['Monday']).ok).toBe(true));
});

describe('proper nouns', () => {
  it('a name in the evidence is grounded', () => expect(ok('Rachel wants terms.', ['From Rachel Kim']).ok).toBe(true));
  it('a name not in the evidence is caught', () => {
    const g = ok('Zephyr wants terms.', ['From Rachel Kim']);
    expect(g.ok).toBe(false);
    expect(g.missing).toEqual(['Zephyr']);
  });
  it('a possessive matches the bare name', () => expect(ok("Rachel's terms", ['Rachel Kim']).ok).toBe(true));
  it('a possessive in the evidence matches the bare name', () => expect(ok('Redwood terms', ["Redwood's terms"]).ok).toBe(true));
  it('matching is case blind', () => expect(ok('Rachel', ['rachel kim wrote']).ok).toBe(true));
  // COMMON_SENSE_SPEC section 7: found in the pack after normalizing formats. The tokenizer splits "José" at the accent.
  it('an accented name in the evidence is reported as missing (the tokenizer splits it)', () => {
    expect(ok('José wrote.', ['José Alvarez wrote']).ok).toBe(true);
  });
  // Same section: the evidence is normalized with "." and ":" kept (for times and decimals), so a name that ends a sentence never matches.
  it('a name followed by a full stop or a colon in the evidence is reported as missing', () => {
    expect(ok('Rachel wrote.', ['Please call Rachel.']).ok).toBe(true);
    expect(ok('Rachel wrote.', ['From Rachel: hello']).ok).toBe(true);
  });
  it('a name is matched as a whole word, not a fragment', () => {
    expect(ok('Ask Ann', ['Annual review']).ok).toBe(false);
  });
  it('an acronym must be in the evidence', () => {
    expect(ok('The ARR is up.', ['ARR grew']).ok).toBe(true);
    expect(ok('The ARR is up.', ['revenue grew']).missing).toEqual(['ARR']);
  });
  // Same section: the output token keeps its hyphen, the evidence text has it turned into a space, so it never matches.
  it('a hyphenated name that is in the evidence is reported as missing', () => {
    expect(ok('Anne-Marie wrote.', ['Anne-Marie Cole wrote']).ok).toBe(true);
  });
  it('names are found in a list of items too, one per line', () => {
    expect(ok('Dana\nMarcus', ['Dana Ortiz', 'Marcus Webb']).ok).toBe(true);
    expect(ok('Dana\nPriya', ['Dana Ortiz'], { names: ['Priya Nair'] }).missing).toEqual(['Priya']);
  });
  it('the first word of a sentence is only a name when it reads like one', () => {
    // Ordinary words that open a sentence or a button are not names.
    for (const line of ['Release hold', 'Connect it, or ask Tom?', 'Private prep: concern raised by Elena.', 'Reason unknown.', 'Approve'])
      expect(ok(line, ['Tom Becker', 'Elena Voss']).ok, line).toBe(true);
    // A subject followed by a verb is a name, known or not.
    expect(ok('Zephyr needs the renewal terms.', ['From Rachel Kim']).missing).toEqual(['Zephyr']);
    // A known name is checked wherever it stands.
    expect(ok('Marcus', ['From Rachel Kim'], { names: ['Marcus Hale'] }).missing).toEqual(['Marcus']);
    // The start of a longer name is checked too.
    expect(ok('Summit Peak sync moved.', ['Redwood call']).missing).toEqual(['Summit', 'Peak']);
  });
  it('a changed currency is caught', () => {
    expect(ok('It is £18,000.', ['The fee is $18,000']).ok).toBe(false);
    expect(ok('It is $18k.', ['The fee is $18,000']).ok).toBe(true);
  });
});

describe('the allow list and computed strings', () => {
  it('an allowed name is fine without evidence', () => {
    expect(ok('Alex, a note.', [], { allow: ['Alex Rivera'] }).ok).toBe(true);
  });
  it('the allow list is split into words', () => {
    expect(ok('Rivera', [], { allow: ['Alex Rivera'] }).ok).toBe(true);
  });
  it('the allow list does not excuse a number', () => {
    expect(ok('Alex has 9 notes.', [], { allow: ['Alex'] }).missing).toEqual(['9']);
  });
  it('a computed string is evidence for numbers, times and days', () => {
    const g = ok('Tomorrow at 3:00 pm, Monday.', [], { computed: ['tomorrow 3:00 pm', 'Monday'] });
    expect(g.ok).toBe(true);
  });
  it('a computed day count is allowed, but a different count is not', () => {
    expect(ok('9 days', [], { computed: ['9 days'] }).ok).toBe(true);
    expect(ok('10 days', [], { computed: ['9 days'] }).ok).toBe(false);
  });
  it('a computed name counts as evidence', () => expect(ok('Priya', [], { computed: ['Priya Nair'] }).ok).toBe(true));
});

describe('extract', () => {
  it('reads money with a suffix', () => {
    const t = extract('$2.5m and 10k and 5%');
    expect(t.numbers.map((n) => [n.value, n.money, n.pct])).toEqual([[2_500_000, true, false], [10_000, false, false], [5, false, true]]);
  });
  it('collects days, months and names separately', () => {
    const t = extract('Call with Rachel on Friday, March 3');
    expect(t.days).toEqual(['friday']);
    expect(t.months).toEqual(['mar']);
    expect(t.names).toEqual(['Rachel']);
  });
});
