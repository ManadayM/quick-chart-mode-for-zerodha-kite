const NAME = 'Quick Chart Mode for Zerodha Kite';

const isEnabled = async () => (await chrome.storage.local.get({ enabled: true })).enabled;

async function render(enabled) {
  await chrome.action.setBadgeText({ text: enabled ? '' : 'OFF' });
  await chrome.action.setTitle({ title: `${NAME}: ${enabled ? 'on' : 'off'} (click to toggle)` });
}

const restore = async () => render(await isEnabled());

chrome.action.onClicked.addListener(async () => {
  const enabled = !(await isEnabled());
  await chrome.storage.local.set({ enabled });
  await render(enabled);
});

chrome.runtime.onInstalled.addListener(restore);
chrome.runtime.onStartup.addListener(restore);
