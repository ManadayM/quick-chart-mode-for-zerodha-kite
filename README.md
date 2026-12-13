# Quick Chart Mode for Zerodha Kite

Quick Chart Mode is a small Chrome extension for the Kite watchlist. Normally you press `c` on a
row to open its chart. With this extension, moving the selection with the Up and Down arrow keys
also opens the chart of the row you land on, so you can scan a list quickly without pressing `c`
on every row.

It also includes **My Watchlist**, a personal list you build while you scan. Press **Alt+W** on an
open chart to save that security, and **Alt+Q** to review your saved list.

> This is an unofficial tool. It is not made by, endorsed by, or affiliated with Zerodha.

## What it does

- In the Kite watchlist, press **Up** or **Down** to select the next or previous security.
- Its chart opens automatically.
- Quick taps open only the chart you stop on, so you are not flooded with charts while you move.
- Quick Chart Mode only ever sends the `c` key that Kite already uses. It never places orders.
- **My Watchlist** saves securities from the charts you open and opens their charts from the list.
  It does not change your Kite watchlist or your Kite account.

## Install it (unpacked)

1. [Download the ZIP](https://github.com/ManadayM/quick-chart-mode-for-zerodha-kite/archive/refs/heads/main.zip)
   and unzip it somewhere permanent (Chrome loads the extension from that folder), or clone this repo.
2. Open Chrome and go to `chrome://extensions`.
3. Turn on **Developer mode** (switch in the top-right corner).
4. Click **Load unpacked** and select the `extension/` folder inside this project.
5. Reload any Kite tab that was already open, so the extension starts working on it.

## Using it

1. Open the watchlist in Kite and click a row to select it.
2. Press **Up** or **Down** to move the selection. The chart of the selected row opens.
3. To skip ahead, hold **Up** or **Down**. Nothing opens while the key is held. When you let go,
   the chart of the row you stopped on opens.

## My Watchlist

- **Alt+W** adds the security whose chart is open. A short message confirms it. If it is already
  in the list, the list does not change. If no chart is open, you are asked to open one first.
- **Alt+Q** opens the list over Kite's own watchlist column, and the chart stays visible. Press
  Alt+Q again, or **Esc**, to close it.
- My Watchlist also works in a chart opened in its own tab.
- Click a row, or press **Up** and **Down**, to review the list. Each move opens that row's chart
  and the list stays open. Up and Down wrap from the last row to the first. While the list is open,
  Up and Down move through it, not through Kite's watchlist.
- The row for the chart on screen is highlighted, and it follows the chart as it changes.
- Click the **x** on a row to remove that security.
- **Clear list** removes every row. It asks once, inline, before it clears.

## Turn it on and off

Click the extension's icon in the Chrome toolbar to switch Quick Chart Mode off. When it is off,
the icon shows an **OFF** badge and the arrow keys behave as they normally do in Kite. Click the
icon again to switch it back on. The setting is remembered across browser restarts.

The toolbar switch affects only Quick Chart Mode, which opens charts with the arrow keys in Kite's
own watchlist. My Watchlist always works, whatever the switch shows.

## Troubleshooting

- **The arrow keys stopped opening charts.** Check the toolbar icon. If it shows **OFF**, click it
  to turn the extension back on.
- **I clicked inside the chart and now the arrow keys do nothing.** Once you click inside the
  chart, the arrow keys go to the chart, not to the watchlist. Click a row in the watchlist to
  return the keys to the list. With My Watchlist open, click the list to return the Up and Down
  keys to it. Alt+W and Alt+Q are designed to work even while the chart has focus.
- **Nothing happens after I select a group heading.** Select a security row instead. Group headings
  are not securities and have no chart.
- **Alt+W or Alt+Q does nothing.** Open `chrome://extensions/shortcuts` to check or change the
  keys for Quick Chart Mode. Another extension may already use the same keys, so change one of
  them there. Then reload the Kite tab.
- **I reloaded the extension and it stopped working on an open Kite tab.** Reload that Kite tab.

## Update

1. Download the ZIP again and unzip it to the same folder, or run `git pull` in your clone.
2. Open `chrome://extensions` and click the reload icon on Quick Chart Mode.
3. Reload every open Kite tab.

## Privacy

- The extension makes no network requests of its own.
- It collects no personal data and sends nothing anywhere.
- It stores two things, both in your own Chrome profile: the on/off setting, and your My Watchlist
  (the symbols you saved, with their exchange and chart address).
- The list is stored only in this Chrome profile. It is not sent to Zerodha or to any other service.
- Removing the extension deletes the list.
- It never places, changes, or cancels orders.

## Development

Requirements: Node.js and npm, plus a Chromium browser for the tests.

```sh
npm install   # install the test tools
npm test      # run the automated tests
```

The tests load the unpacked extension in a real Chromium browser and run it against a mock Kite
page, so no Zerodha login is needed.

How it works, and why, is described in [docs/PLAN.md](docs/PLAN.md). My Watchlist is described in
[docs/WATCHLIST-PLAN.md](docs/WATCHLIST-PLAN.md). Bug reports and pull requests
are welcome. Please include the steps you took and your chart type (TradingView or ChartIQ).

## License

[MIT](LICENSE)
