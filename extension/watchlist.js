// My Watchlist: a personal list of securities, shown over Kite's watchlist column.
// Works whether or not Quick Chart Mode (content.js) is on.
(() => {
  const OPEN_DELAY_MS = 150;
  const SYNC_MS = 250;
  const TOAST_MS = 2500;
  // `ext/` marks a popped-out chart.
  const CHART_PATH = /^\/markets\/(?:ext\/)?chart\/web\/(?:tvc|ciq)\/([^/]+)\/([^/]+)\/(\d+)\/?$/;
  const STEPS = { ArrowUp: -1, ArrowDown: 1 };
  const MODIFIERS = ['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'CapsLock'];

  const CSS = `
    :host { all: initial !important; }
    .root {
      --bg: #fff; --text: #444; --muted: #9b9b9b; --line: #eee; --hover: #f9f9f9;
      --selected: #fff3ef; --accent: #ff5722;
      font: 13px/1.4 'Open Sans', 'Segoe UI', Helvetica, Arial, sans-serif; color: var(--text);
    }
    .root[data-theme="dark"] {
      --bg: #1f1f1f; --text: #ccc; --muted: #777; --line: #333; --hover: #272727; --selected: #33241f;
    }
    [hidden] { display: none !important; }
    button {
      font: inherit; color: inherit; background: none; border: 0; border-radius: 3px; cursor: pointer;
    }
    button:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }

    .panel {
      /* Above Kite's header (9), below its dialogs (13 and up) and order window (16). */
      position: fixed; z-index: 12; box-sizing: border-box; display: flex; flex-direction: column;
      background: var(--bg); border-right: 1px solid var(--line); box-shadow: 4px 0 12px rgb(0 0 0 / 12%);
      outline: none; animation: slide 150ms ease-out;
    }
    @keyframes slide { from { transform: translateX(-100%); } }
    header, footer { display: flex; align-items: center; gap: 8px; padding: 0 8px 0 16px; min-height: 46px; }
    header { border-bottom: 1px solid var(--line); }
    footer { border-top: 1px solid var(--line); }
    h2 { flex: 1; margin: 0; font-size: 14px; font-weight: 600; }
    .close, .remove { width: 30px; height: 30px; flex: none; font-size: 18px; color: var(--muted); }
    .close:hover, .remove:hover { color: var(--accent); background: var(--hover); }

    ul { flex: 1; overflow-y: auto; margin: 0; padding: 0; list-style: none; }
    li { display: flex; align-items: center; padding-right: 8px; border-bottom: 1px solid var(--line); }
    li:hover { background: var(--hover); }
    li.selected { background: var(--selected); box-shadow: inset 3px 0 var(--accent); }
    .open {
      flex: 1; min-width: 0; display: flex; align-items: baseline; gap: 8px;
      padding: 12px 8px 12px 16px; text-align: left;
    }
    .symbol { flex: 1; overflow-wrap: anywhere; }
    .exchange { font-size: 10px; color: var(--muted); }
    .empty { flex: 1; margin: 0; padding: 48px 32px; text-align: center; color: var(--muted); }

    .question { flex: 1; }
    footer button { padding: 5px 10px; }
    .clear { margin-left: -10px; color: var(--muted); }
    .clear:hover { color: var(--accent); }
    .yes { color: #fff; background: var(--accent); }
    .no { border: 1px solid var(--line); }

    .toast {
      position: fixed; z-index: 2147483647; left: 50%; bottom: 32px; transform: translateX(-50%);
      width: max-content; max-width: 90vw; padding: 10px 16px; border-radius: 3px;
      background: var(--bg); border: 1px solid var(--line); border-left: 3px solid var(--accent);
      box-shadow: 0 4px 16px rgb(0 0 0 / 18%); pointer-events: none;
    }
    .toast:empty { display: none; }

    @media (prefers-reduced-motion: reduce) { .panel { animation: none; } }
  `;

  let items = [];
  let ui; // built on first use
  let syncTimer;
  let toastTimer;
  let confirming = false;
  let queue = Promise.resolve();

  // Up/Down burst: the row moved to while keys are held, opened after the last one is released.
  const held = new Set();
  let cursor;
  let openTimer;
  const swallowed = new Set(); // codes whose keydown Kite did not get, so neither gets the keyup

  const isOpen = () => !!ui && !ui.panel.hidden;
  globalThis.watchlistPanel = { isOpen }; // content.js leaves the arrows alone while this is true

  const tokenOnScreen = () => Number(location.pathname.match(CHART_PATH)?.[3]);

  const decode = (text) => {
    try {
      return decodeURIComponent(text);
    } catch {
      return text;
    }
  };

  function el(tag, props = {}, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  function build() {
    if (ui) return ui;
    const button = (className, text, onclick) => el('button', { type: 'button', className, textContent: text, onclick });

    const title = el('h2');
    const close = button('close', '×', closePanel);
    close.ariaLabel = 'Close My Watchlist';
    const list = el('ul');
    const empty = el('p', { className: 'empty', textContent: 'Open a chart and press Alt+W to add it.' });
    const clear = button('clear', 'Clear list', () => askToClear(true));
    const question = el('span', { className: 'question' });
    const yes = button('yes', 'Clear', () => {
      update(() => []);
      askToClear(false);
    });
    const no = button('no', 'Cancel', () => askToClear(false));
    const footer = el('footer', {}, clear, question, yes, no);
    const panel = el('section', { className: 'panel', tabIndex: -1, hidden: true, ariaLabel: 'My Watchlist' },
      el('header', {}, title, close), list, empty, footer);
    const toast = el('div', { className: 'toast', role: 'status' });
    const root = el('div', { className: 'root' }, panel, toast);

    const host = el('qcm-watchlist');
    host.attachShadow({ mode: 'open' }).append(el('style', { textContent: CSS }), root);
    document.documentElement.append(host);

    ui = { host, root, panel, title, list, empty, footer, clear, question, yes, no, toast };
    return ui;
  }

  function syncTheme() {
    ui.root.dataset.theme = document.documentElement.dataset.theme ?? '';
  }

  function showToast(text) {
    build();
    syncTheme();
    ui.toast.textContent = text;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { ui.toast.textContent = ''; }, TOAST_MS);
  }

  function render() {
    const focused = ui.host.shadowRoot.activeElement;
    cursor = undefined;
    ui.title.textContent = `My Watchlist (${items.length})`;
    ui.list.replaceChildren(...items.map((item) => {
      const open = el('button', { type: 'button', className: 'open', onclick: () => openRow(item) },
        el('span', { className: 'symbol', textContent: item.symbol }),
        el('span', { className: 'exchange', textContent: item.exchange }));
      const remove = el('button', {
        type: 'button',
        className: 'remove',
        textContent: '×',
        ariaLabel: `Remove ${item.symbol}`,
        onclick: () => update((list) => list.filter((other) => other.token !== item.token)),
      });
      return el('li', {}, open, remove);
    }));
    ui.list.hidden = !items.length;
    ui.empty.hidden = !!items.length;
    ui.footer.hidden = !items.length;
    askToClear(confirming && items.length > 0);
    highlight();
    // The focused button may be gone or hidden now.
    if (focused && !ui.host.shadowRoot.activeElement) ui.panel.focus();
  }

  function askToClear(value) {
    const hadFocus = ui.footer.contains(ui.host.shadowRoot.activeElement);
    confirming = value;
    ui.clear.hidden = value;
    ui.question.hidden = ui.yes.hidden = ui.no.hidden = !value;
    ui.question.textContent = `Clear all ${items.length}?`;
    if (hadFocus) (value ? ui.no : ui.clear).focus();
  }

  // Marks the row being moved to, or else the row of the chart on screen.
  function highlight() {
    const token = tokenOnScreen();
    [...ui.list.children].forEach((row, i) => {
      const selected = cursor === undefined ? items[i].token === token : i === cursor;
      row.classList.toggle('selected', selected);
      row.firstChild.ariaCurrent = selected ? 'true' : null;
    });
  }

  function position() {
    const rect = document.querySelector('aside.container-left')?.getBoundingClientRect();
    const { left, top, width, height } = rect?.width
      ? rect
      : { left: 0, top: 60, width: 400, height: window.innerHeight - 60 };
    Object.assign(ui.panel.style, { left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
  }

  // Kite changes the address and theme without telling content scripts.
  function sync() {
    syncTheme();
    highlight();
  }

  function openPanel() {
    build();
    confirming = false;
    ui.panel.hidden = false;
    position();
    syncTheme();
    render();
    window.focus(); // the chart iframe may have focus
    ui.panel.focus({ preventScroll: true });
    ui.list.querySelector('.selected')?.scrollIntoView({ block: 'nearest' });
    syncTimer = setInterval(sync, SYNC_MS);
    window.addEventListener('resize', position);
  }

  function closePanel() {
    resetBurst();
    clearInterval(syncTimer);
    window.removeEventListener('resize', position);
    // Back to the page body, so that Kite's watchlist keys work again.
    ui.host.shadowRoot.activeElement?.blur();
    if (document.activeElement?.tagName === 'IFRAME') document.activeElement.blur();
    window.focus();
    ui.panel.hidden = true;
  }

  function openChart(item) {
    if (item.token === tokenOnScreen()) return;
    const popped = location.pathname.startsWith('/markets/ext/');
    // Kite's router follows this without reloading the page.
    history.pushState(history.state, '', popped ? item.path.replace('/markets/', '/markets/ext/') : item.path);
    window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    globalThis.quickChart.guardFocus();
  }

  function openRow(item) {
    resetBurst();
    openChart(item);
    highlight();
  }

  function resetBurst() {
    clearTimeout(openTimer);
    held.clear();
    cursor = undefined;
  }

  function move(key) {
    const count = items.length;
    if (!count) return;
    clearTimeout(openTimer);
    held.add(key);
    const from = cursor ?? items.findIndex((item) => item.token === tokenOnScreen());
    cursor = from < 0 ? (STEPS[key] > 0 ? 0 : count - 1) : (from + STEPS[key] + count) % count;
    highlight();
    ui.list.children[cursor].firstChild.focus(); // also scrolls it into view
  }

  function openAtCursor() {
    const item = items[cursor];
    cursor = undefined;
    if (item) openChart(item);
    highlight();
  }

  // The keyboard is the panel's while it is open and focus is in it or nowhere, not on a Kite control.
  const ownsKeys = () =>
    isOpen() && [ui.host, document.body, document.documentElement, null].includes(document.activeElement);

  // Capture phase on window: these run before Kite's listeners.
  function onKeyDown(e) {
    const mine = e.isTrusted && !e.ctrlKey && !e.altKey && !e.metaKey && !MODIFIERS.includes(e.key) && ownsKeys();
    // Kite gets the keyup of any key whose keydown it got, or it would think the key is still held.
    if (!mine) return void swallowed.delete(e.code);
    if (!e.repeat) swallowed.add(e.code);
    e.stopImmediatePropagation();
    // Other keys keep their default action: Tab moves on, Enter and Space press buttons.
    if (e.key !== 'Escape' && !(e.key in STEPS)) return;
    e.preventDefault();
    if (e.key === 'Escape') closePanel();
    else if (!e.shiftKey) move(e.key);
  }

  function onKeyUp(e) {
    if (swallowed.delete(e.code)) e.stopImmediatePropagation();
    if (!held.delete(e.key) || held.size) return;
    clearTimeout(openTimer);
    openTimer = setTimeout(openAtCursor, OPEN_DELAY_MS);
  }

  // One read-modify-write at a time, so that quick presses lose nothing.
  function update(change) {
    const done = queue.then(async () => {
      const { watchlist } = await chrome.storage.local.get({ watchlist: [] });
      const next = change(watchlist);
      if (next !== watchlist) await chrome.storage.local.set({ watchlist: next });
    });
    queue = done.catch(() => {});
    return done;
  }

  async function add() {
    const match = location.pathname.match(CHART_PATH);
    if (!match) return showToast('Open a chart first');
    const [, segment, symbol, token] = match;
    const path = location.pathname.replace('/markets/ext/', '/markets/');
    const item = { token: Number(token), symbol: decode(symbol), exchange: decode(segment), path };
    let listed;
    await update((list) => {
      listed = list.some((other) => other.token === item.token);
      return listed ? list : [...list, item];
    });
    showToast(listed ? `${item.symbol} is already in your list` : `${item.symbol} added. Alt+Q opens your list.`);
  }

  function setItems(value) {
    items = value;
    if (isOpen()) render();
  }

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('blur', () => {
    if (globalThis.quickChart.chartStoleFocus()) return;
    resetBurst();
    if (isOpen()) highlight();
  });
  // Early, so that the toast's live region exists before its first message.
  document.addEventListener('DOMContentLoaded', build);

  chrome.runtime.onMessage.addListener(({ command }) => {
    if (command === 'add-to-watchlist') add();
    if (command === 'toggle-watchlist') (isOpen() ? closePanel : openPanel)();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.watchlist) setItems(changes.watchlist.newValue ?? []);
  });
  chrome.storage.local.get({ watchlist: [] }).then((stored) => setItems(stored.watchlist));
})();
