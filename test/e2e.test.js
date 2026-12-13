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
  await browser.waitForTarget((target) => target.type() === 'service_worker');
});

after(() => browser?.close());

// A tab on the mock Kite, whose page errors fail the test.
async function newTab() {
  const tab = await browser.newPage();
  tab.on('pageerror', (e) => pageErrors.push(e.message));
  await tab.setRequestInterception(true);
  tab.on('request', (req) =>
    req.url().startsWith(`${ORIGIN}/`)
      ? req.respond({ contentType: 'text/html', body: mockHtml })
      : req.abort());
  return tab;
}

beforeEach(async () => {
  pageErrors = [];
  page = await newTab();
  await inWorker(() => chrome.storage.local.clear());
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

async function inWorker(fn, ...args) {
  const [worker] = await extension.workers();
  return worker.evaluate(fn, ...args);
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

// --- My Watchlist ---

const chartPath = (symbol, token, exchange = 'NSE') => `/markets/chart/web/tvc/${exchange}/${symbol}/${token}`;
const TEN = Array.from({ length: 10 }, (_, i) => chartPath(`SYM${201 + i}`, 201 + i));

// Headless Chrome does not turn synthetic keys into commands, so they are fired in the service worker.
async function command(name) {
  await inWorker(async (name) => {
    let [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    chrome.commands.onCommand.dispatch(name, tab);
  }, name);
  await sleep(150);
}
const addCurrent = () => command('add-to-watchlist');
const togglePanel = () => command('toggle-watchlist');

// Changes the address the way Kite does, with no event a content script can see.
const goTo = (path) => page.evaluate((path) => history.pushState({}, '', path), path);

async function addCharts(...paths) {
  for (const path of paths) {
    await goTo(path);
    await addCurrent();
  }
}

const stored = async () => (await inWorker(() => chrome.storage.local.get({ watchlist: [] }))).watchlist;
const tokens = async () => (await stored()).map((item) => item.token);
const seed = (...list) => inWorker((watchlist) => chrome.storage.local.set({ watchlist }), list.map(
  ([symbol, token, exchange = 'NSE', encoded = symbol]) =>
    ({ symbol, token, exchange, path: chartPath(encoded, token, exchange) })));
const seedThree = () => seed(['AAA', 1], ['BBB', 2], ['CCC', 3]);

// Runs in the extension's shadow root, which the page's own selectors do not reach.
const inUi = (fn, tab = page) => tab.evaluate(
  `(${fn})(document.querySelector('qcm-watchlist')?.shadowRoot)`);
const panelShown = (tab) => inUi((ui) => !!ui && !ui.querySelector('.panel').hidden, tab);
const toastText = () => inUi((ui) => ui?.querySelector('.toast').textContent);
const title = (tab) => inUi((ui) => ui.querySelector('h2').textContent, tab);
const symbols = (tab) => inUi((ui) => [...ui.querySelectorAll('.symbol')].map((el) => el.textContent), tab);
const highlighted = () => inUi((ui) => [...ui.querySelectorAll('li.selected .symbol')].map((el) => el.textContent));
const uiClick = async (selector) => (await page.$(`qcm-watchlist >>> ${selector}`)).click();
const row = (n) => `li:nth-child(${n}) .open`;
const mock = () => page.evaluate(() => window.mock);
// Not page.url(), which lags behind a pushState.
const pathname = () => page.evaluate(() => location.pathname);

async function assertRoutes(...paths) {
  await sleep(SETTLE_MS);
  const { routes, cCount } = await mock();
  assert.deepEqual(routes, paths);
  assert.equal(cCount, 0); // content.js stayed out of it
}

test('1: adding the chart on screen stores it and shows a toast', async () => {
  await goTo(chartPath('HEROMOTOCO', 345089));
  await addCurrent();
  assert.equal(await toastText(), 'HEROMOTOCO added. Alt+Q opens your list.');
  assert.equal(await inUi((ui) => ui.querySelector('.toast').role), 'status');
  assert.deepEqual(await stored(), [
    { token: 345089, symbol: 'HEROMOTOCO', exchange: 'NSE', path: chartPath('HEROMOTOCO', 345089) },
  ]);
  await sleep(2600);
  assert.equal(await toastText(), '');
});

test('1: a duplicate add leaves the list unchanged', async () => {
  await addCharts(chartPath('HEROMOTOCO', 345089));
  await goTo('/markets/chart/web/ciq/NSE/HEROMOTOCO/345089'); // same token
  await addCurrent();
  assert.equal(await toastText(), 'HEROMOTOCO is already in your list');
  assert.deepEqual(await tokens(), [345089]);
});

test('1: with no chart open there is nothing to add', async () => {
  await addCurrent();
  assert.equal(await toastText(), 'Open a chart first');
  assert.deepEqual(await stored(), []);
});

test('1: adding works while the chart iframe has focus', async () => {
  await goTo(chartPath('SYM101', 101));
  await page.focus('#chart');
  await addCurrent();
  assert.deepEqual(await tokens(), [101]);
  assert.equal(await focused(), 'IFRAME');
});

test('1: ten rapid adds lose nothing', async () => {
  // All in one go, inside the content script's own world, so that they truly overlap.
  const cdp = await page.createCDPSession();
  const contexts = [];
  cdp.on('Runtime.executionContextCreated', ({ context }) => contexts.push(context));
  await cdp.send('Runtime.enable');
  const { id } = contexts.find((context) => context.auxData.type === 'isolated' && context.origin.startsWith('chrome-extension://'));
  await cdp.send('Runtime.evaluate', {
    contextId: id,
    expression: `for (const path of ${JSON.stringify(TEN)}) {
      history.pushState({}, '', path);
      chrome.runtime.onMessage.dispatch({ command: 'add-to-watchlist' });
    }`,
  });
  await sleep(500);
  assert.deepEqual(await tokens(), TEN.map((path) => Number(path.split('/').at(-1))));
});

test('2: the command opens and closes the panel, as do Esc and the close button', async () => {
  await togglePanel();
  assert.equal(await panelShown(), true);
  assert.equal(await focused(), 'QCM-WATCHLIST');
  await togglePanel();
  assert.equal(await panelShown(), false);
  assert.equal(await focused(), 'BODY');

  await togglePanel();
  await tap('Escape');
  assert.equal(await panelShown(), false);
  assert.equal(await focused(), 'BODY');

  await togglePanel();
  await uiClick('.close');
  assert.equal(await panelShown(), false);
  assert.equal(await focused(), 'BODY');
});

test('2: opening takes focus from the chart, so Esc works', async () => {
  await page.focus('#chart');
  await togglePanel();
  assert.equal(await focused(), 'QCM-WATCHLIST');
  await tap('Escape');
  assert.equal(await panelShown(), false);
});

test('3: the panel covers the watchlist column and leaves the chart usable', async () => {
  const rect = () => inUi((ui) => ui.querySelector('.panel').getBoundingClientRect().toJSON());
  const column = () => page.$eval('aside.container-left', (el) => el.getBoundingClientRect().toJSON());
  await togglePanel();
  await sleep(200); // slide in
  assert.deepEqual(await rect(), await column());
  await page.setViewport({ width: 1000, height: 500 });
  await sleep(100);
  assert.deepEqual(await rect(), await column());
  const atChart = await page.evaluate(() => document.elementFromPoint(600, 150).id);
  assert.equal(atChart, 'chart');
});

test('3: without the column the panel uses a default place', async () => {
  await page.$eval('aside.container-left', (el) => el.remove());
  await togglePanel();
  await sleep(200);
  const { left, top, width, bottom } = await inUi((ui) => ui.querySelector('.panel').getBoundingClientRect().toJSON());
  assert.deepEqual({ left, top, width }, { left: 0, top: 60, width: 400 });
  assert.equal(bottom, await page.evaluate(() => innerHeight));
});

test('3: the panel follows the theme, also while open', async () => {
  const background = () => inUi((ui) => getComputedStyle(ui.querySelector('.panel')).backgroundColor);
  await togglePanel();
  assert.equal(await background(), 'rgb(255, 255, 255)');
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await sleep(400);
  assert.equal(await background(), 'rgb(31, 31, 31)');
});

test('4: rows are in the order added and can be removed', async () => {
  await addCharts(chartPath('SYM103', 103), chartPath('SYM101', 101, 'BSE'), chartPath('SYM102', 102));
  await togglePanel();
  assert.equal(await title(), 'My Watchlist (3)');
  assert.deepEqual(await symbols(), ['SYM103', 'SYM101', 'SYM102']);
  assert.equal(await inUi((ui) => ui.querySelectorAll('.exchange')[1].textContent), 'BSE');
  assert.equal(await inUi((ui) => ui.querySelector('.remove').ariaLabel), 'Remove SYM103');

  await uiClick('li:nth-child(2) .remove');
  await sleep(100);
  assert.equal(await title(), 'My Watchlist (2)');
  assert.deepEqual(await tokens(), [103, 102]);
  assert.equal(await focused(), 'QCM-WATCHLIST');
  await tap('Escape'); // keys still work after the focused button went away
  assert.equal(await panelShown(), false);
});

test('4: the highlight follows the chart on screen', async () => {
  await seedThree();
  await goTo(chartPath('BBB', 2));
  await togglePanel();
  assert.deepEqual(await highlighted(), ['BBB']);
  await goTo(chartPath('CCC', 3));
  await sleep(400);
  assert.deepEqual(await highlighted(), ['CCC']);
  await goTo('/dashboard');
  await sleep(400);
  assert.deepEqual(await highlighted(), []);
});

test('4: encoded symbols display decoded and reopen with the raw path', async () => {
  const paths = [chartPath('M%26MFIN', 5, 'NSE'), chartPath('NIFTY%20AUTO', 6, 'INDICES')];
  await addCharts(...paths);
  await goTo('/dashboard');
  await togglePanel();
  assert.deepEqual(await symbols(), ['M&MFIN', 'NIFTY AUTO']);
  await uiClick(row(1));
  assert.equal(await pathname(), paths[0]);
  await uiClick(row(2));
  assert.equal(await pathname(), paths[1]);
  await assertRoutes(...paths);
});

test('5: clicking a row opens its chart without a page load and keeps the panel open', async () => {
  await seedThree();
  await page.evaluate(() => { window.sameDocument = true; });
  await togglePanel();
  await uiClick(row(2));
  await assertRoutes(chartPath('BBB', 2));
  assert.equal(await pathname(), chartPath('BBB', 2));
  assert.equal(await page.evaluate(() => window.sameDocument), true);
  assert.equal(await panelShown(), true);
  assert.deepEqual(await highlighted(), ['BBB']);
  assert.notEqual(await focused(), 'IFRAME'); // the loading chart did not keep focus

  await uiClick(row(2)); // already on screen
  await assertRoutes(chartPath('BBB', 2));
  await page.evaluate(() => history.back());
  await sleep(200);
  assert.equal(await pathname(), '/dashboard');
});

test('5: Up and Down move through the rows, wrapping, and open the chart', async () => {
  await seedThree();
  await togglePanel();
  await tap('ArrowUp'); // nothing on screen yet: starts from the end
  await assertRoutes(chartPath('CCC', 3));
  await tap('ArrowDown');
  await assertRoutes(chartPath('CCC', 3), chartPath('AAA', 1));
  await tap('ArrowUp');
  await assertRoutes(chartPath('CCC', 3), chartPath('AAA', 1), chartPath('CCC', 3));
});

test('5: a held arrow opens only the final row, on release', async () => {
  await seedThree();
  await togglePanel();
  for (const expected of ['AAA', 'BBB', 'CCC']) {
    await page.keyboard.down('ArrowDown');
    assert.deepEqual(await highlighted(), [expected]);
    await sleep(200);
  }
  await assertRoutes();
  await page.keyboard.up('ArrowDown');
  await assertRoutes(chartPath('CCC', 3));
});

test('5: quick taps open only the final chart', async () => {
  await seedThree();
  await togglePanel();
  await tap('ArrowDown', 'ArrowDown');
  await assertRoutes(chartPath('BBB', 2));
});

test('5: arrows keep working when the chart takes focus by itself', async () => {
  await seedThree();
  await togglePanel();
  await tap('ArrowDown');
  await assertRoutes(chartPath('AAA', 1));
  await page.focus('#chart'); // as on loading: within the guard, mouse elsewhere
  await sleep(200);
  await tap('ArrowDown');
  await assertRoutes(chartPath('AAA', 1), chartPath('BBB', 2));
});

test('5: Kite gets no keys from the open panel, and gets them again after it closes', async () => {
  await seedThree();
  await togglePanel();
  await tap('ArrowDown', 'ArrowDown', 'ArrowUp');
  await sleep(SETTLE_MS);
  await tap('Escape');
  assert.deepEqual((await mock()).keys, []);
  assert.equal(await selectedId(), 'row-101');
  assert.equal((await mock()).cCount, 0);

  await tap('ArrowDown');
  await sleep(SETTLE_MS);
  assert.equal(await selectedId(), 'row-102');
  assert.deepEqual((await mock()).opens, [102]);
});

test('5: an arrow held while the panel opens or closes is not left stuck in Kite', async () => {
  await seedThree();
  await page.keyboard.down('ArrowDown');
  await togglePanel();
  await page.keyboard.up('ArrowDown');
  assert.deepEqual((await mock()).keys, ['down ArrowDown', 'up ArrowDown']);
  await assertRoutes(); // and neither script opens anything

  await page.keyboard.down('ArrowDown');
  await togglePanel();
  await page.keyboard.up('ArrowDown');
  assert.deepEqual((await mock()).keys, ['down ArrowDown', 'up ArrowDown']);
  await assertRoutes();
});

test('5: editable fields keep their keys', async () => {
  await seedThree();
  await togglePanel();
  await page.focus('#search');
  await tap('ArrowDown', 'Escape');
  await assertRoutes();
  assert.equal(await panelShown(), true);
  assert.deepEqual((await mock()).keys, ['down ArrowDown', 'up ArrowDown', 'down Escape', 'up Escape']);
});

test('5: Enter and Space work on focused buttons and do not reach Kite', async () => {
  await seedThree();
  await togglePanel();
  await tap('Tab', 'Tab', 'Tab'); // close, AAA, remove AAA
  await page.evaluate(() => { window.mock.keys.length = 0; });
  await tap('Enter');
  await sleep(100);
  assert.deepEqual(await tokens(), [2, 3]);
  await tap('Tab', 'Tab'); // close, BBB
  await page.evaluate(() => { window.mock.keys.length = 0; });
  await tap('Space');
  await assertRoutes(chartPath('BBB', 2));
  assert.deepEqual((await mock()).keys, []);
});

test('6: Clear list asks once, inline', async () => {
  await seedThree();
  await togglePanel();
  const question = () => inUi((ui) => {
    const el = ui.querySelector('.question');
    return el.hidden ? null : el.textContent;
  });
  await uiClick('.clear');
  assert.equal(await question(), 'Clear all 3?');
  await uiClick('.no');
  assert.equal(await question(), null);
  assert.equal((await stored()).length, 3);

  await uiClick('.clear');
  await uiClick('.yes');
  await sleep(100);
  assert.deepEqual(await stored(), []);
  assert.equal(await title(), 'My Watchlist (0)');
});

test('7: an empty list says how to add', async () => {
  await togglePanel();
  const empty = await inUi((ui) => [ui.querySelector('.empty').textContent, ui.querySelector('footer').hidden]);
  assert.deepEqual(empty, ['Open a chart and press Alt+W to add it.', true]);
  await tap('ArrowDown'); // still not for Kite's hidden watchlist
  assert.equal(await selectedId(), 'row-101');
});

test('8: the list survives reloads and stays in sync across tabs', async () => {
  await addCharts(chartPath('SYM101', 101));
  await visit('/dashboard');
  await togglePanel();
  assert.deepEqual(await symbols(), ['SYM101']);

  const first = page;
  page = await newTab();
  await visit(chartPath('SYM102', 102));
  await addCurrent();
  assert.deepEqual(await symbols(first), ['SYM101', 'SYM102']);
  assert.equal(await title(first), 'My Watchlist (2)');
  await togglePanel();
  await uiClick('li:nth-child(1) .remove');
  await sleep(100);
  assert.deepEqual(await symbols(first), ['SYM102']);
  await page.close();
  page = first;
});

test('9: with Quick Chart Mode off, My Watchlist still works', async () => {
  await page.triggerExtensionAction(extension);
  await sleep(200);
  try {
    await addCharts(chartPath('SYM101', 101), chartPath('SYM102', 102));
    await togglePanel();
    await tap('ArrowDown');
    await assertRoutes(chartPath('SYM101', 101));
    assert.notEqual(await focused(), 'IFRAME');
    await uiClick(row(2));
    await assertRoutes(chartPath('SYM101', 101), chartPath('SYM102', 102));
  } finally {
    await page.triggerExtensionAction(extension);
    await sleep(200);
  }
});

test('the manifest declares both commands', async () => {
  const commands = await inWorker(() => chrome.commands.getAll());
  const shortcuts = Object.fromEntries(commands.map((c) => [c.name, !!c.description]));
  assert.equal(shortcuts['add-to-watchlist'], true);
  assert.equal(shortcuts['toggle-watchlist'], true);
});

// Focus moves to the page body, as after a click on blank page space.
async function clickBlank() {
  await page.mouse.click(900, 600);
  assert.equal(await focused(), 'BODY');
}

const KITE_SHORTCUTS = ['b', 's', 'Delete', 'Backspace', 'c', 'Enter', 'Space', 'Tab'];

for (const [where, focusThere] of [['in the panel', async () => {}], ['nowhere', clickBlank]]) {
  test(`keys: with focus ${where}, Kite gets none of its shortcuts`, async () => {
    await seedThree();
    await togglePanel();
    for (const key of KITE_SHORTCUTS) {
      await focusThere(); // Tab moves the focus
      await tap(key);
    }
    assert.deepEqual((await mock()).keys, []);
  });
}

test('keys: modifiers and browser shortcuts still reach the page', async () => {
  await togglePanel();
  for (const modifier of ['Control', 'Alt', 'Meta']) {
    await page.keyboard.down(modifier);
    await tap('b');
    await page.keyboard.up(modifier);
    assert.deepEqual((await mock()).keys, [`down ${modifier}`, 'down b', 'up b', `up ${modifier}`]);
    await page.evaluate(() => { window.mock.keys.length = 0; });
  }
  await tap('Shift');
  assert.deepEqual((await mock()).keys, ['down Shift', 'up Shift']);
});

test('keys: Shift+Arrow does nothing', async () => {
  await seedThree();
  await togglePanel();
  await page.keyboard.down('Shift');
  await tap('ArrowDown', 'ArrowUp');
  await page.keyboard.up('Shift');
  await assertRoutes();
  assert.deepEqual(await highlighted(), []);
  assert.deepEqual((await mock()).keys, ['down Shift', 'up Shift']);
});

test('keys: a focused control elsewhere in Kite keeps the whole keyboard', async () => {
  await seedThree();
  await page.evaluate(() => {
    document.body.insertAdjacentHTML('beforeend',
      '<p><input type="radio" name="order" id="buy" checked><input type="radio" name="order" id="sell"></p>');
  });
  await togglePanel();
  await page.focus('#buy');
  await tap('ArrowDown');
  assert.equal(await page.$eval('#sell', (el) => el.checked), true);
  await tap('Escape', 'b');
  await page.focus('#outside');
  await tap('ArrowUp', 'Escape');
  await assertRoutes();
  assert.equal(await panelShown(), true);
  assert.deepEqual((await mock()).keys, ['ArrowDown', 'Escape', 'b', 'ArrowUp', 'Escape']
    .flatMap((key) => [`down ${key}`, `up ${key}`]));
});

test('keys: a key already down when the panel opens is not left stuck in Kite', async () => {
  await seedThree();
  await page.keyboard.down('ArrowDown');
  await togglePanel();
  await page.keyboard.down('ArrowDown'); // auto-repeat, now the panel's
  await page.keyboard.up('ArrowDown');
  assert.deepEqual((await mock()).keys, ['down ArrowDown', 'up ArrowDown']);
  await assertRoutes(chartPath('AAA', 1));
});

test('layering: Kite windows and dialogs cover the panel, but not the toast', async () => {
  await togglePanel();
  await sleep(200);
  const top = await page.evaluate(() => {
    const dialog = Object.assign(document.createElement('div'), { id: 'dialog' });
    dialog.style.cssText = 'position: fixed; z-index: 13; left: 100px; top: 200px; width: 100px; height: 100px';
    document.body.append(dialog);
    return document.elementFromPoint(150, 250).id;
  });
  assert.equal(top, 'dialog');
  await addCurrent();
  assert.equal(await inUi((ui) => getComputedStyle(ui.querySelector('.toast')).zIndex), '2147483647');
});

const extPath = (symbol, token) => `/markets/ext/chart/web/tvc/NSE/${symbol}/${token}`;

test('popped-out chart: adding stores the normal path', async () => {
  await goTo(extPath('M%26MFIN', 5));
  await addCurrent();
  assert.deepEqual(await stored(), [
    { token: 5, symbol: 'M&MFIN', exchange: 'NSE', path: chartPath('M%26MFIN', 5) },
  ]);
});

test('popped-out chart: rows highlight and open in the popped-out form', async () => {
  await seedThree();
  await goTo(extPath('BBB', 2));
  await togglePanel();
  assert.deepEqual(await highlighted(), ['BBB']);
  await uiClick(row(2)); // already on screen
  await assertRoutes();
  await uiClick(row(3));
  await assertRoutes(extPath('CCC', 3));
  await tap('ArrowDown');
  await assertRoutes(extPath('CCC', 3), extPath('AAA', 1));
});
