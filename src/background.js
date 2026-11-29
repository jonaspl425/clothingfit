// Fit Check: runs the checker on the current tab only when you click the button.

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab || tab.id == null) return;
  try {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ['src/sizechart.js', 'src/content.js'],
    });
  } catch (err) {
    // Chrome blocks extensions on its own pages (chrome://, the Web Store).
    console.warn('[Fit Check] Could not run on this page:', err && err.message);
  }
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'fitCheck:openOptions') chrome.runtime.openOptionsPage();
});

// Open the measurements page the first time the extension is installed.
chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') chrome.runtime.openOptionsPage();
});
