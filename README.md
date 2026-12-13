# Quick Chart Mode for Zerodha Kite

Quick Chart Mode is a small Chrome extension for the Kite watchlist. Normally you press `c` on a
row to open its chart. With this extension, moving the selection with the Up and Down arrow keys
also opens the chart of the row you land on, so you can scan a list quickly without pressing `c`
on every row.

> This is an unofficial tool. It is not made by, endorsed by, or affiliated with Zerodha.

## What it does

- In the Kite watchlist, press **Up** or **Down** to select the next or previous security.
- Its chart opens automatically.
- Quick taps open only the chart you stop on, so you are not flooded with charts while you move.
- It only ever sends the `c` key that Kite already uses. It never places orders.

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

## Turn it on and off

Click the extension's icon in the Chrome toolbar to switch it off. When it is off, the icon shows
an **OFF** badge and the arrow keys behave as they normally do in Kite. Click the icon again to
switch it back on. The setting is remembered across browser restarts.

## Troubleshooting

- **The arrow keys stopped opening charts.** Check the toolbar icon. If it shows **OFF**, click it
  to turn the extension back on.
- **I clicked inside the chart and now the arrow keys do nothing.** Once you click inside the
  chart, the arrow keys go to the chart, not to the watchlist. Click a row in the watchlist to
  return the keys to the list.
- **Nothing happens after I select a group heading.** Select a security row instead. Group headings
  are not securities and have no chart.
- **I reloaded the extension and it stopped working on an open Kite tab.** Reload that Kite tab.

## Privacy

- The extension makes no network requests of its own.
- It collects no personal data and sends nothing anywhere.
- Its only stored data is the on/off setting, kept in your own Chrome profile.
- It never places, changes, or cancels orders.

## Development

Requirements: Node.js and npm, plus a Chromium browser for the tests.

```sh
npm install   # install the test tools
npm test      # run the automated tests
```

The tests load the unpacked extension in a real Chromium browser and run it against a mock Kite
page, so no Zerodha login is needed.

How it works, and why, is described in [docs/PLAN.md](docs/PLAN.md). Bug reports and pull requests
are welcome. Please include the steps you took and your chart type (TradingView or ChartIQ).

## License

[MIT](LICENSE)
