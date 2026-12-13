// Up/Down in the Kite watchlist also opens the selected security's chart, by sending Kite's own `c` shortcut.
(() => {
  const OPEN_DELAY_MS = 150;
  const GUARD_MS = 3000;
  const GUARD_POLL_MS = 50;
  const ARROWS = ['ArrowUp', 'ArrowDown'];

  let enabled = false; // until storage has been read
  const held = new Set();
  let startId; // data-id selected when the burst began; undefined when there is no burst
  let openTimer;
  let guardUntil = 0;

  // While watchlist.js has its panel open, the arrows are its alone.
  const panelOpen = () => globalThis.watchlistPanel?.isOpen();

  const selectedRow = () => document.querySelector('.item-wrapper.selected[data-id]');

  // A chart iframe that took focus by itself. If the mouse is over it, the user clicked into it.
  const chartStoleFocus = () => {
    const el = document.activeElement;
    return Date.now() < guardUntil && el?.tagName === 'IFRAME' && !el.matches(':hover');
  };

  const isEditable = (el) =>
    el instanceof Element && (el.isContentEditable || el.matches('input, textarea, select'));

  function reset() {
    clearTimeout(openTimer);
    held.clear();
    startId = undefined;
  }

  function setEnabled(value) {
    enabled = value;
    if (!enabled) {
      reset();
      guardUntil = 0;
    }
  }

  function onKeyDown(e) {
    if (!enabled || panelOpen() || !e.isTrusted || !ARROWS.includes(e.key)) return;
    if (e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || isEditable(e.target)) return;
    clearTimeout(openTimer);
    held.add(e.key);
    // Capture phase: this runs before Kite moves the selection.
    if (startId === undefined) startId = selectedRow()?.dataset.id ?? null;
  }

  function onKeyUp(e) {
    if (!e.isTrusted || !held.delete(e.key) || held.size) return;
    clearTimeout(openTimer);
    openTimer = setTimeout(open, OPEN_DELAY_MS);
  }

  function open() {
    const previousId = startId;
    startId = undefined;
    if (panelOpen()) return;

    const row = selectedRow();
    if (!row || row.dataset.id === previousId) return;
    const token = row.querySelector('.item')?.className.match(/\bitem-token-(\d+)\b/)?.[1];
    const chartPath = new RegExp(`^/markets/chart/web/(tvc|ciq)/.+/${token}/?$`);
    if (token && chartPath.test(location.pathname)) return;

    const c = { key: 'c', code: 'KeyC', keyCode: 67, which: 67, bubbles: true, cancelable: true };
    document.body.dispatchEvent(new KeyboardEvent('keydown', c));
    document.body.dispatchEvent(new KeyboardEvent('keyup', c));
    guardFocus();
  }

  // The chart iframe may take focus as it loads, which would stop arrow keys reaching Kite.
  function guardFocus() {
    const running = Date.now() < guardUntil;
    guardUntil = Date.now() + GUARD_MS;
    if (running) return;
    const timer = setInterval(() => {
      if (chartStoleFocus()) {
        document.activeElement.blur();
        window.focus();
      }
      if (Date.now() >= guardUntil) clearInterval(timer);
    }, GUARD_POLL_MS);
  }

  globalThis.quickChart = { chartStoleFocus, guardFocus }; // watchlist.js opens charts too

  window.addEventListener('keydown', onKeyDown, true);
  window.addEventListener('keyup', onKeyUp, true);
  // Non-capture: only the window's own blur. Focus the guard will take back does not count.
  window.addEventListener('blur', () => { if (!chartStoleFocus()) reset(); });

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.enabled) setEnabled(changes.enabled.newValue !== false);
  });
  chrome.storage.local.get({ enabled: true }).then((stored) => setEnabled(stored.enabled));
})();
