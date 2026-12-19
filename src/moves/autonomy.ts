/** Autonomy. EXPRESSION_LAYER_SPEC section 6. Reversibility is decided per call, by code. */
import type { Autonomy, Reversibility } from '../types/move.js';
import type { Role } from '../types/world.js';

export interface ToolCall { tool: string; args?: Record<string, unknown> }

/** How hard a tool call is to take back. Unknown tools are treated as the careful case. */
export function reversibilityOf(call: ToolCall | undefined): Reversibility {
  if (!call) return 'own';
  const { tool, args = {} } = call;
  if (tool.startsWith('board.') || tool.startsWith('memory.') || tool.startsWith('tasks.')) return 'own';
  if (tool === 'gdrive.create_doc' || tool === 'gdrive.create_folder') return args.in_jody_folder === false ? 'reversible' : 'own';
  if (tool === 'gmail.create_draft') return 'reversible';
  if (tool === 'gmail.send' || tool === 'slack.send' || tool === 'gdrive.trash') return 'outward';
  if (tool.startsWith('gcal.')) {
    // Changing a meeting other people are in sends them an update.
    const others = Number(args.other_attendees ?? 0);
    return others > 0 ? 'outward' : 'reversible';
  }
  if (tool.startsWith('gdrive.')) return 'reversible';
  return 'outward';
}

export interface AutonomyInput {
  reversibility: Reversibility;
  /** The principal just told Jody to do this, by typing or by a gesture. */
  instructed: boolean;
  /** The instruction could mean two things (two people named Yusuf). */
  ambiguous?: boolean;
  /** Who will see an outward action. */
  recipient_role?: Role;
  /** This kind of action was approved unchanged five times and not undone since. */
  earned?: boolean;
  /** A per-task choice the person made on the autonomy chip. Never raises an outward action. */
  chip?: Autonomy;
}

export function resolveAutonomy(i: AutonomyInput): Autonomy {
  if (i.reversibility === 'own') return 'auto';
  if (i.reversibility === 'reversible') {
    if (i.chip === 'suggest') return 'suggest';
    if (i.instructed || i.earned || i.chip === 'auto') return i.ambiguous ? 'ask' : 'auto';
    return 'ask';
  }
  // Outward: runs only on a direct, unambiguous instruction, with the countdown. A board recipient always waits for a tap.
  if (i.chip === 'suggest') return 'suggest';
  if (i.instructed && !i.ambiguous && i.recipient_role !== 'board') return 'auto';
  return 'ask';
}

/** Earned autonomy: five unchanged approvals of a kind, and no undo since. Never for outward actions. */
export function earned(history: { outcome: 'approved_unchanged' | 'approved_edited' | 'undone' | 'declined'; at: number }[], needed = 5): boolean {
  let run = 0;
  for (const h of [...history].sort((a, b) => a.at - b.at)) {
    if (h.outcome === 'approved_unchanged') run++;
    else if (h.outcome === 'undone') run = 0;
  }
  return run >= needed;
}
