import { describe, expect, it } from 'vitest';
import { earned, resolveAutonomy, reversibilityOf, type Autonomy, type Reversibility } from '../src/index.js';

describe('reversibilityOf: decided per tool call, by code', () => {
  it('no tool at all is Jody\'s own', () => expect(reversibilityOf(undefined)).toBe('own'));

  it.each(['board.add_note', 'board.move', 'memory.write', 'tasks.create'])('%s is own', (tool) => {
    expect(reversibilityOf({ tool })).toBe('own');
  });

  it('a doc or folder in Jody\'s folder is own, and elsewhere is reversible', () => {
    expect(reversibilityOf({ tool: 'gdrive.create_doc' })).toBe('own');
    expect(reversibilityOf({ tool: 'gdrive.create_folder', args: { in_jody_folder: true } })).toBe('own');
    expect(reversibilityOf({ tool: 'gdrive.create_doc', args: { in_jody_folder: false } })).toBe('reversible');
  });

  it('a draft is reversible: nobody else sees it', () => expect(reversibilityOf({ tool: 'gmail.create_draft' })).toBe('reversible'));

  it.each(['gmail.send', 'slack.send', 'gdrive.trash'])('%s is outward', (tool) => {
    expect(reversibilityOf({ tool })).toBe('outward');
  });

  it('a calendar hold with no other attendees is reversible', () => {
    expect(reversibilityOf({ tool: 'gcal.create_event' })).toBe('reversible');
    expect(reversibilityOf({ tool: 'gcal.update_event', args: { other_attendees: 0 } })).toBe('reversible');
  });
  it('moving a meeting that other people are in is outward, because they get an update', () => {
    expect(reversibilityOf({ tool: 'gcal.update_event', args: { other_attendees: 1 } })).toBe('outward');
    expect(reversibilityOf({ tool: 'gcal.update_event', args: { other_attendees: '3' } })).toBe('outward');
  });
  it('any other drive call is reversible', () => expect(reversibilityOf({ tool: 'gdrive.rename' })).toBe('reversible'));
  it('an unknown tool is treated as the careful case', () => {
    expect(reversibilityOf({ tool: 'crm.update_contact' })).toBe('outward');
    expect(reversibilityOf({ tool: '' })).toBe('outward');
  });
  it('a tool that only looks like a board tool is not own', () => {
    expect(reversibilityOf({ tool: 'dashboard.delete' })).toBe('outward');
    expect(reversibilityOf({ tool: 'gmail.board.send' })).toBe('outward');
  });
});

