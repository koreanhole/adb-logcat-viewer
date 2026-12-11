chrome.action.onClicked.addListener(async () => {
  const viewerUrl = chrome.runtime.getURL('viewer.html');
  const existingTabs = await chrome.tabs.query({ url: viewerUrl });

  if (existingTabs.length > 0 && existingTabs[0].id !== undefined) {
    const tab = existingTabs[0];
    await chrome.tabs.update(tab.id!, { active: true });
    if (tab.windowId !== undefined) {
      await chrome.windows.update(tab.windowId, { focused: true });
    }
    return;
  }

  await chrome.tabs.create({ url: viewerUrl });
});
