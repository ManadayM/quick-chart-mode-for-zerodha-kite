# Quick Chart Mode for Zerodha Kite: plan

## Goal
In the Kite watchlist, pressing Up/Down should also open the chart of the newly selected
security, so a trader can scan a list without pressing `c` on every row.

## How Kite behaves (read from its public JS bundles, 2026-12-13)
- A global key manager listens for `keydown`/`keyup` on `window` (bubble phase), reads
  `event.keyCode`, and keeps a list of the keys currently held. A shortcut fires only when the
  held set matches exactly. `c` (67) sent while an arrow (38/40) is held is therefore ignored.
- It ignores shortcuts when `event.target` is INPUT/TEXTAREA/SELECT. Watchlist shortcuts also
  need `document.activeElement` to be body or inside the watchlist.
- Arrow keys move the selection and wrap around. The selected row is
  `.item-wrapper.selected[data-id]`; its child `.item` has class `item-token-<token>`.
  The DOM updates asynchronously (Vue nextTick).
- A group header can be selected with no item selected. `c` then throws inside Kite.
- Chart URLs: `/markets/chart/web/{tvc|ciq}/<segment>/<symbol>/<token>`.
- The chart is an iframe. While it has focus, the Kite page receives no key events.

## Design (Manifest V3, no build step, no dependencies)
`extension/manifest.json`
- name "Quick Chart Mode for Zerodha Kite", version 1.0.0, permissions: `storage` only.
- content script `content.js` on `https://kite.zerodha.com/*`, `run_at: document_start`, top frame only.
- `action` without a popup, background service worker `background.js`, icons 16/32/48/128.

`extension/content.js`
1. Only react to `isTrusted` ArrowUp/ArrowDown without Ctrl/Alt/Meta/Shift, when enabled, and
   when the target is not editable. Listen on `window` in the capture phase.
2. On keydown: cancel any pending open, mark that arrow as held, and if this starts a new burst,
   remember the currently selected `data-id` (may be null).
3. On keyup: release it. When no arrow is held, schedule an open 150 ms later (a burst of quick
   taps opens only the last chart).
4. On open: find the selected row. Do nothing if there is none, if its `data-id` equals the one
   remembered at the start of the burst, or if the URL is already that token's chart. Always end the burst.
   Otherwise dispatch on `document.body` a `c` keydown then keyup (bubbles, cancelable, key "c",
   code "KeyC", keyCode/which 67).
5. On window blur: forget held arrows and cancel the pending open, unless the focus guard (6) is
   about to take focus back from the chart.
6. Focus guard: for 3 s after an open, if focus moves to an iframe the mouse is not hovering,
   blur it so arrows keep working. If the mouse is over the chart, leave it: the user clicked.
7. Enabled flag: `chrome.storage.local` key `enabled`, default true, live via `storage.onChanged`.

`extension/background.js`
- Toolbar icon click toggles `enabled`; badge shows "OFF" when disabled, empty when enabled;
  title reflects the state. Restore the badge on install and startup.

## Privacy
No network requests, no data collection, never places orders: the only key it ever sends is `c`.

## Testing
`test/` holds an automated test that loads the unpacked extension in real Chromium, serves a mock
Kite page at `https://kite.zerodha.com` by request interception (no login), and covers each rule above.

Also checked by hand (2026-12-13), outside the repo: the extension with Kite's own key manager and
TradingView build, using made-up prices. Three charts opened in sequence and the chart never took
focus by itself, so the focus guard is only a precaution. Later confirmed working on a logged-in
Kite session. Not checked: ChartIQ.
