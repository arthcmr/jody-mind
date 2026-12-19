import { judgeRequest } from '../../../src/index.js';
import type { Lane } from '../../../src/index.js';
import { DEFAULT_LANES, DEFAULT_PROVIDER, buildBody, verifyLanes } from '../../../src/openrouter/index.js';
import { h } from '../dom.js';
import { situationFor } from '../sample.js';
import { app, buildDay, hasKey, setKey } from '../state.js';
import { btn, card, field, pageHeader } from '../ui.js';

const NOTE: Partial<Record<Lane, string>> = {
  triage: 'A fast first look.', judge: 'Reads one message and gives a verdict.', judge_escalated: 'A second opinion when the first is unsure.',
  scout: 'Reads long material.', enrich: 'Looks things up on the public web.', writer: 'Writes the words on the board.',
  batch_memory: 'Overnight memory work.', weekly_review: 'A weekly look back.', deep: 'Slow, careful thinking on request.',
};

let verifyState: { kind: 'idle' | 'running' | 'ok' | 'error'; text: string; missing: string[] } = { kind: 'idle', text: '', missing: [] };

export function modelsView(root: HTMLElement): void {
  const render = () => {
    root.replaceChildren(
      pageHeader('Models', 'Which models Jody may call, what stays on the person’s device, and exactly what a request looks like.'),
      lanes(render), whereItGoes(), preview(), live(render));
  };
  render();
}

function lanes(rerender: () => void): HTMLElement {
  const entries = Object.entries(DEFAULT_LANES) as [Lane, (typeof DEFAULT_LANES)[Lane]][];
  const notes = (lane: Lane, c: (typeof DEFAULT_LANES)[Lane]): string => [
    NOTE[lane], c.batch ? 'Batch: half price, results come later.' : '', c.cache_ttl ? `The fixed prompt is cached for ${c.cache_ttl}.` : '',
    c.provider?.zdr === false ? 'Not zero retention: only public web questions.' : '', c.healing ? 'Broken JSON is repaired on the way back.' : '',
  ].filter(Boolean).join(' ');
  const reasoning = (c: (typeof DEFAULT_LANES)[Lane]): string => (c.reasoning ? (c.reasoning.effort ? `Effort ${c.reasoning.effort}` : c.reasoning.max_tokens ? `Up to ${c.reasoning.max_tokens} tokens` : 'On') : 'None');
  const v = verifyState;
  return card('Lanes',
    h('div', { class: 'notice' }, h('strong', { text: 'Check these before relying on them. ' }), 'The model ids come from the plan. They could not be confirmed against OpenRouter’s live list when they were written.'),
    h('div', { class: 'table-wrap' }, h('table', { class: 'data', id: 'lanes-table' },
      h('thead', {}, h('tr', {}, ['Lane', 'Models, in order', 'Max tokens', 'Reasoning', 'Notes'].map((t) => h('th', { text: t })))),
      h('tbody', {}, entries.map(([lane, c]) => h('tr', {}, h('th', { text: lane.replace(/_/g, ' ') }),
        h('td', {}, c.models.map((m) => h('div', { class: `mono model${v.missing.includes(m) ? ' missing' : ''}`, text: m }))),
        h('td', { class: 'n', text: String(c.max_tokens) }), h('td', { text: reasoning(c) }), h('td', { class: 'notes', text: notes(lane, c) })))))),
    h('div', { class: 'row' },
      btn(v.kind === 'running' ? 'Checking' : 'Verify against OpenRouter', () => {
        verifyState = { kind: 'running', text: 'Asking OpenRouter for its public model list.', missing: [] }; rerender();
        verifyLanes().then((r) => {
          verifyState = r.ok ? { kind: 'ok', text: `All ${r.checks.length} model ids were found.`, missing: [] }
            : { kind: 'error', text: `${r.missing.length} of ${new Set(r.checks.map((c) => c.model)).size} model ids were not found. They are marked in the table.`, missing: r.missing };
          rerender();
        }).catch((e: unknown) => { verifyState = { kind: 'error', text: `Could not check: ${e instanceof Error ? e.name.replace(/^OpenRouterError:/, '') : 'the request failed'}. This page may be offline.`, missing: [] }; rerender(); });
      }, { disabled: v.kind === 'running', id: 'verify-lanes' }),
      v.text ? h('span', { class: v.kind === 'ok' ? 'ok-text' : v.kind === 'error' ? 'bad-text' : 'muted', id: 'verify-result', role: 'status', text: v.text }) : h('span', { class: 'muted', text: 'This is the only network call the page can make, and only when you press the button. No key is sent.' })));
}

