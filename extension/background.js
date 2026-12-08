const PORTALS = ['https://portal-thyleads.com', 'https://origin.portal-thyleads.com', 'https://harvin.ai', 'https://www.harvin.ai'];
const trusted = (origin) => PORTALS.includes(origin) || /^http:\/\/localhost(:\d+)?$/.test(origin || '');

const setup = () => {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false }).catch(() => undefined);
  chrome.sidePanel.setOptions({ enabled: false }).catch(() => undefined);
};
chrome.runtime.onInstalled.addListener(setup);
chrome.runtime.onStartup.addListener(setup);
setup();

chrome.action.onClicked.addListener((tab) => {
  if (tab.id == null) return;
  chrome.sidePanel.setOptions({ tabId: tab.id, path: 'panel.html', enabled: true });
  chrome.sidePanel.open({ tabId: tab.id }).catch(() => undefined);
});

chrome.runtime.onMessageExternal.addListener((msg, sender, reply) => {
  const origin = sender.origin || (sender.url ? new URL(sender.url).origin : '');
  if (!trusted(origin) || !msg || msg.type !== 'harvin-connect' || typeof msg.token !== 'string' || !/^[A-Za-z0-9_-]{20,200}$/.test(msg.token)) {
    reply({ ok: false });
    return false;
  }
  const api = typeof msg.api === 'string' && msg.api.startsWith(origin) ? msg.api.replace(/\/+$/, '') : origin;
  const session = { token: msg.token, email: String(msg.email || ''), name: String(msg.name || ''), api, reveals: false };
  chrome.storage.local.set({ session }).then(() => {
    reply({ ok: true });
    const tabId = sender.tab && sender.tab.id;
    if (tabId != null) setTimeout(() => chrome.tabs.remove(tabId).catch(() => undefined), 1500);
  });
  return true;
});

chrome.runtime.onUpdateAvailable.addListener(async () => {
  const open = await chrome.runtime.getContexts({ contextTypes: ['SIDE_PANEL'] }).catch(() => []);
  if (!open.length) chrome.runtime.reload();
});
