(() => {
  if (window.__dutyTrackerAdfBridgeInstalled) return;
  window.__dutyTrackerAdfBridgeInstalled = true;

  function adfPage() {
    try {
      return (window.AdfPage && window.AdfPage.PAGE) || null;
    } catch {
      return null;
    }
  }

  // Fail closed: without a real boolean verdict the answer is "not synced, unavailable", never
  // "synced". A method that answers something truthy but not a boolean is not a verdict.
  function isAdfSynced(page) {
    try {
      if (typeof page.isSynchronizedWithServer !== 'function') {
        return null;
      }

      const verdict = page.isSynchronizedWithServer();

      return typeof verdict === 'boolean' ? verdict : null;
    } catch {
      return null;
    }
  }

  window.addEventListener('message', (event) => {
    // Only a message this window posted to itself, at this origin, asking for a sync check.
    if (event.source !== window) return;
    if (event.origin !== window.location.origin) return;

    const data = event.data;
    if (!data || data.source !== 'duty-tracker-ext') return;
    if (data.type !== 'CHECK_ADF_SYNC') return;
    if (data.id === undefined || data.id === null) return;

    const page = adfPage();
    const reply = {
      source: 'duty-tracker-adf',
      type: 'ADF_SYNC_REPLY',
      id: data.id,
    };

    const synced = page === null ? null : isAdfSynced(page);

    if (synced === null) {
      window.postMessage(
        { ...reply, synced: false, unavailable: true },
        window.location.origin
      );
      return;
    }

    window.postMessage({ ...reply, synced }, window.location.origin);
  });
})();