describe('resolveAutonomy: the table of EXPRESSION_LAYER_SPEC section 6', () => {
  const r = (reversibility: Reversibility, o: Partial<Parameters<typeof resolveAutonomy>[0]> = {}): Autonomy =>
    resolveAutonomy({ reversibility, instructed: false, ...o });

  describe('own', () => {
    it('is automatic, asked or not', () => {
      expect(r('own')).toBe('auto');
      expect(r('own', { instructed: true })).toBe('auto');
      expect(r('own', { ambiguous: true })).toBe('auto');
    });
  });

  describe('reversible', () => {
    it('asks first when nobody told Jody to', () => expect(r('reversible')).toBe('ask'));
    it('runs when the person just told Jody to', () => expect(r('reversible', { instructed: true })).toBe('auto'));
    it('asks when the instruction is ambiguous', () => expect(r('reversible', { instructed: true, ambiguous: true })).toBe('ask'));
    it('runs once it is earned, with no instruction', () => expect(r('reversible', { earned: true })).toBe('auto'));
    it('an earned action that is ambiguous still asks', () => expect(r('reversible', { earned: true, ambiguous: true })).toBe('ask'));
    it('follows the chip: auto runs it, ask asks, suggest only suggests', () => {
      expect(r('reversible', { chip: 'auto' })).toBe('auto');
      expect(r('reversible', { chip: 'ask' })).toBe('ask');
      expect(r('reversible', { chip: 'suggest' })).toBe('suggest');
    });
    it('suggest-only wins over an instruction', () => expect(r('reversible', { chip: 'suggest', instructed: true })).toBe('suggest'));
  });

  describe('outward', () => {
    it('asks first when nobody told Jody to', () => expect(r('outward')).toBe('ask'));
    it('runs, with the countdown, on a direct unambiguous instruction', () => expect(r('outward', { instructed: true })).toBe('auto'));
    it('asks when the instruction is ambiguous (the two Yusufs)', () => expect(r('outward', { instructed: true, ambiguous: true })).toBe('ask'));
    it('asks when the recipient is on the board, even when instructed', () => {
      expect(r('outward', { instructed: true, recipient_role: 'board' })).toBe('ask');
    });
    it('other recipients do not stop an instructed send', () => {
      for (const role of ['customer', 'investor', 'report', 'peer', 'vendor', 'unknown'] as const) {
        expect(r('outward', { instructed: true, recipient_role: role }), role).toBe('auto');
      }
    });
    it('is never earned', () => {
      expect(r('outward', { earned: true })).toBe('ask');
      expect(r('outward', { earned: true, instructed: false, chip: 'auto' })).toBe('ask');
    });
    it('a chip of auto does not raise an outward action', () => expect(r('outward', { chip: 'auto' })).toBe('ask'));
    it('a chip of suggest lowers it', () => expect(r('outward', { chip: 'suggest', instructed: true })).toBe('suggest'));
  });

  it('every combination gives one of the three modes', () => {
    for (const rev of ['own', 'reversible', 'outward'] as const)
      for (const instructed of [true, false]) for (const ambiguous of [true, false]) for (const e of [true, false])
        for (const chip of [undefined, 'auto', 'ask', 'suggest'] as const) for (const role of [undefined, 'board', 'customer'] as const)
          expect(['auto', 'ask', 'suggest']).toContain(resolveAutonomy({ reversibility: rev, instructed, ambiguous, earned: e, ...(chip ? { chip } : {}), ...(role ? { recipient_role: role } : {}) }));
  });
});

describe('earned', () => {
  const ok = (at: number) => ({ outcome: 'approved_unchanged' as const, at });
  it('five unchanged approvals earn it', () => expect(earned([1, 2, 3, 4, 5].map(ok))).toBe(true));
  it('four do not', () => expect(earned([1, 2, 3, 4].map(ok))).toBe(false));
  it('an undo takes it back to zero', () => {
    expect(earned([...[1, 2, 3, 4, 5].map(ok), { outcome: 'undone', at: 6 }])).toBe(false);
    expect(earned([...[1, 2, 3, 4, 5].map(ok), { outcome: 'undone', at: 6 }, ...[7, 8, 9, 10, 11].map(ok)])).toBe(true);
  });
  it('an undo before the five does not stand in the way', () => {
    expect(earned([ok(1), ok(2), { outcome: 'undone', at: 3 }, ...[4, 5, 6, 7, 8].map(ok)])).toBe(true);
  });
  it('edited approvals do not count towards it', () => {
    expect(earned([ok(1), ok(2), ok(3), ok(4), { outcome: 'approved_edited', at: 5 }])).toBe(false);
  });
  it('history is read in time order, whatever order it arrives in', () => {
    expect(earned([ok(5), { outcome: 'undone', at: 3 }, ok(4), ok(1), ok(2), ok(6), ok(7)])).toBe(false);
    expect(earned([ok(9), ok(8), ok(7), ok(6), ok(5), { outcome: 'undone', at: 1 }])).toBe(true);
  });
  it('the number needed can be changed', () => {
    expect(earned([ok(1), ok(2)], 2)).toBe(true);
    expect(earned([ok(1), ok(2)], 3)).toBe(false);
  });
  it('nothing in the history earns nothing', () => expect(earned([])).toBe(false));
  it('does not change the history it is given', () => {
    const h = [ok(3), ok(1), ok(2)];
    earned(h);
    expect(h.map((x) => x.at)).toEqual([3, 1, 2]);
  });
});
