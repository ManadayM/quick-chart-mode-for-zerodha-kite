# My Watchlist: plan

## Goal
While scanning charts in Kite, press **Alt+W** to save the security on screen to a personal list,
then press **Alt+Q** to open that list over Kite's own watchlist and review it. The list belongs to
the extension; the Kite account is never changed.

## Behaviour
1. **Alt+W** adds the security whose chart is open (from the page address).
   - New: toast "HEROMOTOCO added. Alt+Q opens your list."
   - Already listed (same token): list unchanged, toast "HEROMOTOCO is already in your list".
   - No chart open: toast "Open a chart first".
2. **Alt+Q** opens or closes the panel. **Esc** and a close button also close it.
3. The panel slides in from the left and covers Kite's watchlist column. The chart stays visible and usable.
4. Rows are in the order added: symbol, exchange, and a remove (x) button. Header: "My Watchlist (n)".
   The row of the chart on screen is highlighted, including when the chart changes while the panel is open.
5. Clicking a row opens its chart and leaves the panel open. With the panel open, **Up/Down** move through the rows
   (wrapping) and open the chart, with the same timing as Quick Chart Mode: nothing while held, then
   the final row 150 ms after release. Kite's hidden watchlist must not move.
6. **Clear list** asks once inline ("Clear all 12?" with Clear and Cancel). No browser dialogs.
7. Empty list: "Open a chart and press Alt+W to add it."
8. The list survives reloads and restarts and stays in sync across open Kite tabs.
9. The toolbar ON/OFF switch controls Quick Chart Mode only. My Watchlist always works.

## Facts about Kite (verified against its public code, 2026-12-13)
- Chart path: `/markets/chart/web/{tvc|ciq}/<segment>/<symbol>/<token>`. Segment and symbol are
  URL-encoded (`M%26MFIN`, `NIFTY%20AUTO`). Store the raw path and decode only for display.
- Opening a chart without a page reload, proven with Kite's real Vue and router from an isolated world:
  `history.pushState(history.state, '', path)` then
  `window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }))`.
  The existing chart is reused and Back works.
- Page scripts change the address with `pushState`, which fires no event in a content script, so poll
  `location.pathname` (about every 250 ms) only while the panel is open.
- Kite's watchlist column is `aside.container-left` (position fixed). Match its bounding rect when
  opening and on window resize. If it is missing, use left 0, top 60px, width 400px, full height below.
- Dark theme is `data-theme="dark"` on `<html>`, and can change while the panel is open.
- Kite listens for keys on `window` in the bubble phase and tracks held keys.
- The chart is an iframe. While it has focus, page key listeners receive nothing, but
  `chrome.commands` shortcuts still work. Hence both shortcuts must be commands.

## Design
- `manifest.json`: version 1.1.0; `commands` `add-to-watchlist` (Alt+W) and `toggle-watchlist` (Alt+Q),
  each with a clear description; add `watchlist.js` as a second content script. No new permissions.
- `background.js`: on a command, send `{ command }` to the given tab; ignore tabs with no receiver.
- `watchlist.js`: storage, toast and panel. UI in one shadow root attached to `document.documentElement`,
  so neither side's CSS leaks. Build rows with `textContent`, never `innerHTML`.
- Storage: `chrome.storage.local` key `watchlist`: `[{ token, symbol, exchange, path }]`.
  Read-modify-write must be serialised within a tab so rapid Alt+W presses lose nothing.
- Keys while the panel is open: handle Esc/Up/Down on `window` in the capture phase and stop them reaching
  Kite, on keydown and keyup. Editable fields in Kite keep their keys. Quick Chart Mode's `content.js`
  must not also react to those arrows. Keep the two scripts' interaction minimal and explicit.
- Opening the panel moves focus to it, so Esc works straight after clicking inside the chart.
  Closing returns focus to the page body so Kite's watchlist keys work again.
- Accessibility: real buttons with labels, visible focus, toast as `role="status"`, respects
  `prefers-reduced-motion`. Enter/Space on a focused button must work and not reach Kite.
- Look: match Kite (Open Sans stack, white or dark #1f1f1f-style background, thin row borders,
  orange #ff5722 accent used sparingly).

## Not in this version
Live prices, several lists, notes, stars on Kite rows, TradingView export.
