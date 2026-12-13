import { test, before, after, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import puppeteer from 'puppeteer';

const ORIGIN = 'https://kite.zerodha.com';
const extensionPath = fileURLToPath(new URL('../extension', import.meta.url));
const mockHtml = readFileSync(new URL('./mock-kite.html', import.meta.url), 'utf8');
const SETTLE_MS = 500; // open delay + the mock chart taking focus + the guard reacting

let browser;
let extension;
let page;
let pageErrors;

before(async () => {
  browser = await puppeteer.launch({
    pipe: true,
    enableExtensions: [extensionPath],
    // Nothing resolves, so a request that slips past interception cannot reach a real site.
    args: ['--host-resolver-rules=MAP * ~NOTFOUND'],
  });
  [extension] = (await browser.extensions()).values();
});

after(() => browser?.close());

beforeEach(async () => {
  page = await browser.newPage();
  pageErrors = [];
  page.on('pageerror', (e) => pageErrors.push(e.message));
  await page.setRequestInterception(true);
  page.on('request', (req) =>
    req.url().startsWith(`${ORIGIN}/`)
      ? req.respond({ contentType: 'text/html', body: mockHtml })
      : req.abort());
  await visit('/dashboard');
});

afterEach(async () => {
  assert.deepEqual(pageErrors, []);
  await page.close();
});

async function visit(path) {
  await page.goto(ORIGIN + path);
  await page.bringToFront();
  await sleep(200); // let the content script read storage
}

async function tap(...keys) {
  for (const key of keys) await page.keyboard.press(key);
}

const selectedId = () => page.$eval('.item-wrapper.selected', (el) => el.dataset.id);
const focused = () => page.evaluate(() => document.activeElement.tagName);

// The charts opened so far; also checks that no `c` was sent beyond those.
async function assertOpened(...tokens) {
  await sleep(SETTLE_MS);
  const { opens, cCount } = await page.evaluate(() => window.mock);
  assert.deepEqual(opens, tokens);
  assert.equal(cCount, tokens.length);
}

test('a single tap opens the chart of the new row', async () => {
  await tap('ArrowDown');
  await assertOpened(102);
  assert.equal(new URL(page.url()).pathname, '/markets/chart/web/tvc/NSE/SYM102/102');
});

test('Up works and wraps around', async () => {
  await page.evaluate(() => window.mock.select(103));
  await tap('ArrowUp');
  await assertOpened(102);
  await page.evaluate(() => window.mock.selectHeader());
  await tap('ArrowUp');
  await assertOpened(102, 104);
});

test('holding an arrow opens only the final row, once, on release', async () => {
  for (let i = 0; i < 3; i++) {
    await page.keyboard.down('ArrowDown'); // repeats after the first have `repeat` set
    await sleep(200);
  }
  await assertOpened();
  await page.keyboard.up('ArrowDown');
  await assertOpened(104);
});

test('quick taps open only the last chart', async () => {
  await tap('ArrowDown', 'ArrowDown', 'ArrowDown');
  await assertOpened(104);
});

test('overlapping arrows open only after both are released', async () => {
  await page.keyboard.down('ArrowDown');
  await page.keyboard.down('ArrowUp'); // Kite ignores this: two keys are held
  await page.keyboard.up('ArrowDown');
  await assertOpened();
  await page.keyboard.up('ArrowUp');
  await assertOpened(102);
});

// The selection is moved by hand in the next two tests, so that only the
// extension's own filtering can stop the chart from opening.
test('typing in an input does nothing', async () => {
  await page.focus('#search');
  await page.keyboard.down('ArrowDown');
  await page.evaluate(() => window.mock.select(103));
  await page.keyboard.up('ArrowDown');
  await assertOpened();
});

test('arrows with modifiers are ignored', async () => {
  for (const modifier of ['Shift', 'Control', 'Alt', 'Meta']) {
    await page.keyboard.down(modifier);
    await page.keyboard.down('ArrowDown');
    await page.evaluate(() => window.mock.select(103));
    await page.keyboard.up('ArrowDown');
    await page.keyboard.up(modifier);
    await assertOpened();
    await page.evaluate(() => window.mock.select(101));
  }
});

test('untrusted arrow events are ignored', async () => {
  await page.evaluate(() => {
    for (const type of ['keydown', 'keyup']) {
      document.body.dispatchEvent(new KeyboardEvent(type, { key: 'ArrowDown', keyCode: 40, bubbles: true }));
    }
  });
  await assertOpened();
  assert.equal(await selectedId(), 'row-102');
});

test('selecting a group header does nothing', async () => {
  await tap('ArrowUp');
  await assertOpened();
  assert.equal(await page.$('.item-wrapper.selected'), null);
  await tap('ArrowDown', 'ArrowDown');
  await assertOpened(102);
});

test('nothing happens when the URL is already that chart', async () => {
  await visit('/markets/chart/web/ciq/NSE/SYM102/102');
  await tap('ArrowDown');
  await assertOpened();
  assert.equal(await selectedId(), 'row-102');
});

test('arrows that do not change the selection do nothing', async () => {
  await page.focus('#outside'); // Kite ignores watchlist keys here
  await tap('ArrowDown');
  await assertOpened();
  assert.equal(await selectedId(), 'row-101');

  await page.evaluate(() => document.activeElement.blur());
  await tap('ArrowDown', 'ArrowUp'); // ends on the row it started from
  await assertOpened();
});

test('losing window focus cancels the pending open', async () => {
  await tap('ArrowDown');
  await page.focus('#chart');
  await assertOpened();
});

test('the toolbar icon toggles the extension off and on', async () => {
  const click = async () => {
    await page.triggerExtensionAction(extension);
    await sleep(200);
  };
  const action = async () => {
    const [worker] = await extension.workers();
    return worker.evaluate(async () => ({
      badge: await chrome.action.getBadgeText({}),
      title: await chrome.action.getTitle({}),
    }));
  };

  await click();
  assert.deepEqual(await action(), { badge: 'OFF', title: 'Quick Chart Mode for Zerodha Kite: off (click to toggle)' });
  await tap('ArrowDown');
  await assertOpened();

  await visit('/dashboard'); // stays off in a freshly loaded page
  await tap('ArrowDown');
  await assertOpened();

  await click();
  assert.deepEqual(await action(), { badge: '', title: 'Quick Chart Mode for Zerodha Kite: on (click to toggle)' });
  await tap('ArrowDown');
  await assertOpened(103);
});

test('focus guard: the chart cannot keep focus, so arrows keep working', async () => {
  await tap('ArrowDown');
  await assertOpened(102);
  assert.equal(await focused(), 'BODY');
  await tap('ArrowDown');
  await assertOpened(102, 103);
});

test('focus guard: a hovered chart keeps focus', async () => {
  await page.mouse.move(500, 150);
  await tap('ArrowDown');
  await assertOpened(102);
  assert.equal(await focused(), 'IFRAME');
});

test('focus guard: stops 3 seconds after an open', async () => {
  await tap('ArrowDown');
  await assertOpened(102);
  await sleep(3000);
  await page.focus('#chart');
  await sleep(200);
  assert.equal(await focused(), 'IFRAME');
});

test('a chart that takes focus late does not cancel the next open', async () => {
  await tap('ArrowDown');
  await sleep(500);
  await page.evaluate(() => {
    window.addEventListener('keyup', (e) => {
      if (e.key === 'ArrowDown') setTimeout(() => document.getElementById('chart').focus(), 30);
    }, { once: true });
  });
  await tap('ArrowDown');
  await assertOpened(102, 103);
});