function whereItGoes(): HTMLElement {
  const li = (t: string) => h('li', { text: t });
  return card('What goes where',
    h('div', { class: 'two-col even' },
      h('div', { class: 'place' }, h('h3', { class: 'sub-h', text: 'On the person’s device' }),
        h('ul', { class: 'plain-list' }, [
          'The situation: the time, the calendar, where they are looking', 'What Jody already knows', 'Cases, the matters Jody follows', 'Ledgers, the counts of what it did',
          'Prompts and validators', 'Grounding, the check that every fact has a source', 'The board itself', 'The calls to OpenRouter, made with the person’s own key',
        ].map(li))),
      h('div', { class: 'place' }, h('h3', { class: 'sub-h', text: 'On Jody’s server' }),
        h('ul', { class: 'plain-list' }, ['Minting a capped starter key', 'Adding up outcome counts that carry no content'].map(li)),
        h('p', { class: 'strong-line', text: 'The server never sees content.' }))));
}

function preview(): HTMLElement {
  const req = judgeRequest({
    situation: situationFor({ moment: 'desk', nudges: 0 }), from: 'Rachel Kim, a customer', text: 'Hi Alex, can you confirm the renewal terms by 3pm today? Rachel',
    already_said: [], offered: [], priors: [], examples: [], session_id: 'sample', tag: 'sample:judge',
  });
  const body = buildBody(req, DEFAULT_LANES.judge);
  const provider = body.provider as { zdr?: boolean; data_collection?: string };
  const json = JSON.stringify(body, (k, v) => (k === 'schema' ? '(the judge answer format)' : v), 2);
  return card('A sample request',
    h('p', { class: 'muted', text: `This is the body of a sample judge request, built by the library. Nothing is sent. Zero data retention is ${provider.zdr ? 'on' : 'off'} and data collection is set to ${provider.data_collection}.` }),
    h('div', { class: 'provider-line', id: 'provider-line' }, h('span', { class: 'chip ok', text: `zdr: ${String(provider.zdr)}` }), h('span', { class: 'chip ok', text: `data_collection: ${provider.data_collection}` }),
      h('span', { class: 'muted', text: `Default policy: ${JSON.stringify(DEFAULT_PROVIDER)}` })),
    h('pre', { class: 'code', id: 'request-json', text: json }));
}

function live(rerender: () => void): HTMLElement {
  const input = h('input', { type: 'password', id: 'live-key', placeholder: 'OpenRouter key', autocomplete: 'off', spellcheck: false, aria: { label: 'OpenRouter key' } });
  return card('Use a real model',
    h('p', { text: 'You can run the Lumen Grid day with a real model through your own OpenRouter key. The people, mail and calendar in the sample are invented, and pressing the button sends that sample data to OpenRouter.' }),
    h('p', { class: 'muted', text: 'The key is saved in this browser’s local storage so a reload keeps it. It is stored as plain text on this computer, is never logged, and leaves the browser only to call OpenRouter. Remove the key deletes it.' }),
    h('div', { class: 'row' }, field('Key', input),
      btn('Use a real model', () => { if (!input.value.trim()) return; setKey(input.value); input.value = ''; buildDay('live'); rerender(); }, { id: 'live-go' }),
      hasKey() ? btn('Remove the key', () => { setKey(undefined); buildDay('scripted'); rerender(); }, { small: true }) : null),
    hasKey() ? h('p', { class: 'ok-text', text: app.mode === 'live' ? 'A key is held. The day view now uses the live model. Go to A day at Lumen Grid and press Next step.' : 'A key is saved in this browser.' }) : null);
}
