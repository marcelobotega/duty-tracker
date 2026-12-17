(() => {
  if (window.__dutyTrackerAdfBridgeInstalled) return;
  window.__dutyTrackerAdfBridgeInstalled = true;

  function isAdfSynced() {
    try {
      const page = window.AdfPage && window.AdfPage.PAGE;
      if (!page) return true;
      if (typeof page.isSynchronizedWithServer === 'function') {
        return Boolean(page.isSynchronizedWithServer());
      }
      return true;
    } catch {
      return true;
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== window) return;
    const data = event.data;
    if (!data || data.source !== 'duty-tracker-ext') return;

    if (data.type === 'CHECK_ADF_SYNC') {
      window.postMessage(
        {
          source: 'duty-tracker-adf',
          id: data.id,
          synced: isAdfSynced(),
        },
        window.location.origin
      );
    }
  });
})();
