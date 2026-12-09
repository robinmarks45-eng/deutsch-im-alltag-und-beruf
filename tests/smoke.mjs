// Browser smoke test (optional; needs Playwright with Chromium installed):
//   python3 -m http.server 8765   (from the repository root, in another terminal)
//   node tests/smoke.mjs [base-url]
// Opens the dashboard, every Ward German tool, Writing and Dialogues, and fails on any page error.
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module'; const { chromium } = createRequire(import.meta.url)('playwright');
const base = process.argv[2] || 'http://localhost:8765/';
const b = await chromium.launch(); const errs = [];
const p = await b.newPage({ viewport: { width: 420, height: 900 } });
p.on('pageerror', (e) => errs.push('pageerror ' + e.message));
p.on('console', (m) => { if (m.type() === 'error') errs.push('console ' + m.text()); });
await p.goto(base); await p.waitForSelector('#dash-start-daily', { timeout: 20000 });
await p.screenshot({ path: tmpdir() + '/dab-smoke-dash.png', fullPage: true });
const txt = await p.textContent('main'); console.log('dash has forecast', txt.includes('Due in the next 7 days'), txt.includes('Last 8 weeks'));
await p.goto(base + '#/ward'); await p.waitForSelector('#ab-q');
console.log('abbr rows', await p.locator('.ab-say').count());
await p.fill('#ab-q', 'blut'); console.log('filtered', await p.locator('.ab-say').count());
await p.click('#ab-cards'); await p.click('#ab-show'); await p.click('#ab-yes');
console.log('card2', await p.textContent('#ward-body').then(t=>t.slice(0,40)));
await p.click('[data-wsub="grammar"]'); await p.click('.gr-open >> nth=0');
for (let i = 0; i < 6; i++) await p.locator(`.gq[data-q="${i}"]`).first().click();
console.log('grammar result', (await p.textContent('#ward-body')).match(/Result: \d \/ 6/)?.[0]);
await p.click('[data-wsub="register"]'); await p.click('#rg-start'); await p.locator('.rg-pick').first().click();
console.log('register', await p.locator('#rg-next').count());
await p.click('[data-wsub="numbers"]'); await p.fill('#nm-in', '120/80'); await p.click('#nm-check');
console.log('numbers', (await p.textContent('#ward-body')).includes('Correct') || (await p.textContent('#ward-body')).includes('Not quite'));
await p.screenshot({ path: tmpdir() + '/dab-smoke-num.png', fullPage: true });
await p.goto(base + '#/writing'); await p.waitForSelector('#wr-text');
await p.selectOption('#wr-sel', 'wt-17'); await p.click('text=Check it yourself');
console.log('writing check items', await p.locator('details.callout li').count());
await p.goto(base + '#/dialogues'); await p.waitForTimeout(500);
console.log('dialogue opts has 033', (await p.content()).includes('dlg-033'));
const prog = await p.evaluate(() => JSON.parse(localStorage.getItem('dab_progress_v1')).ward);
console.log('ward progress', JSON.stringify(prog).slice(0, 200));
console.log('ERRORS', errs);
await b.close();
if (errs.length) process.exit(1);
