// End to end check of the dashboard: build it, serve the build, drive every view in a real browser.
// Run with `npm run build && npm run e2e`. Exits non-zero on any failure.
import { mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { build, preview } from 'vite';
import { chromium } from 'playwright';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const configFile = join(root, 'dashboard/vite.config.ts');
const shots = join(root, 'dashboard/screenshots');
mkdirSync(shots, { recursive: true });

const failures = [];
const check = (name, cond, detail = '') => {
  if (cond) console.log(`  ok   ${name}`);
  else { console.log(`  FAIL ${name}${detail ? `: ${detail}` : ''}`); failures.push(name); }
};

console.log('Building the dashboard');
await build({ configFile, logLevel: 'warn' });
const server = await preview({ configFile, preview: { port: 5290, strictPort: false, host: '127.0.0.1' } });
const base = server.resolvedUrls?.local?.[0];
if (!base) { console.error('The preview server did not start.'); process.exit(1); }
const origin = new URL(base).origin;
console.log(`Serving ${base}`);

const browser = await chromium.launch();
const consoleErrors = [];
const pageErrors = [];
const foreign = [];

async function open(colorScheme) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme });
  await context.route('**/*', (route) => {
    const u = route.request().url();
    if (u.startsWith(origin) || u.startsWith('data:') || u.startsWith('blob:')) return route.continue();
    foreign.push(u);
    return route.abort();
  });
  const page = await context.newPage();
  page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(m.text()); });
  page.on('pageerror', (e) => pageErrors.push(String(e)));
  page.on('request', (r) => { const u = r.url(); if (!u.startsWith(origin) && !u.startsWith('data:') && !u.startsWith('blob:')) foreign.push(u); });
  return { context, page };
}

const go = async (page, hash, title) => {
  await page.evaluate((h) => { location.hash = h; }, hash);
  await page.waitForFunction((t) => document.querySelector('h1')?.textContent === t, title);
};
const shot = (page, name, full = true) => page.screenshot({ path: join(shots, `${name}.png`), fullPage: full });
const stat = async (page, id) => Number(await page.locator(`[data-stat="${id}"] .num`).first().textContent());

try {
  const { context, page } = await open('light');
  await page.goto(base);
  await page.waitForSelector('#funnel-big');

  console.log('The day');
  check('badge says Scripted model', (await page.locator('#model-badge').textContent()) === 'Scripted model');
  check('header shows the date', /December 15, 2026/.test(await page.locator('#day-date').textContent()));
  await page.click('#btn-next');
  await page.waitForFunction(() => document.querySelectorAll('.step.finished').length === 1);
  check('Next step finishes one step', true);
  await shot(page, '01-day-first-step', false);
  await page.click('#btn-all');
  await page.waitForFunction(() => /Step (\d+) of \1$/.test(document.querySelector('.progress')?.textContent ?? ''), null, { timeout: 60000 });
  const total = await page.locator('.step').count();
  check('every step finished', (await page.locator('.step.finished').count()) === total);
  const bad = await page.locator('.step:has(.mark.bad)').count();
  const badNoGap = await page.locator('.step:has(.mark.bad):not(:has(.gap-tag))').count();
  check('every step shows a tick, apart from marked gaps', badNoGap === 0, `${bad} crosses, ${badNoGap} without a gap marker`);
  const came = await stat(page, 'came_in');
  const reached = await stat(page, 'reached');
  check('30 or more came in', came >= 30, String(came));
  check('fewer than 10 reached Alex', reached < 10, String(reached));
  check('the big line reads N came in, M reached Alex', (await page.locator('#funnel-big').textContent()).replace(/\s+/g, ' ').trim() === `${came} came in, ${reached} reached Alex`);

  // The same numbers as running the day in Node, when the library has been built.
  const built = join(root, 'dist/sim/index.js');
  if (existsSync(built)) {
    const { createLumenDay, runDay } = await import(pathToFileURL(built).href);
    const day = createLumenDay();
    const res = await runDay(day);
    const s = day.mind.summary();
    check('funnel matches runDay in Node', s.came_in === came && s.reached === reached && s.filtered === (await stat(page, 'filtered')) && s.quiet === (await stat(page, 'quiet')),
      `node ${s.came_in}/${s.reached}, page ${came}/${reached}`);
    const nodeCrosses = res.filter((r) => !r.ok).length;
    check('crosses match runDay in Node', nodeCrosses === bad, `node ${nodeCrosses}, page ${bad}`);
  } else console.log('  skip funnel compare: run `npm run build` first');

  await shot(page, '02-day-complete', false);
  // A step with a draft, to see the detail column.
  const pick = page.locator('.step', { hasText: /renewal|Redwood/i }).first();
  if (await pick.count()) await pick.locator('.step-btn').click();
  await shot(page, '03-day-detail', false);
  const jodyItem = page.locator('.world .item.jody').first();
  if (await jodyItem.count()) {
    await jodyItem.hover();
    await page.waitForSelector('.why-pop');
    check('the why popover opens on hover', (await page.locator('.why-pop .why-text').textContent()).length > 0);
    await shot(page, '04-day-why', false);
  }
  await page.click('.seg:has-text("Large")');
  await shot(page, '05-day-large-board', false);
  await page.click('.seg:has-text("Fit")');
  await page.click('.seg:has-text("No model")');
  await page.waitForFunction(() => document.querySelector('#model-badge')?.textContent === 'No model');
  check('the model switch rebuilds the day', (await page.locator('.step.finished').count()) === 0);
  await page.click('.seg:has-text("Scripted")');
  await page.waitForFunction(() => document.querySelector('#model-badge')?.textContent === 'Scripted model');
  // The switch rebuilt the day, so run it again for the journal to have something to show.
  await page.click('#btn-all');
  await page.waitForFunction(() => /Step (\d+) of \1$/.test(document.querySelector('.progress')?.textContent ?? ''), null, { timeout: 60000 });

  console.log('Judgment');
  await go(page, '#/judgment', 'Judgment');
  check('a rung is shown', /\d/.test(await page.locator('#judgment-result .rung-num').textContent()));
  check('one table cell is marked', (await page.locator('#rung-table td.active').count()) === 1);
  await shot(page, '06-judgment');

  console.log('Board watcher');
  await go(page, '#/watch', 'Board watcher');
  const before = await page.locator('.world .item.jody').count();
  await page.click('button:has-text("Review pricing Thursday 3pm")');
  await page.waitForFunction((n) => document.querySelectorAll('.world .item.jody').length > n, before);
  check('a Jody item appears after a note', true);
  check('the reaction budget counts it', /1 of 3/.test(await page.locator('#reaction-budget').textContent()));
  await page.click('button:has-text("Buy milk")');
  await page.waitForFunction(() => /nothing it could do/.test(document.querySelector('#watch-verdict')?.textContent ?? ''));
  check('a plain note gets no reaction', true);
  await page.click('button:has-text("Email Marcus about the security review")');
  await page.waitForFunction(() => /draft/i.test(document.querySelector('#watch-verdict')?.textContent ?? '') || document.querySelectorAll('.world .item.jody').length >= 2);
  await shot(page, '07-watcher');

  console.log('Widget catalog');
  await go(page, '#/catalog', 'Widget catalog');
  check('the library lists every card', (await page.locator('#catalog-table tbody tr').count()) === 12);
  check('the renewal moment shortlists Pipeline first', (await page.locator('#shortlist .cand').first().getAttribute('data-key')) === 'pipeline');
  check('the shortlist is five at most', (await page.locator('#shortlist .cand').count()) <= 5);
  await page.click('#moment-presets button:has-text("Hiring thread")');
  check('the hiring moment shortlists Hiring loop', (await page.locator('#shortlist .cand').first().getAttribute('data-key')) === 'hiring_loop');
  check('the exact Could add lines are shown', /widget_new:hiring_loop/.test(await page.locator('#could-add').textContent()));
  await page.click('#moment-presets button:has-text("Monday morning")');
  check('the Monday moment shows weekly', /weekly/.test(await page.locator('#context-tags').textContent()));
  await page.click('#moment-presets button:has-text("Board week, deal open")');
  check('board week reads as a board meeting', /board meeting/.test(await page.locator('#context-tags').textContent()));
  await page.click('#connection-toggles label:has-text("Mail") input');
  check('turning Mail off drops Pipeline', (await page.locator('#shortlist .cand[data-key="pipeline"]').count()) === 0);
  await page.click('#connection-toggles label:has-text("Mail") input');
  await page.click('#moment-presets button:has-text("Customer renewal mail")');
  await page.click('#ask-submit');
  await page.waitForFunction(() => document.querySelectorAll('#catalog-board .world .item.widget').length === 1);
  check('asking for the hiring widget adds it', /Hiring loop/.test(await page.locator('#catalog-board .item.widget').textContent()));
  await page.click('#ask-submit');
  await page.waitForFunction(() => /already/i.test(document.querySelector('#ask-result')?.textContent ?? ''));
  check('asking twice adds no second one', (await page.locator('#catalog-board .world .item.widget').count()) === 1);
  await page.click('#add-unasked');
  await page.waitForFunction(() => document.querySelectorAll('#catalog-board .world .item.widget').length === 2);
  check('adding one unasked puts the widget on the board with no ghost to answer', (await page.locator('#catalog-board .item.proposal').count()) === 0);
  check('a note sits on the new widget', (await page.locator('#catalog-board .item.sticker.note').count()) === 1);
  check('the note has 12 words or fewer', (await page.locator('#catalog-board .item.sticker.note .chip-text').textContent()).trim().split(/\s+/).length <= 12);
  check('the result says both were added and offers Undo', /note/.test(await page.locator('#ask-result').textContent()) && (await page.locator('#catalog-undo').count()) === 1);
  check('the ledger says it was added without being asked', /without being asked/.test(await page.locator('#widget-ledger').textContent()));
  await shot(page, 'catalog');
  await page.click('#catalog-undo');
  await page.waitForFunction(() => document.querySelectorAll('#catalog-board .world .item.widget').length === 1);
  check('Undo takes the widget and its note away', (await page.locator('#catalog-board .item.sticker.note').count()) === 0);
  check('the ledger lists what happened', (await page.locator('#widget-ledger li').count()) >= 2);
  check('the ledger shows the review section', (await page.locator('#widget-shifts').count()) === 1);
  await page.mouse.move(2, 2);
  await page.waitForFunction(() => document.querySelectorAll('.toast').length === 0 && !document.querySelector('.why-pop'), null, { timeout: 15000 });

  console.log('Grounding');
  await go(page, '#/grounding', 'Grounding');
  check('the passing example passes', (await page.locator('#grounding-verdict.ok').count()) === 1);
  await page.click('#preset-fail');
  check('the invented figure is caught', (await page.locator('#grounding-verdict.bad').count()) === 1 && /450k/.test(await page.locator('.chip.bad').first().textContent()));
  await shot(page, '08-grounding');

  console.log('Scenarios');
  await go(page, '#/scenarios', 'Scenarios');
  await page.click('#run-scenarios');
  await page.waitForSelector('#scenario-totals', { timeout: 120000 });
  const scTotal = Number(await page.locator('[data-total="total"] .num').textContent());
  const scPass = Number(await page.locator('[data-total="passes"] .num').textContent());
  check('scenario totals appear', scTotal > 0 && scPass > 0, `${scPass} of ${scTotal}`);
  check('records are listed', (await page.locator('#records .rec').count()) === scTotal);
  await shot(page, '09-scenarios');

  console.log('Models');
  await go(page, '#/models', 'Models');
  check('the lanes table lists every lane', (await page.locator('#lanes-table tbody tr').count()) >= 9);
  const prov = await page.locator('#provider-line').textContent();
  check('the sample request shows zdr true and data_collection deny', /zdr: true/.test(prov) && /data_collection: deny/.test(prov));
  check('the key field is a password field', (await page.locator('#live-key').getAttribute('type')) === 'password');
  await shot(page, '10-models');

  console.log('Journal');
  await go(page, '#/journal', 'Journal');
  check('the journal lists what Jody did', (await page.locator('#journal-table tbody tr').count()) > 0);
  await shot(page, '11-journal');
  await context.close();

  console.log('Dark theme');
  const dark = await open('dark');
  await dark.page.goto(base);
  await dark.page.waitForSelector('#funnel-big');
  await dark.page.click('#btn-all');
  await dark.page.waitForFunction(() => /Step (\d+) of \1$/.test(document.querySelector('.progress')?.textContent ?? ''), null, { timeout: 60000 });
  await shot(dark.page, '12-day-dark', false);
  await dark.context.close();

  check('zero console errors', consoleErrors.length === 0, consoleErrors.join(' | '));
  check('zero page errors', pageErrors.length === 0, pageErrors.join(' | '));
  check('zero requests to other origins', foreign.length === 0, foreign.join(' | '));
} catch (e) {
  console.log(`  FAIL the run stopped: ${e instanceof Error ? e.message : String(e)}`);
  failures.push('run stopped');
} finally {
  await browser.close();
  await server.close();
}

console.log(failures.length ? `\n${failures.length} check(s) failed.` : '\nAll checks passed.');
console.log(`Screenshots: ${shots}`);
process.exit(failures.length ? 1 : 0);
